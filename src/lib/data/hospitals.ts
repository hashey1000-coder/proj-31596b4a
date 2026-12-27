import { getDb } from "../db";
import { getTypicalWait } from "../typical-waits";

export interface Hospital {
  id: string;
  name: string;
  slug: string;
  type: string;
  address: string | null;
  city: string | null;
  postcode: string | null;
  phone: string | null;
  website: string | null;
  lat: number | null;
  lng: number | null;
  region: string | null;
  country: string;
  opening_hours: string | null;
  image_url: string | null;
  aliases: string | null;
  about_text: string | null;
  departments: string | null;
  trust_id: string;
  trust_name?: string;
  trust_source_url?: string;
}

export interface HospitalWithWait extends Hospital {
  wait_minutes: number | null;
  /** Source's band wording when it doesn't publish an exact figure */
  wait_band: string | null;
  patients_waiting: number | null;
  total_patients: number | null;
  source_timestamp: string | null;
  freshness: string;
  avg_wait: number | null;
  // Official-statistics fallback (from src/lib/typical-waits.ts), shown only
  // when there is no live wait_minutes.
  typical_wait_minutes: number | null;
  typical_pct_within_4h: number | null;
  typical_period: string | null;
  typical_source: string | null;
}

/** Attach the official-statistics typical wait (if any) by slug. */
function withTypical<T extends { slug: string }>(h: T): T & {
  typical_wait_minutes: number | null;
  typical_pct_within_4h: number | null;
  typical_period: string | null;
  typical_source: string | null;
} {
  const t = getTypicalWait(h.slug);
  return {
    ...h,
    typical_wait_minutes: t?.typicalWaitMinutes ?? null,
    typical_pct_within_4h: t?.pctWithin4h ?? null,
    typical_period: t?.period ?? null,
    typical_source: t?.source ?? null,
  };
}

export interface WaitReading {
  id: string;
  hospital_id: string;
  wait_minutes: number | null;
  wait_band?: string | null;
  patients_waiting: number | null;
  total_patients: number | null;
  source_timestamp: string | null;
  scraped_at: string;
  freshness: string;
}

export function getAllHospitalsWithWaits(): HospitalWithWait[] {
  const db = getDb();
  const rowsAll = db
    .prepare(
      `SELECT h.*, t.name as trust_name, t.source_url as trust_source_url,
              r.wait_minutes, r.wait_band, r.patients_waiting, r.total_patients, r.source_timestamp, r.freshness,
              a.avg_wait
       FROM hospitals h
       JOIN trusts t ON h.trust_id = t.id
       LEFT JOIN (
         SELECT wr.*
         FROM wait_readings wr
         INNER JOIN (
           SELECT hospital_id, MAX(scraped_at) as max_time
           FROM wait_readings
           WHERE scraped_at > datetime('now', '-2 hours') AND freshness != 'frozen'
           GROUP BY hospital_id
         ) latest ON wr.hospital_id = latest.hospital_id AND wr.scraped_at = latest.max_time AND wr.freshness != 'frozen'
       ) r ON h.id = r.hospital_id
       LEFT JOIN (
         SELECT hospital_id, ROUND(AVG(wait_minutes)) as avg_wait
         FROM wait_readings
         WHERE wait_minutes IS NOT NULL AND wait_minutes > 0 AND freshness != 'frozen'
         GROUP BY hospital_id
       ) a ON h.id = a.hospital_id
       ORDER BY h.name`
    )
    .all() as HospitalWithWait[];
  return rowsAll.map(withTypical);
}

