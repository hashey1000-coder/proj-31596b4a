import { runAllScrapers } from "../src/lib/scrapers";
import { SOURCES } from "../src/lib/scrapers/sources";
import { PLAUSIBLE_MAX_MINUTES } from "../src/lib/scrapers/record-reading";
import { getDb } from "../src/lib/db";
import fs from "fs";
import path from "path";

async function main() {
  console.log(`[${new Date().toISOString()}] Starting scrape…`);

  const db = getDb();
  const hospitalCount = (db.prepare("SELECT COUNT(*) as c FROM hospitals").get() as { c: number }).c;
  if (hospitalCount === 0) {
    const seedPath = path.join(process.cwd(), "data", "seed.sql");
    if (fs.existsSync(seedPath)) {
      console.log("  Seeding database with hospital data…");
      const seed = fs.readFileSync(seedPath, "utf-8");
      db.exec(seed);
      const seeded = (db.prepare("SELECT COUNT(*) as c FROM hospitals").get() as { c: number }).c;
      console.log(`  Seeded ${seeded} hospitals`);
    }
  }

  // Remove hospitals that are no longer valid A&E/UTC/MIU departments. The live DB
  // persists across runs (via cache), so retiring an entry from the seed is not enough —
  // we must delete any already-seeded row and its readings here.
  const RETIRED_SLUGS = [
    "sandwell-general-hospital", // A&E closed 2024; replaced by Midland Metropolitan University Hospital
    "princess-alexandra-hospital-sdec", // SDEC has no published live wait; produced bogus readings
    // Specialist gynaecology unit, not an A&E/UTC/MIU; it was listed and
    // ranked as an A&E alongside general departments.
    "university-hospital-coventry-emergency-gynaecology",
  ];
  for (const slug of RETIRED_SLUGS) {
    const row = db.prepare("SELECT id FROM hospitals WHERE slug = ?").get(slug) as { id: string } | undefined;
    if (row) {
      db.prepare("DELETE FROM wait_readings WHERE hospital_id = ?").run(row.id);
      db.prepare("DELETE FROM hospitals WHERE id = ?").run(row.id);
      console.log(`  Retired obsolete hospital: ${slug}`);
    }
  }

  // Trust "Source" links shown on hospital pages. The DB persists across runs,
  // so a changed upstream URL must be corrected here, idempotently.
  const TRUST_LINK_FIXES: { slug: string; name?: string; url: string }[] = [
    // Dead source links found 27 Dec 2026 (404 / 503); point at each trust's
    // current A&E page instead.
    { slug: "barts-health-nhs-trust", url: "https://www.bartshealth.nhs.uk/emergency" },
    {
      slug: "east-kent-hospitals-university-nhs-foundation-trust",
      url: "https://www.ekhuft.nhs.uk/services/accident-and-emergency/",
    },
    {
      slug: "university-hospitals-of-north-midlands-nhs-trust",
      url: "https://www.uhnm.nhs.uk/hospitals-and-services/accident-and-emergency-ae/",
    },
    // UHB moved its live waits page (the old URL now redirects to a 404).
    {
      slug: "university-hospitals-birmingham-nhs-foundation-trust",
      url: "https://www.uhb.nhs.uk/services/emergency-department/live-emergency-department-a-and-e-waiting-times/",
    },
    // PAH deleted its live waits page and no longer publishes live ED waits.
    {
      slug: "the-princess-alexandra-hospital-nhs-trust",
      url: "https://www.pah.nhs.uk/services/emergency-departments-ed/",
    },
    // aeinfo.nhs.wales is decommissioned (and now warns against unofficial
    // wait-time sites); Welsh figures come from StatsWales official statistics.
    {
      slug: "nhs-wales-via-aeinfo-nhs-wales",
      name: "NHS Wales (via StatsWales)",
      url: "https://stats.gov.wales/en-GB/3ce1cc28-0625-4674-89d6-9cf3a56f2d9c",
    },
  ];
  for (const f of TRUST_LINK_FIXES) {
    const r = f.name
      ? db.prepare("UPDATE trusts SET source_url = ?, name = ? WHERE slug = ? AND (source_url != ? OR name != ?)").run(f.url, f.name, f.slug, f.url, f.name)
      : db.prepare("UPDATE trusts SET source_url = ? WHERE slug = ? AND source_url != ?").run(f.url, f.slug, f.url);
    if (r.changes) console.log(`  Updated trust source link: ${f.slug}`);
  }

  // One-off data corrections for rows already persisted in the live DB.
  const CORRECTIONS: { slug: string; column: "city" | "region" | "lat" | "lng" | "type" | "opening_hours"; value: string | number }[] = [
    { slug: "herne-bay-utc", column: "city", value: "Herne Bay" }, // city was missing
    { slug: "tunbridge-wells-hospital", column: "region", value: "Kent" }, // was "South East", inconsistent with other Kent units
    // Queen Victoria Memorial Hospital, King Edward Avenue, Herne Bay CT6 6EB —
    // without coordinates the unit is invisible to near-me and nearby lists.
    { slug: "herne-bay-utc", column: "lat", value: 51.3688 },
    { slug: "herne-bay-utc", column: "lng", value: 1.1315 },
    // Western General has had no A&E since emergency care moved to the Royal
    // Infirmary; it runs a Minor Injuries Unit, 08:00–20:30, accessed by calling
    // 111 for an appointment (NHS Lothian). It was mislabelled as a 24/7 A&E.
    { slug: "western-general-hospital-edinburgh", column: "type", value: "MIU" },
    { slug: "western-general-hospital-edinburgh", column: "opening_hours", value: "Open: Every day, 8am to 8:30pm, by appointment via 111." },
  ];
  // Trust re-attribution. Homerton UTC (Homerton Healthcare) and Edgware UTC
  // (Central London Community Healthcare, per CQC) were seeded under Barts
  // Health, so their pages credited Barts and showed Barts' trust-level
  // typical wait as their own.
  const TRUST_FIXES: { slug: string; trust: { id: string; name: string; slug: string; url: string } }[] = [
    { slug: "homerton-urgent-treatment-centre", trust: { id: "t-homerton-healthcare", name: "Homerton Healthcare NHS Foundation Trust", slug: "homerton-healthcare-nhs-foundation-trust", url: "https://www.homerton.nhs.uk/" } },
    { slug: "edgware-urgent-treatment-centre", trust: { id: "t-clch", name: "Central London Community Healthcare NHS Trust", slug: "central-london-community-healthcare-nhs-trust", url: "https://clch.nhs.uk/" } },
  ];
  for (const f of TRUST_FIXES) {
    db.prepare("INSERT OR IGNORE INTO trusts (id, name, slug, source_url, country) VALUES (?, ?, ?, ?, 'England')").run(f.trust.id, f.trust.name, f.trust.slug, f.trust.url);
    const trust = db.prepare("SELECT id FROM trusts WHERE slug = ?").get(f.trust.slug) as { id: string };
    const res = db.prepare("UPDATE hospitals SET trust_id = ?, updated_at = datetime('now') WHERE slug = ? AND trust_id != ?").run(trust.id, f.slug, trust.id);
    if (res.changes > 0) console.log(`  Re-attributed ${f.slug} → ${f.trust.name}`);
  }

  // Kent: the Kent & Medway feed publishes UTC waits ("Ashford UTC, William
  // Harvey Hospital"), but those readings were filed against the hospitals'
  // A&E pages, so e.g. William Harvey's A&E showed a 19-minute UTC wait.
  // Give each co-located UTC its own entry (the feed now maps to these slugs),
  // keep the main page as the A&E, and drop the UTC readings stored on it.
  const kentTrust = db.prepare("SELECT id FROM trusts WHERE slug = 'kent-and-medway-utcs'").get() as { id: string } | undefined;
  const KENT_SPLIT = [
    { ae: "william-harvey-hospital", utc: "william-harvey-hospital-utc", name: "William Harvey Hospital UTC" },
    { ae: "maidstone-hospital", utc: "maidstone-hospital-utc", name: "Maidstone Hospital UTC" },
    { ae: "tunbridge-wells-hospital", utc: "tunbridge-wells-hospital-utc", name: "Tunbridge Wells Hospital UTC" },
    { ae: "qeqm-hospital-margate", utc: "qeqm-hospital-margate-utc", name: "QEQM Hospital Margate UTC" },
  ];
  for (const k of KENT_SPLIT) {
    const parent = db.prepare("SELECT id, city, region, country, lat, lng FROM hospitals WHERE slug = ?").get(k.ae) as
      | { id: string; city: string | null; region: string; country: string; lat: number | null; lng: number | null }
      | undefined;
    if (!parent || !kentTrust) continue;
    const ins = db
      .prepare(
        "INSERT OR IGNORE INTO hospitals (id, name, slug, type, city, region, country, lat, lng, trust_id) VALUES (?, ?, ?, 'UTC', ?, ?, ?, ?, ?, ?)"
      )
      .run(`h-${k.utc}`, k.name, k.utc, parent.city, parent.region, parent.country, parent.lat, parent.lng, kentTrust.id);
    if (ins.changes > 0) console.log(`  Added ${k.utc}`);
    const purged = db.prepare("DELETE FROM wait_readings WHERE hospital_id = ?").run(parent.id);
    if (purged.changes > 0) console.log(`  Removed ${purged.changes} UTC readings filed against ${k.ae}`);
  }
  // QEQM's main entry was typed UTC under the feed's pseudo-trust; it is the
  // East Kent A&E (24/7 type-1 ED), which its own page text already described.
  const eastKent = db.prepare("SELECT id FROM trusts WHERE slug = 'east-kent-hospitals-university-nhs-foundation-trust'").get() as { id: string } | undefined;
  if (eastKent) {
    const q = db
      .prepare(
        "UPDATE hospitals SET type = 'AE', trust_id = ?, opening_hours = 'Open: 24 hours, 7 days a week', updated_at = datetime('now') WHERE slug = 'qeqm-hospital-margate' AND (type != 'AE' OR trust_id != ?)"
      )
      .run(eastKent.id, eastKent.id);
    if (q.changes > 0) console.log("  Corrected qeqm-hospital-margate → A&E (East Kent)");
  }
  // Maidstone Hospital is run by Maidstone and Tunbridge Wells NHS Trust (as
  // its own description says), not East Kent.
  const mtw = db.prepare("SELECT id FROM trusts WHERE slug = 'maidstone-and-tunbridge-wells-nhs-trust'").get() as { id: string } | undefined;
  if (mtw) {
    const m = db.prepare("UPDATE hospitals SET trust_id = ?, updated_at = datetime('now') WHERE slug = 'maidstone-hospital' AND trust_id != ?").run(mtw.id, mtw.id);
    if (m.changes > 0) console.log("  Re-attributed maidstone-hospital → Maidstone and Tunbridge Wells NHS Trust");
  }

  // Coordinate corrections, audited Dec 2026 against OpenStreetMap hospital
  // footprints (name + street address matched) and postcodes.io for the
  // official postcode where OSM had no match. Some seeds were 5–73 km out
  // (South Tyrone was plotted in Downpatrick), which broke near-me ordering,
  // the map and every "nearest department" distance.
  const COORDINATE_FIXES: Record<string, [number, number]> = {
    "alexandra-hospital-redditch": [52.2803, -1.9127],
    "antrim-area-hospital": [54.7325, -6.1887],
    "borders-general-hospital": [55.5953, -2.7433],
    "burnley-general-hospital": [53.8089, -2.2289],
    "causeway-area-hospital": [55.1245, -6.6538],
    "cheltenham-general-hospital": [51.8931, -2.0722],
    "craigavon-area-hospital": [54.4344, -6.411],
    "cumberland-centre-utc": [50.3727, -4.1534],
    "cumberland-infirmary-carlisle": [54.896, -2.9557],
    "dumfries-and-galloway-royal-infirmary": [55.0585, -3.6593],
    "forth-valley-royal-hospital": [56.0258, -3.8477],
    "freeman-hospital": [55.0025, -1.5938],
    "glangwili-general-hospital": [51.8681, -4.2835],
    "grantham-and-district-hospital": [52.9209, -0.6419],
    "hairmyres-hospital": [55.7589, -4.2225],
    "kent-and-canterbury-hospital": [51.2659, 1.0872],
    "kings-mill-hospital": [53.1346, -1.2336],
    "lagan-valley-hospital": [54.5052, -6.045],
    "leighton-hospital": [53.1192, -2.4762],
    "lincoln-county-hospital": [53.2336, -0.5187],
    "maidstone-hospital": [51.2749, 0.4849],
    "mid-ulster-hospital": [54.7617, -6.6139],
    "midland-metropolitan-university-hospital": [52.4911, -1.9497],
    "newton-abbot-community-hospital": [50.5392, -3.6122],
    "ninewells-hospital": [56.4636, -3.038],
    "prince-charles-hospital": [51.7634, -3.3855],
    "princess-royal-hospital": [52.7124, -2.5119],
    "princess-royal-university-hospital": [51.3662, 0.0587],
    "queen-elizabeth-hospital-woolwich": [51.4777, 0.0498],
    "queens-hospital-burton": [52.8172, -1.6553],
    "royal-alexandra-hospital-paisley": [55.8352, -4.4362],
    "royal-children-s-hospital": [54.5942, -5.954],
    "royal-cornwall-hospital": [50.2669, -5.0932],
    "royal-preston-hospital": [53.79, -2.7063],
    "royal-shrewsbury-hospital": [52.709, -2.7936],
    "royal-stoke-university-hospital": [53.0029, -2.2129],
    "royal-victoria-hospital": [54.5948, -5.9549],
    "south-tyrone-hospital": [54.5101, -6.7694],
    "south-west-acute-hospital": [54.3666, -7.6379],
    "the-grange-university-hospital": [51.6484, -2.9974],
    "torbay-hospital": [50.4817, -3.554],
    "tunbridge-wells-hospital": [51.1492, 0.3079],
    "university-hospital-ayr": [55.4307, -4.5982],
    "university-hospital-crosshouse": [55.6138, -4.5399],
    "university-hospital-monklands": [55.8662, -4.0004],
    "victoria-hospital-deal": [51.2194, 1.3895],
    "victoria-hospital-kirkcaldy": [56.1246, -3.1593],
    "west-cumberland-hospital": [54.5292, -3.5616],
    "westmorland-general-hospital": [54.3066, -2.7325],
    "william-harvey-hospital": [51.1418, 0.9163],
    "ysbyty-gwynedd": [53.2087, -4.1601],
  };
  const fixCoords = db.prepare(
    "UPDATE hospitals SET lat = ?, lng = ?, updated_at = datetime('now') WHERE slug = ? AND (lat IS NULL OR lng IS NULL OR abs(lat - ?) > 0.0005 OR abs(lng - ?) > 0.0005)"
  );
  let coordFixes = 0;
  for (const [slug, [lat, lng]] of Object.entries(COORDINATE_FIXES)) {
    coordFixes += fixCoords.run(lat, lng, slug, lat, lng).changes;
  }
  if (coordFixes > 0) console.log(`  Corrected coordinates for ${coordFixes} hospitals`);

  for (const c of CORRECTIONS) {
    const res = db
      .prepare(`UPDATE hospitals SET ${c.column} = ?, updated_at = datetime('now') WHERE slug = ? AND (${c.column} IS NULL OR ${c.column} != ?)`)
      .run(c.value, c.slug, c.value);
    if (res.changes > 0) console.log(`  Corrected ${c.slug}.${c.column} → ${c.value}`);
  }

  // Contact details and alternative names, backfilled from OpenStreetMap
  // hospital records (see data/hospital-details.json, "source" per entry).
  // Only fills fields that are empty, so hand-curated values always win.
  const detailsPath = path.join(process.cwd(), "data", "hospital-details.json");
  if (fs.existsSync(detailsPath)) {
    const details = JSON.parse(fs.readFileSync(detailsPath, "utf-8")) as Record<
      string,
      { address?: string; postcode?: string; phone?: string; aliases?: string }
    >;
    let filled = 0;
    for (const [slug, d] of Object.entries(details)) {
      for (const col of ["address", "postcode", "phone", "aliases"] as const) {
        const v = d[col];
        if (!v) continue;
        filled += db
          .prepare(`UPDATE hospitals SET ${col} = ?, updated_at = datetime('now') WHERE slug = ? AND (${col} IS NULL OR ${col} = '')`)
          .run(v, slug).changes;
      }
    }
    if (filled > 0) console.log(`  Backfilled ${filled} contact/alias fields`);
  }

  // Earlier scraper versions stored one-off notices ("Open: Reopening at 5.",
  // "Open: Closing at 7pm on Monday 16 November.") as permanent opening hours.
  // Clear them; the scraper now refills from the unit's regular hours.
  const clearedHours = db
    .prepare(
      `UPDATE hospitals SET opening_hours = NULL, updated_at = datetime('now')
       WHERE opening_hours LIKE 'Open: Reopening%' OR opening_hours LIKE 'Open: Re-opening%'
          OR opening_hours LIKE 'Open: Closing%' OR opening_hours LIKE 'Open: Closed%'
          OR opening_hours LIKE 'Open: Temporarily%' OR opening_hours LIKE 'Open: Currently%'`
    )
    .run();
  if (clearedHours.changes > 0) console.log(`  Cleared ${clearedHours.changes} transient opening-hours notices`);

  // North Cheshire & Mersey's page froze at "Wait times last updated: 22 Dec
  // 2026 06:35" and kept serving the same figures; the scraper now refuses
  // pages whose own stamp is stale, but readings stored before that fix are
  // still in charts and history. Mark them stuck ('frozen' = ignored by every
  // page query). Bounded to before the fix deployed, so it never touches
  // readings from after the feed recovers.
  const ncmStale = db
    .prepare(
      `UPDATE wait_readings SET freshness = 'frozen'
       WHERE freshness = 'live'
         AND scraped_at >= '2026-12-22 06:35' AND scraped_at < '2026-12-27 17:00'
         AND hospital_id IN (SELECT id FROM hospitals WHERE slug IN ('warrington-hospital', 'runcorn-urgent-treatment-centre'))`
    )
    .run();
  // When Runcorn's panel said "Data unavailable" the parser picked up
  // Warrington's figure from the shared container. Those readings match
  // Warrington's band in the same scrape run; they were never Runcorn's.
  const runcornBorrowed = db
    .prepare(
      `UPDATE wait_readings SET freshness = 'frozen'
       WHERE freshness = 'live' AND wait_band IS NOT NULL
         AND hospital_id = (SELECT id FROM hospitals WHERE slug = 'runcorn-urgent-treatment-centre')
         AND EXISTS (
           SELECT 1 FROM wait_readings w
           WHERE w.hospital_id = (SELECT id FROM hospitals WHERE slug = 'warrington-hospital')
             AND w.wait_band = wait_readings.wait_band
             AND w.wait_minutes = wait_readings.wait_minutes
             AND ABS(julianday(w.scraped_at) - julianday(wait_readings.scraped_at)) < 2.0 / 1440
         )`
    )
    .run();
  if (ncmStale.changes + runcornBorrowed.changes > 0) {
    console.log(`  Marked ${ncmStale.changes} stale North Cheshire and ${runcornBorrowed.changes} mis-attributed Runcorn readings as not live`);
  }

  const results = await runAllScrapers();

  let totalUpdated = 0;
  let totalErrors = 0;

  for (const r of results) {
    const status = r.success ? "✓" : "✗";
    console.log(`  ${status} ${r.source}: ${r.hospitalsUpdated} updated`);
    if (r.errors.length > 0) {
      for (const e of r.errors) console.error(`    Error: ${e}`);
    }
    totalUpdated += r.hospitalsUpdated;
    totalErrors += r.errors.length;
  }

  // Parser change-detection: each configured source maps a known number of
  // hospitals. If a scrape returns far fewer than that, the trust has probably
  // restructured its page — a silent partial break that the staleness alert
  // (48h) would miss for days. Surface it now as a CI warning. (Wales and NI
  // discover their hospitals dynamically, so they are not checked here.)
  const expectedBySource = new Map(SOURCES.map((s) => [s.name, s.hospitals.length]));
  const degraded: string[] = [];
  for (const r of results) {
    const expected = expectedBySource.get(r.source);
    if (expected && expected >= 2 && r.hospitalsUpdated < Math.ceil(expected / 2)) {
      degraded.push(
        `${r.source}: only ${r.hospitalsUpdated}/${expected} hospitals returned`
      );
    }
  }
  if (degraded.length > 0) {
    console.warn(
      "Possible parser degradation — source returned far fewer hospitals than it maps:"
    );
    for (const d of degraded) console.warn(`::warning::${d}`);
  }

  // Prune readings older than 35 days. Four weeks of history feeds the
  // hour-of-day / day-of-week "busiest times" charts (getHospitalWaitPatterns);
  // ~65 live units x 48 readings/day x 35 days is ~110k rows, well within SQLite.
  const pruned = db
    .prepare("DELETE FROM wait_readings WHERE scraped_at < datetime('now', '-35 days')")
    .run();
  console.log(`  Pruned ${pruned.changes} old readings`);

  // Purge any implausible readings already stored (the scrape guard stops new
  // ones, but the persisted DB may hold glitches captured before the guard —
  // e.g. a 23h Derriford reading. Removing them here heals the live site and
  // the 24h history tables immediately rather than waiting for them to age out
  // of the 2-hour freshness window.
  const badPruned = db
    .prepare("DELETE FROM wait_readings WHERE wait_minutes > ?")
    .run(PLAUSIBLE_MAX_MINUTES);
  if (badPruned.changes > 0)
    console.log(
      `  Purged ${badPruned.changes} implausible readings (> ${PLAUSIBLE_MAX_MINUTES} min)`
    );

  console.log(
    `[${new Date().toISOString()}] Done — ${totalUpdated} hospitals updated, ${totalErrors} errors`
  );

  // Checkpoint the WAL into the main DB file and close cleanly. CI now caches
  // the -wal/-shm sidecars too, so this is defense-in-depth — but keep it: a
  // checkpointed single-file DB is what every downstream consumer expects.
  db.pragma("wal_checkpoint(TRUNCATE)");
  db.close();

  const allFailed = results.every((r) => !r.success);
  process.exit(allFailed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
