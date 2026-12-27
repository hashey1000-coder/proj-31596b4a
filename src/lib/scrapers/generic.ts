import * as cheerio from "cheerio";
import { getDb } from "../db";
import { generateId, slugify } from "../utils";
import { recordReading } from "./record-reading";
import type { SourceConfig, ParsedWaitTime } from "./sources";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

export async function scrapeSource(config: SourceConfig): Promise<{
  success: boolean;
  hospitalsUpdated: number;
  errors: string[];
}> {
  const errors: string[] = [];
  let hospitalsUpdated = 0;

  try {
    // 25s cap per source — without it, one hanging NHS server stalls the
    // whole sequential scrape (observed: a single stalled host added 5+ min).
    const response = await fetch(config.sourceUrl, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(25_000),
    });

    if (!response.ok) {
      return {
        success: false,
        hospitalsUpdated: 0,
        errors: [`HTTP ${response.status} from ${config.sourceUrl}`],
      };
    }

    const body = await response.text();

    // A trust page can keep serving the same figures long after its own feed
    // stops updating (observed Dec 2026: North Cheshire & Mersey showed
    // "Wait times last updated: 22 Dec 2026 06:35" for five days). When the
    // page carries its own stamps and even the newest is older than
    // SOURCE_STALE_MINUTES, nothing on it is live: record nothing, so its
    // hospitals fall back to typical waits and the feed-health check notices.
    // Pages with per-unit stamps (Kent) still pass if any unit is current;
    // those units are filtered individually by their parser.
    const stampAges = allSourceTimestampAges(flattenHtml(body));
    if (stampAges.length > 0 && Math.min(...stampAges) > SOURCE_STALE_MINUTES) {
      const hours = Math.round(Math.min(...stampAges) / 60);
      return {
        success: false,
        hospitalsUpdated: 0,
        errors: [`Source says it was last updated ${hours}h ago; not treating its figures as live`],
      };
    }

    let parsed: ParsedWaitTime[];

    switch (config.sourceType) {
      case "json":
        parsed = parseJson(body, config);
        break;
      case "plain-text":
        parsed = parsePlainText(body, config);
        break;
      case "html-table":
        parsed = parseHtmlTable(body, config);
        break;
      case "html-embedded":
        parsed = parseHtmlEmbedded(body, config);
        break;
      case "generic":
      default:
        parsed = parseGeneric(body, config);
        break;
    }

    if (parsed.length === 0) {
      errors.push("No wait times found in response");
    } else {
      // Some feeds drop a unit entirely while it's closed (Kent lists neither
      // Folkestone nor Deal overnight). Skipping it left the last daytime
      // reading showing as "live" for up to two hours, so when the feed
      // otherwise parsed fine, record an explicit "no wait" for any configured
      // unit it no longer lists.
      const seenSlugs = new Set(parsed.map((p) => p.hospitalSlug));
      for (const h of config.hospitals) {
        if (seenSlugs.has(h.slug)) continue;
        parsed.push({ hospitalSlug: h.slug, hospitalName: h.name, waitMinutes: null, type: h.type });
      }
    }

    const db = getDb();
    const trustId = ensureTrust(db, config);

    for (const p of parsed) {
      try {
        const hospitalId = ensureHospital(db, p, config, trustId);
        // Validation (the absolute plausibility ceiling, count sanitising) is
        // centralised in recordReading so every scraper applies it identically.
        const rec = recordReading({
          hospitalId,
          waitMinutes: p.waitMinutes,
          waitBand: p.waitBand ?? null,
          patientsWaiting: p.patientsWaiting ?? null,
          totalPatients: p.totalPatients ?? null,
        });
        if (!rec.inserted) {
          errors.push(`${p.hospitalName}: rejected ${rec.reason}`);
          continue;
        }
        if (rec.frozen) {
          console.warn(`  ${p.hospitalName}: identical reading for 12h+, marked as stuck (not shown as live)`);
        }
        // Keep opening hours in sync when the source publishes them
        if (p.openingHours) {
          db.prepare(
            "UPDATE hospitals SET opening_hours = ?, updated_at = datetime('now') WHERE id = ? AND (opening_hours IS NULL OR opening_hours != ?)"
          ).run(p.openingHours, hospitalId, p.openingHours);
        }
        hospitalsUpdated++;
      } catch (err) {
        errors.push(`${p.hospitalName}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  return { success: errors.length === 0 || hospitalsUpdated > 0, hospitalsUpdated, errors };
}

/** Visible text of an HTML document, collapsed to single spaces. */
export function flattenHtml(body: string): string {
  return body
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

export function parseJson(body: string, config: SourceConfig): ParsedWaitTime[] {
  const results: ParsedWaitTime[] = [];
  try {
    const data = JSON.parse(body);
    const items = Array.isArray(data) ? data : [data];

    for (const item of items) {
      const siteName = item.Site || item.site || item.name || item.hospital || "";
      const mapping = config.hospitals.find(
        (h) => siteName.toLowerCase().includes(h.siteKey.toLowerCase())
      );
      if (!mapping) continue;

      const waitMinutes = item.WTBS ?? item.waitMinutes ?? item.wait_minutes ?? item.waitTime ?? null;

      results.push({
        hospitalSlug: mapping.slug,
        hospitalName: mapping.name,
        waitMinutes: typeof waitMinutes === "number" ? waitMinutes : parseWaitText(String(waitMinutes)),
        waitBand: typeof waitMinutes === "number" ? null : parseWaitDetailed(String(waitMinutes)).band,
        type: mapping.type,
      });
    }
  } catch {
    // not valid JSON
  }
  return results;
}

export function parsePlainText(body: string, config: SourceConfig): ParsedWaitTime[] {
  const text = body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const { minutes: waitMinutes, band: waitBand } = parseWaitDetailed(text);
  const mapping = config.hospitals[0];
  if (!mapping) return [];

  return [{
    hospitalSlug: mapping.slug,
    hospitalName: mapping.name,
    waitMinutes,
    waitBand,
    type: mapping.type,
  }];
}

export function parseHtmlTable(body: string, config: SourceConfig): ParsedWaitTime[] {
  const $ = cheerio.load(body);
  const results: ParsedWaitTime[] = [];

  // Strategy 1: actual HTML tables (NCIC-style)
  $("table tr, tbody tr").each((_i, row) => {
    const cells = $(row).find("td");
    if (cells.length < 2) return;

    const cellTexts = cells.map((_j, c) => $(c).text().trim()).get();
    const firstCell = cellTexts[0];
    if (!firstCell) return;

    const mapping = config.hospitals.find(
      (h) => firstCell.toLowerCase().includes(h.siteKey.toLowerCase())
    );
    if (!mapping) return;

    let waitMinutes: number | null = null;
    let waitBand: string | null = null;
    let totalPatients: number | null = null;

    for (const text of cellTexts.slice(1)) {
      if (text === "CLOSED" || text === "-" || text === "No data") continue;
      const parsed = parseWaitDetailed(text);
      if (parsed.minutes !== null && waitMinutes === null) {
        waitMinutes = parsed.minutes;
        waitBand = parsed.band;
        continue;
      }
      const num = parseInt(text);
      if (!isNaN(num) && num >= 0 && num < 500 && totalPatients === null) {
        totalPatients = num;
      }
    }

    results.push({
      hospitalSlug: mapping.slug,
      hospitalName: mapping.name,
      waitMinutes,
      waitBand,
      totalPatients,
      type: mapping.type,
    });
  });

  if (results.length > 0) return results;

  // Strategy 2: div-based blocks (Kent UTC-style with .waiting-times sections)
  $(".waiting-times, .live-service-data-wrapper, [class*='wait-time']").each((_i, section) => {
    const sectionEl = $(section);
    const heading = sectionEl.find("h2, h3.site-name, .site-data-content h2").first().text().trim();
    if (!heading) return;

    const mapping = config.hospitals.find(
      (h) => heading.toLowerCase().includes(h.siteKey.toLowerCase())
    );
    if (!mapping) return;
    if (results.find((r) => r.hospitalSlug === mapping.slug)) return;

    let dataNumbers = sectionEl.find(".data-number, .data-display").map((_j, el) => $(el).text().trim()).get().filter(Boolean);
    if (dataNumbers.length === 0) {
      dataNumbers = sectionEl.find(".data-item").map((_j, el) => $(el).text().trim()).get().filter(Boolean);
    }
    let waitMinutes: number | null = null;
    let waitBand: string | null = null;
    let patientsWaiting: number | null = null;

    for (const text of dataNumbers) {
      const parsed = parseWaitDetailed(text);
      if (parsed.minutes !== null) {
        if (waitMinutes === null) {
          waitMinutes = parsed.minutes;
          waitBand = parsed.band;
        }
        continue;
      }
      const num = parseInt(text.replace(/[^\d]/g, ""));
      if (!isNaN(num) && num >= 0 && num < 500 && patientsWaiting === null) {
        patientsWaiting = num;
      }
    }

    // The Kent feed stamps each block with its own "Last updated" time, and
    // individual units can silently freeze for days (observed: Faversham two
    // days stale while every other unit was current). Skip blocks whose own
    // stamp is older than 6 hours rather than presenting them as live.
    const staleness = parseSourceTimestampAge(sectionEl.text());
    if (staleness !== null && staleness > SOURCE_STALE_MINUTES) return;

    if (waitMinutes !== null || patientsWaiting !== null) {
      results.push({
        hospitalSlug: mapping.slug,
        hospitalName: mapping.name,
        waitMinutes,
        waitBand,
        patientsWaiting,
        type: mapping.type,
      });
    }
  });

  return results;
}

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** Minutes Europe/London is ahead of UTC at the given instant (0 or 60). */
function londonOffsetMinutes(utcMs: number): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (t: string) => parseInt(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return Math.round((asUtc - utcMs) / 60_000);
}

/** Convert a UK wall-clock time to epoch ms (sources publish UK local time). */
function ukWallClockToMs(year: number, month: number, day: number, hour: number, minute: number): number {
  const guess = Date.UTC(year, month, day, hour, minute);
  return guess - londonOffsetMinutes(guess) * 60_000;
}

function to24h(hour: number, ampm: string | undefined): number {
  if (!ampm) return hour;
  const pm = ampm.toLowerCase() === "pm";
  if (pm && hour < 12) return hour + 12;
  if (!pm && hour === 12) return 0;
  return hour;
}

// Phrases trusts put in front of their data stamp. Both patterns require a
// clock time, so page-footer dates like "Page last updated: 3 March 2025"
// (which say nothing about the wait figures) are never matched.
const STAMP_TRIGGER = String.raw`(?:last\s+updated|correct\s+as\s+(?:of|at))(?:\s+(?:at|on))?:?`;
// Time first: "Last updated: 15:13 , Sunday, 27 December 2026" (Kent),
// "Last updated: 3:41PM , Sunday, 27 December 2026" (Plymouth),
// "correct as of 15:45 on 27th December 2026" (Sandwell, Coventry),
// "Last updated: 15:43, Friday 18.09.2026".
const STAMP_TIME_FIRST = new RegExp(
  STAMP_TRIGGER +
    String.raw`\s*(\d{1,2})[:.](\d{2})\s*(am|pm)?[^0-9]{0,30}?(?:(\d{1,2})\.(\d{1,2})\.(\d{4})|(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\s+(\d{4}))`,
  "gi"
);
// Date first: "Wait times last updated: 22 Dec 2026 06:35" (North Cheshire),
// "last updated at 27 December 2026 at 3:35pm" (Torbay),
// "last updated 27 December 2026 at 15:45" (Cornwall),
// "Last updated on Sunday, 27 December 2026 15:46" (Shrewsbury).
const STAMP_DATE_FIRST = new RegExp(
  STAMP_TRIGGER +
    String.raw`[^0-9]{0,30}?(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\s+(\d{4})(?:\s*,?\s*at)?\s+(\d{1,2})[:.](\d{2})\s*(am|pm)?`,
  "gi"
);

/**
 * Every "last updated" stamp in a source's text, as ages in minutes, in the
 * order they appear. Unparseable stamps are skipped.
 */
export function allSourceTimestampAges(text: string, now = Date.now()): number[] {
  const found: { index: number; ms: number }[] = [];
  for (const m of text.matchAll(STAMP_TIME_FIRST)) {
    const hour = to24h(parseInt(m[1]), m[3]);
    const minute = parseInt(m[2]);
    let day: number, month: number | undefined, year: number;
    if (m[4]) {
      day = parseInt(m[4]);
      month = parseInt(m[5]) - 1;
      year = parseInt(m[6]);
    } else {
      day = parseInt(m[7]);
      month = MONTHS[m[8].slice(0, 3).toLowerCase()];
      year = parseInt(m[9]);
    }
    if (month === undefined) continue;
    found.push({ index: m.index ?? 0, ms: ukWallClockToMs(year, month, day, hour, minute) });
  }
  for (const m of text.matchAll(STAMP_DATE_FIRST)) {
    const month = MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (month === undefined) continue;
    const hour = to24h(parseInt(m[4]), m[6]);
    found.push({
      index: m.index ?? 0,
      ms: ukWallClockToMs(parseInt(m[3]), month, parseInt(m[1]), hour, parseInt(m[5])),
    });
  }
  return found
    .filter((f) => !isNaN(f.ms))
    .sort((a, b) => a.index - b.index)
    // Clock slop can make a very recent stamp look slightly in the future —
    // that just means "fresh".
    .map((f) => Math.max(0, Math.round((now - f.ms) / 60_000)));
}

/**
 * Parse the first "last updated" stamp in `text` and return its age in
 * minutes, or null when no stamp can be parsed (callers must treat null as
 * "unknown, keep the reading").
 */
export function parseSourceTimestampAge(text: string, now = Date.now()): number | null {
  return allSourceTimestampAges(text, now)[0] ?? null;
}

/** Older than this, a source's own stamp means its figures are not live. */
export const SOURCE_STALE_MINUTES = 6 * 60;

function parseWaitNearLabel(text: string): number | null {
  const labelPattern = /(?:wait(?:ing)?\s+(?:time\s+)?to\s+be\s+seen|current\s+(?:longest\s+)?wait|wait\s+time\s+to\s+be\s+seen)[^]*?(\d+)\s*(?:hours?|hrs?|h)\s*[,&]?\s*(\d+)\s*(?:minutes?|mins?|m)/i;
  const m = text.match(labelPattern);
  if (m) return parseInt(m[1]) * 60 + parseInt(m[2]);
  const labelMins = text.match(/(?:wait(?:ing)?\s+(?:time\s+)?to\s+be\s+seen|current\s+wait)[^]*?(\d+)\s*(?:minutes?|mins?)/i);
  if (labelMins) return parseInt(labelMins[1]);
  const overLabel = text.match(/(?:wait(?:ing)?\s+(?:time\s+)?to\s+be\s+seen|current\s+wait)[^]*?(?:over|more than)\s+(\d+)\s*(?:hours?|hrs?)/i);
  if (overLabel) return parseInt(overLabel[1]) * 60 + 30;
  return null;
}

export function parseHtmlEmbedded(body: string, config: SourceConfig): ParsedWaitTime[] {
  const $ = cheerio.load(body);
  const results: ParsedWaitTime[] = [];

  if (config.hospitals.length === 1 && config.hospitals[0].siteKey === "default") {
    const mapping = config.hospitals[0];
    const pageText = $("body").text();
    let waitMinutes: number | null = null;
    let waitBand: string | null = null;

    const triageEl = $("[class*='AverageWaitTime']:not([class*='AverageWaitTime2']), [class*='averageWaitTime']:not([class*='averageWaitTime2'])").first();
    if (triageEl.length) ({ minutes: waitMinutes, band: waitBand } = parseWaitDetailed(triageEl.text()));

    if (waitMinutes === null) {
      waitMinutes = parseWaitNearLabel(pageText);
      const over = pageText.match(/(?:wait(?:ing)?\s+(?:time\s+)?to\s+be\s+seen|current\s+wait)[^]*?(?:over|more than)\s+(\d+)\s*(?:hours?|hrs?)/i);
      if (waitMinutes !== null && over && waitMinutes === parseInt(over[1]) * 60 + 30) {
        waitBand = `Over ${over[1]} hour${over[1] === "1" ? "" : "s"}`;
      }
    }
    if (waitMinutes === null) ({ minutes: waitMinutes, band: waitBand } = parseWaitDetailed(pageText));
    let totalPatients: number | null = null;

    const patientMatch = pageText.match(/(\d+)\s*patient/i);
    if (patientMatch) totalPatients = parseInt(patientMatch[1]);

    if (waitMinutes !== null) {
      results.push({
        hospitalSlug: mapping.slug,
        hospitalName: mapping.name,
        waitMinutes,
        waitBand,
        totalPatients,
        type: mapping.type,
      });
    }
    return results;
  }

  interface EmbeddedCandidate { slug: string; name: string; wait: number; band: string | null; type?: "AE" | "MIU" | "UTC"; len: number }
  const candidates: EmbeddedCandidate[] = [];

  for (const mapping of config.hospitals) {
    const otherKeys = config.hospitals
      .filter((h) => h !== mapping)
      .map((h) => h.siteKey.toLowerCase());
    const sections = $("tr, .department, .site, .hospital, [class*='site'], [class*='hospital'], [class*='panel'], [class*='card'], [class*='monitor']");
    sections.each((_i, el) => {
      const text = $(el).text();
      const lower = text.toLowerCase();
      if (!lower.includes(mapping.siteKey.toLowerCase())) return;
      // A wrapper that also names another unit holds that unit's figure too.
      // Without this, a unit whose own panel says "Data unavailable" picked up
      // its neighbour's wait from the shared container (Runcorn was showing
      // Warrington's "Over 4 hours").
      if (otherKeys.some((k) => lower.includes(k))) return;

      const { minutes: waitMinutes, band } = parseWaitDetailed(text);
      if (waitMinutes !== null) {
        candidates.push({
          slug: mapping.slug, name: mapping.name,
          wait: waitMinutes, band, type: mapping.type, len: text.length,
        });
      }
    });
  }

  candidates.sort((a, b) => a.len - b.len);
  const seen = new Set<string>();
  for (const c of candidates) {
    if (seen.has(c.slug)) continue;
    seen.add(c.slug);
    results.push({
      hospitalSlug: c.slug,
      hospitalName: c.name,
      waitMinutes: c.wait,
      waitBand: c.band,
      type: c.type,
    });
  }

  return results;
}

/**
 * Pull a unit's *regular* opening hours from a flattened block such as
 * Cornwall's "Open: Every day, 8am to 8pm. Walk in or…". When the source
 * leads with a one-off notice ("Open: Reopening at 5.30pm today. Usually open
 * every day, 8am to 8pm."), use the "Usually open" clause instead: notices
 * were being stored as permanent hours (and cut off at "5." by the period in
 * "5.30pm"). Returns null rather than storing a notice.
 */
export function extractRegularHours(flat: string): string | null {
  // A period only ends the clause when followed by whitespace/end, so times
  // like "5.30pm" survive.
  const clause = (s: string) => s.match(/^(.{3,120}?)\.(?=\s|$)/)?.[1].trim() ?? null;
  const usually = flat.match(/\bUsually open\s+(.*)$/i);
  if (usually) {
    const c = clause(usually[1]);
    if (c) return `Open: ${c.charAt(0).toUpperCase()}${c.slice(1)}.`;
  }
  const open = flat.match(/\bOpen:\s*(.*)$/);
  if (!open) return null;
  const c = clause(open[1]);
  if (!c || /^(reopening|re-opening|closing|closed|temporarily|currently)\b/i.test(c)) return null;
  return `Open: ${c}.`;
}

export function parseGeneric(body: string, config: SourceConfig): ParsedWaitTime[] {
  const $ = cheerio.load(body);
  const results: ParsedWaitTime[] = [];

  const selectors = [
    "[class*='wait'], [class*='Wait']",
    "[class*='department-time']",
    "table tr",
    ".department, .location, .site, .ed-section",
    "[class*='hospital'], [class*='Hospital']",
    "article, .card, .panel",
    "section, .content-item-container",
    ".row",
  ];

  const norm = (s: string) => s.toLowerCase().replace(/[‘’′`]/g, "'");

  interface Candidate { text: string; slug: string; name: string; wait: number; band: string | null; type?: "AE" | "MIU" | "UTC"; len: number; closed: boolean }
  const candidates: Candidate[] = [];

  for (const selector of selectors) {
    $(selector).each((_i, el) => {
      const text = $(el).text();
      const textLen = text.length;
      const normText = norm(text);

      for (const mapping of config.hospitals) {
        if (!normText.includes(norm(mapping.siteKey))) continue;
        const { minutes: waitMinutes, band } = parseWaitDetailed(text);
        if (waitMinutes === null) continue;
        // Prefer an explicit status badge when the source publishes one.
        // Cornwall renders <span class="MIUWaits_Status_Open|MIUWaits_Status_Closed">
        // per unit; flattened, its text runs straight into the next "X-Ray:"
        // heading ("Closed X-Ray: …"). The old text heuristic mistook that for
        // X-ray wording and stripped it, so CLOSED units were published as live
        // 0-minute waits. Only fall back to the text heuristic when there's no
        // single unambiguous badge in this container.
        const badge = $(el).find('[class*="Status_Closed"], [class*="Status_Open"]');
        let closed: boolean;
        if (badge.length === 1) {
          closed = /Status_Closed/.test(badge.attr("class") || "");
        } else {
          // Ignore "closed" mentions inside X-ray schedule notes, which are not
          // the unit's own status.
          const statusText = text.replace(/(?:open|closed)\s*x-?ray:[^.]*\.?/gi, " ");
          closed = /\bcurrently closed\b|\breopening on\b|\bclosed\b/i.test(statusText);
        }
        candidates.push({
          text, slug: mapping.slug, name: mapping.name,
          wait: waitMinutes, band, type: mapping.type, len: textLen, closed,
        });
      }
    });
  }

  // Prefer the smallest container for each hospital (most specific match)
  // Among similarly-sized containers, deprioritize children's departments
  const isChildrens = (t: string) => /\bchildren'?s?\b|\bpaediatric\b|\bpediatric\b/i.test(t);
  candidates.sort((a, b) => {
    if (a.len !== b.len) return a.len - b.len;
    const ac = isChildrens(a.text) ? 1 : 0;
    const bc = isChildrens(b.text) ? 1 : 0;
    return ac - bc;
  });
  const seen = new Set<string>();
  for (const c of candidates) {
    if (seen.has(c.slug)) continue;
    // Skip children's dept if an adult candidate exists for the same slug
    if (isChildrens(c.text) && candidates.some(o => o.slug === c.slug && !isChildrens(o.text) && o.wait !== null)) continue;
    seen.add(c.slug);
    // Capture opening hours when the source publishes them alongside the wait
    // (Cornwall's blocks read "Open: Every day, 8am to 8pm. Walk in or…").
    const flat = c.text.replace(/\s+/g, " ");
    const openingHours = extractRegularHours(flat);
    if (c.closed) {
      // Record an explicit "no wait" reading rather than skipping: skipping
      // left the last reading from while the unit was open showing as "live"
      // for up to two hours after it closed.
      results.push({
        hospitalSlug: c.slug,
        hospitalName: c.name,
        waitMinutes: null,
        patientsWaiting: null,
        totalPatients: null,
        type: c.type,
        openingHours,
      });
      continue;
    }
    // Patient counts, when published in the same block (Plymouth, PAH, Torbay
    // all do) — previously dropped, leaving "—" on pages whose sources
    // publish the numbers.
    const waitingMatch = flat.match(/number of patients (?:currently )?waiting[^0-9]{0,40}?(\d+)/i);
    const totalMatch = flat.match(/total number of patients[^0-9]{0,40}?(\d+)/i)
      || flat.match(/patients currently in the [A-Za-z' ]*department:?\s*(\d+)/i);
    results.push({
      hospitalSlug: c.slug,
      hospitalName: c.name,
      waitMinutes: c.wait,
      waitBand: c.band,
      patientsWaiting: waitingMatch ? parseInt(waitingMatch[1]) : null,
      totalPatients: totalMatch ? parseInt(totalMatch[1]) : null,
      type: c.type,
      openingHours,
    });
  }

  if (results.length === 0 && config.hospitals.length === 1) {
    const pageText = $("body").text();
    const waitMinutes = parseWaitText(pageText);
    if (waitMinutes !== null) {
      results.push({
        hospitalSlug: config.hospitals[0].slug,
        hospitalName: config.hospitals[0].name,
        waitMinutes,
        type: config.hospitals[0].type,
      });
    }
  }

  return results;
}

export interface ParsedWait {
  minutes: number | null;
  /** Human wording when the source gives a band, not an exact figure. */
  band: string | null;
}

const fmtMins = (m: number) => {
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} hr ${r} min` : `${h} hr`;
};
const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

export function parseWaitText(text: string): number | null {
  return parseWaitDetailed(text).minutes;
}

/**
 * Parse a wait and, when the source publishes a band ("more than 5 hours",
 * "2 hours - 2 hours 30 minutes", "less than 30 minutes"), return that band
 * as display wording alongside a representative number. Both come from the
 * same match so the label can never disagree with the figure.
 */
export function parseWaitDetailed(text: string): ParsedWait {
  const exact = (m: number | null): ParsedWait => ({ minutes: m, band: null });
  if (!text) return exact(null);

  const rangeMatch = text.match(/(\d+)\s*(?:hours?|hrs?)\s*(?:(\d+)\s*(?:minutes?|mins?))?\s*-\s*(\d+)\s*(?:hours?|hrs?)\s*(?:(\d+)\s*(?:minutes?|mins?))?/i);
  if (rangeMatch) {
    const low = parseInt(rangeMatch[1]) * 60 + (rangeMatch[2] ? parseInt(rangeMatch[2]) : 0);
    const high = parseInt(rangeMatch[3]) * 60 + (rangeMatch[4] ? parseInt(rangeMatch[4]) : 0);
    return { minutes: Math.round((low + high) / 2), band: `${fmtMins(low)} – ${fmtMins(high)}` };
  }

  const mixedRangeMatch = text.match(/(\d+)\s*(?:minutes?|mins?)\s*-\s*(\d+)\s*(?:hours?|hrs?)\s*(?:(\d+)\s*(?:minutes?|mins?))?/i);
  if (mixedRangeMatch) {
    const low = parseInt(mixedRangeMatch[1]);
    const high = parseInt(mixedRangeMatch[2]) * 60 + (mixedRangeMatch[3] ? parseInt(mixedRangeMatch[3]) : 0);
    return { minutes: Math.round((low + high) / 2), band: `${fmtMins(low)} – ${fmtMins(high)}` };
  }

  const hourMinMatch = text.match(/(\d+)\s*(?:hours?|hrs?|h)\s*(?:&amp;|&|,|and)?\s*(\d+)\s*(?:minutes?|mins?|m)/i);
  if (hourMinMatch) return exact(parseInt(hourMinMatch[1]) * 60 + parseInt(hourMinMatch[2]));

  const moreMatch = text.match(/(?:over|more than)\s+(\d+)\s*(?:hours?|hrs?)/i);
  if (moreMatch) {
    const n = parseInt(moreMatch[1]);
    return { minutes: n * 60 + 30, band: `Over ${plural(n, "hour")}` };
  }

  // Trailing "+" qualifier, e.g. Forth Valley's "12 hours +" — treat like
  // "more than N hours" rather than reporting an exact-looking figure.
  const plusMatch = text.match(/(\d+)\s*(?:hours?|hrs?)\s*\+/i);
  if (plusMatch) {
    const n = parseInt(plusMatch[1]);
    return { minutes: n * 60 + 30, band: `Over ${plural(n, "hour")}` };
  }

  const lessMatch = text.match(/(?:less than|under)\s+(\d+)\s*(?:hours?|hrs?)/i);
  if (lessMatch) {
    const n = parseInt(lessMatch[1]);
    return { minutes: Math.max(n * 60 - 30, 15), band: `Under ${plural(n, "hour")}` };
  }

  // "less than 30 minutes" (NCIC Penrith style) — don't report the ceiling
  // as if it were the exact wait.
  const lessMinsMatch = text.match(/(?:less than|under)\s+(\d+)\s*(?:minutes?|mins?)/i);
  if (lessMinsMatch) {
    const n = parseInt(lessMinsMatch[1]);
    return { minutes: Math.max(n - 5, 5), band: `Under ${n} min` };
  }

  // Scan every "N hours" occurrence and take the first plausible one (< 24h).
  // A single .match() would stop at the first hit, so an "Open 24 hours"
  // opening-hours phrase in the same block (Torbay publishes "24 hours, 7 days
  // a week … to be seen 3hr") would shadow the real wait and the whole parse
  // would fall through to null.
  for (const m of text.matchAll(/(\d+)\s*(?:hours?|hrs?|h)\b/gi)) {
    const hrs = parseInt(m[1]);
    if (hrs >= 0 && hrs < 24) return exact(hrs * 60);
  }

  const minsOnly = text.match(/(\d+)\s*(?:minutes?|mins?|m)\b/i);
  if (minsOnly) return exact(parseInt(minsOnly[1]));

  return exact(null);
}

function ensureTrust(db: ReturnType<typeof getDb>, config: SourceConfig): string {
  const slug = slugify(config.name);
  const existing = db.prepare("SELECT id FROM trusts WHERE slug = ?").get(slug) as { id: string } | undefined;
  if (existing) return existing.id;

  const id = generateId();
  db.prepare("INSERT INTO trusts (id, name, slug, source_url, country) VALUES (?, ?, ?, ?, ?)")
    .run(id, config.name, slug, config.sourceUrl, config.country);
  return id;
}

function ensureHospital(
  db: ReturnType<typeof getDb>,
  p: ParsedWaitTime,
  config: SourceConfig,
  trustId: string
): string {
  const existing = db.prepare("SELECT id FROM hospitals WHERE slug = ?").get(p.hospitalSlug) as { id: string } | undefined;
  if (existing) return existing.id;

  const id = generateId();
  db.prepare(
    `INSERT INTO hospitals (id, name, slug, type, country, region, trust_id) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, p.hospitalName, p.hospitalSlug, p.type || "AE", config.country, config.region, trustId);
  return id;
}