export function getHospitalBySlug(slug: string): HospitalWithWait | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT h.*, t.name as trust_name, t.source_url as trust_source_url,
              r.wait_minutes, r.wait_band, r.patients_waiting, r.total_patients, r.source_timestamp, r.freshness,
              a.avg_wait
       FROM hospitals h
       JOIN trusts t ON h.trust_id = t.id
       LEFT JOIN (
         SELECT wr.*
         FROM wait_readings wr
         INNER JOIN (
           SELECT hospital_id, MAX(scraped_at) as max_time
           FROM wait_readings
           WHERE scraped_at > datetime('now', '-2 hours') AND freshness != 'frozen'
           GROUP BY hospital_id
         ) latest ON wr.hospital_id = latest.hospital_id AND wr.scraped_at = latest.max_time AND wr.freshness != 'frozen'
       ) r ON h.id = r.hospital_id
       LEFT JOIN (
         SELECT hospital_id, ROUND(AVG(wait_minutes)) as avg_wait
         FROM wait_readings
         WHERE wait_minutes IS NOT NULL AND wait_minutes > 0 AND freshness != 'frozen'
         GROUP BY hospital_id
       ) a ON h.id = a.hospital_id
       WHERE h.slug = ?`
    )
    .get(slug) as HospitalWithWait | undefined;
  return row ? withTypical(row) : null;
}

export function getHospitalReadings(
  hospitalId: string,
  hours: number = 24
): WaitReading[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT * FROM wait_readings
       WHERE hospital_id = ?
         AND scraped_at >= datetime('now', ?)
         AND freshness != 'frozen'
       ORDER BY scraped_at DESC`
    )
    .all(hospitalId, `-${hours} hours`) as WaitReading[];
}

/**
 * True when this unit's feed is still answering but its latest reading was
 * marked stuck (an identical figure repeated for 12h+), so the page can say
 * why it isn't showing a live wait.
 */
export function isFeedFrozen(hospitalId: string): boolean {
  const row = getDb()
    .prepare(
      `SELECT freshness FROM wait_readings
       WHERE hospital_id = ? AND scraped_at > datetime('now', '-2 hours')
       ORDER BY scraped_at DESC LIMIT 1`
    )
    .get(hospitalId) as { freshness: string } | undefined;
  return row?.freshness === "frozen";
}

export function getHospitalsByRegion(region: string): HospitalWithWait[] {
  const db = getDb();
  const rowsRegion = db
    .prepare(
      `SELECT h.*, t.name as trust_name, t.source_url as trust_source_url,
              r.wait_minutes, r.wait_band, r.patients_waiting, r.total_patients, r.source_timestamp, r.freshness,
              a.avg_wait
       FROM hospitals h
       JOIN trusts t ON h.trust_id = t.id
       LEFT JOIN (
         SELECT wr.*
         FROM wait_readings wr
         INNER JOIN (
           SELECT hospital_id, MAX(scraped_at) as max_time
           FROM wait_readings
           WHERE scraped_at > datetime('now', '-2 hours') AND freshness != 'frozen'
           GROUP BY hospital_id
         ) latest ON wr.hospital_id = latest.hospital_id AND wr.scraped_at = latest.max_time AND wr.freshness != 'frozen'
       ) r ON h.id = r.hospital_id
       LEFT JOIN (
         SELECT hospital_id, ROUND(AVG(wait_minutes)) as avg_wait
         FROM wait_readings
         WHERE wait_minutes IS NOT NULL AND wait_minutes > 0 AND freshness != 'frozen'
         GROUP BY hospital_id
       ) a ON h.id = a.hospital_id
       WHERE h.region = ?
       ORDER BY r.wait_minutes ASC`
    )
    .all(region) as HospitalWithWait[];
  return rowsRegion.map(withTypical);
}

export function getLongestWaits(limit: number = 3): HospitalWithWait[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT h.*, t.name as trust_name, t.source_url as trust_source_url,
              r.wait_minutes, r.wait_band, r.patients_waiting, r.total_patients, r.source_timestamp, r.freshness
       FROM hospitals h
       JOIN trusts t ON h.trust_id = t.id
       INNER JOIN (
         SELECT wr.*
         FROM wait_readings wr
         INNER JOIN (
           SELECT hospital_id, MAX(scraped_at) as max_time
           FROM wait_readings
           WHERE scraped_at > datetime('now', '-2 hours') AND freshness != 'frozen'
           GROUP BY hospital_id
         ) latest ON wr.hospital_id = latest.hospital_id AND wr.scraped_at = latest.max_time AND wr.freshness != 'frozen'
       ) r ON h.id = r.hospital_id
       WHERE r.wait_minutes IS NOT NULL
       ORDER BY r.wait_minutes DESC
       LIMIT ?`
    )
    .all(limit) as HospitalWithWait[];
}

// Rankings and national figures are for the general public: leave out
// children-only EDs and specialist units (e.g. emergency gynaecology), which
// could otherwise be shown to an adult as the "quickest A&E".
const GENERAL_DEPARTMENTS_ONLY = `AND h.name NOT LIKE '%Children%' AND h.slug NOT LIKE '%gynaecology%'`;

export function getShortestWaits(limit: number = 3): HospitalWithWait[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT h.*, t.name as trust_name, t.source_url as trust_source_url,
              r.wait_minutes, r.wait_band, r.patients_waiting, r.total_patients, r.source_timestamp, r.freshness
       FROM hospitals h
       JOIN trusts t ON h.trust_id = t.id
       INNER JOIN (
         SELECT wr.*
         FROM wait_readings wr
         INNER JOIN (
           SELECT hospital_id, MAX(scraped_at) as max_time
           FROM wait_readings
           WHERE scraped_at > datetime('now', '-2 hours') AND freshness != 'frozen'
           GROUP BY hospital_id
         ) latest ON wr.hospital_id = latest.hospital_id AND wr.scraped_at = latest.max_time AND wr.freshness != 'frozen'
       ) r ON h.id = r.hospital_id
       WHERE r.wait_minutes IS NOT NULL AND r.wait_minutes > 0
         ${GENERAL_DEPARTMENTS_ONLY}
       ORDER BY r.wait_minutes ASC
       LIMIT ?`
    )
    .all(limit) as HospitalWithWait[];
}

export interface NationalStats {
  totalTracked: number;
  reporting: number;
  avgWait: number;
  medianWait: number;
  shortestWait: { minutes: number; band: string | null; name: string; slug: string };
  longestWait: { minutes: number; band: string | null; name: string; slug: string };
  under30: number;
  between30and60: number;
  over60: number;
  totalPatientsWaiting: number;
  hospitalsReportingPatients: number;
}

export function getNationalStats(): NationalStats {
  const db = getDb();
  const hospitals = db.prepare(
    `SELECT h.name, h.slug, r.wait_minutes, r.wait_band, r.patients_waiting
     FROM hospitals h
     INNER JOIN (
       SELECT wr.*
       FROM wait_readings wr
       INNER JOIN (
         SELECT hospital_id, MAX(scraped_at) as max_time
         FROM wait_readings
         WHERE scraped_at > datetime('now', '-2 hours') AND freshness != 'frozen'
         GROUP BY hospital_id
       ) latest ON wr.hospital_id = latest.hospital_id AND wr.scraped_at = latest.max_time AND wr.freshness != 'frozen'
     ) r ON h.id = r.hospital_id
     WHERE r.wait_minutes IS NOT NULL AND r.wait_minutes > 0
       ${GENERAL_DEPARTMENTS_ONLY}
     ORDER BY r.wait_minutes ASC`
  ).all() as { name: string; slug: string; wait_minutes: number; wait_band: string | null; patients_waiting: number | null }[];

  const totalTracked = db.prepare("SELECT COUNT(*) as c FROM hospitals").get() as { c: number };
  const waits = hospitals.map(h => h.wait_minutes);
  const avg = waits.length > 0 ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length) : 0;
  const median = waits.length > 0 ? waits[Math.floor(waits.length / 2)] : 0;
  const patientsWaiting = hospitals.reduce((sum, h) => sum + (h.patients_waiting || 0), 0);
  const hospitalsWithPatients = hospitals.filter(h => h.patients_waiting !== null && h.patients_waiting > 0).length;

  return {
    totalTracked: totalTracked.c,
    reporting: hospitals.length,
    avgWait: avg,
    medianWait: median,
    shortestWait: hospitals.length > 0
      ? { minutes: hospitals[0].wait_minutes, band: hospitals[0].wait_band, name: hospitals[0].name, slug: hospitals[0].slug }
      : { minutes: 0, band: null, name: "—", slug: "" },
    longestWait: hospitals.length > 0
      ? { minutes: hospitals[hospitals.length - 1].wait_minutes, band: hospitals[hospitals.length - 1].wait_band, name: hospitals[hospitals.length - 1].name, slug: hospitals[hospitals.length - 1].slug }
      : { minutes: 0, band: null, name: "—", slug: "" },
    under30: waits.filter(w => w < 30).length,
    between30and60: waits.filter(w => w >= 30 && w <= 60).length,
    over60: waits.filter(w => w > 60).length,
    totalPatientsWaiting: patientsWaiting,
    hospitalsReportingPatients: hospitalsWithPatients,
  };
}

export function getRegions(): { region: string; country: string; count: number }[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT region, country, COUNT(*) as count
       FROM hospitals
       WHERE region IS NOT NULL
       GROUP BY region
       ORDER BY region`
    )
    .all() as { region: string; country: string; count: number }[];
}

export interface WaitPatterns {
  /** Mean wait (minutes) for each UK-local hour 0–23; null where too few readings. */
  byHour: (number | null)[];
  /** Mean wait for each weekday, Monday first; null where too few readings. */
  byDay: (number | null)[];
  readingCount: number;
  daysCovered: number;
  /** Today's (UK date) longest and shortest readings so far. */
  todayMax: number | null;
  todayMin: number | null;
}

const LONDON_PARTS = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
  weekday: "short",
});
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function londonParts(utc: string) {
  // scraped_at is stored as SQLite UTC "YYYY-MM-DD HH:MM:SS".
  const d = new Date(utc.includes("T") ? utc : utc.replace(" ", "T") + "Z");
  const p = Object.fromEntries(LONDON_PARTS.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), dow: WEEKDAYS.indexOf(p.weekday) };
}

/**
 * Typical wait by hour of day and day of week, computed from this unit's own
 * stored live readings (up to `days` back). Buckets with fewer than
 * `minPerBucket` readings are null so a single odd reading never becomes a
 * "pattern". Returns null when there is not enough history to say anything.
 */
export function getHospitalWaitPatterns(
  hospitalId: string,
  days: number = 28,
  minPerBucket: number = 3
): WaitPatterns | null {
  const rows = getDb()
    .prepare(
      `SELECT wait_minutes, scraped_at FROM wait_readings
       WHERE hospital_id = ? AND wait_minutes IS NOT NULL
         AND freshness != 'frozen'
         AND scraped_at >= datetime('now', ?)`
    )
    .all(hospitalId, `-${days} days`) as { wait_minutes: number; scraped_at: string }[];
  if (rows.length < 24) return null;

  const hourSum = Array(24).fill(0), hourN = Array(24).fill(0);
  const daySum = Array(7).fill(0), dayN = Array(7).fill(0);
  const dates = new Set<string>();
  const today = londonParts(new Date().toISOString()).date;
  let todayMax: number | null = null, todayMin: number | null = null;
  for (const r of rows) {
    const p = londonParts(r.scraped_at);
    dates.add(p.date);
    hourSum[p.hour] += r.wait_minutes; hourN[p.hour]++;
    daySum[p.dow] += r.wait_minutes; dayN[p.dow]++;
    if (p.date === today) {
      todayMax = todayMax === null ? r.wait_minutes : Math.max(todayMax, r.wait_minutes);
      todayMin = todayMin === null ? r.wait_minutes : Math.min(todayMin, r.wait_minutes);
    }
  }
  const mean = (s: number[], n: number[]) => s.map((v, i) => (n[i] >= minPerBucket ? Math.round(v / n[i]) : null));
  const byHour = mean(hourSum, hourN);
  if (byHour.filter((v) => v !== null).length < 12) return null;
  return { byHour, byDay: mean(daySum, dayN), readingCount: rows.length, daysCovered: dates.size, todayMax, todayMin };
}
