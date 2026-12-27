import { getDb } from "../db";
import { generateId } from "../utils";

// Absolute plausibility ceiling for a "longest wait to be seen", in minutes.
// Raised from 15h to 20h in Dec 2026: Leighton's own dashboard published real
// crisis-level Majors waits of 15-18h for hours at a time, and the 15h cap
// threw them away. 20h still rejects the glitch that prompted the guard
// (Derriford 1422 min, ~23.7h). Deliberately an ABSOLUTE ceiling, not a
// relative "sudden jump" guard: a relative guard was tried and removed because
// it also rejected legitimate crisis-level steps (Midland Met's real 10h16m
// after a 2h36m reading), freezing a hospital at a stale value.
export const PLAUSIBLE_MAX_MINUTES = 20 * 60;
const MAX_PLAUSIBLE_PATIENTS = 2000;

export interface ReadingInput {
  hospitalId: string;
  waitMinutes: number | null;
  waitBand?: string | null;
  patientsWaiting?: number | null;
  totalPatients?: number | null;
}

export interface ReadingResult {
  inserted: boolean;
  /** Set when the reading was rejected as implausible. */
  reason?: string;
  /** Set when the feed has repeated this exact reading long enough to be stuck. */
  frozen?: boolean;
}

// A feed that repeats exactly the same wait AND patient count for this long
// is stuck at the source, not live (observed Dec 2026: Estuary View "80 min,
// 14 waiting" and Kingsbridge "4 min, 1 waiting" unchanged for 24h+ while
// their pages still claimed a fresh "Last updated" time). Real departments
// with a non-zero wait never hold an identical exact figure for half a day.
export const FROZEN_AFTER_MINUTES = 12 * 60;
// Guard against a sparse run (scraper outages) looking like a long freeze.
const FROZEN_MIN_READINGS = 8;

interface RunRow {
  id: string;
  wait_minutes: number | null;
  wait_band: string | null;
  patients_waiting: number | null;
  scraped_at: string;
}

/**
 * If `wait`/`patients` continue an unbroken run of identical readings that
 * started at least FROZEN_AFTER_MINUTES ago, return the ids in that run.
 * Zero waits (a quiet or closed unit) and published bands ("Over 4 hours" can
 * genuinely hold all day) are never treated as frozen.
 */
function frozenRunIds(
  db: ReturnType<typeof getDb>,
  hospitalId: string,
  wait: number | null,
  band: string | null,
  patients: number | null
): string[] | null {
  if (wait === null || wait === 0 || band) return null;
  const rows = db
    .prepare(
      `SELECT id, wait_minutes, wait_band, patients_waiting, scraped_at
       FROM wait_readings
       WHERE hospital_id = ? AND scraped_at > datetime('now', '-3 days')
       ORDER BY scraped_at DESC`
    )
    .all(hospitalId) as RunRow[];
  const run: RunRow[] = [];
  for (const r of rows) {
    if (r.wait_minutes !== wait || r.wait_band || r.patients_waiting !== patients) break;
    run.push(r);
  }
  if (run.length < FROZEN_MIN_READINGS) return null;
  const startedMs = new Date(run[run.length - 1].scraped_at.replace(" ", "T") + "Z").getTime();
  if (Date.now() - startedMs < FROZEN_AFTER_MINUTES * 60_000) return null;
  return run.map((r) => r.id);
}

// Drop negative or absurd patient counts to null rather than storing nonsense.
function sanitizeCount(
  v: number | null | undefined,
  max: number
): number | null {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  if (v < 0 || v > max) return null;
  return Math.round(v);
}

/**
 * Validate and record one wait reading. A clearly-impossible wait (negative, or
 * above the plausibility ceiling) is rejected and returned with a reason so the
 * scraper can log it; everything else is stored, with patient counts sanitized.
 * Centralising this keeps every scraper (generic, Wales, Northern Ireland) on
 * the same guard instead of each re-implementing (or missing) it.
 */
export function recordReading(input: ReadingInput): ReadingResult {
  const wait = input.waitMinutes;

  if (wait !== null) {
    if (!Number.isFinite(wait) || wait < 0) {
      return { inserted: false, reason: `invalid wait: ${wait}` };
    }
    if (wait > PLAUSIBLE_MAX_MINUTES) {
      return {
        inserted: false,
        reason: `implausible wait ${Math.round(wait)} min (> ${PLAUSIBLE_MAX_MINUTES})`,
      };
    }
  }

  const db = getDb();
  const roundedWait = wait === null ? null : Math.round(wait);
  const band = wait === null ? null : (input.waitBand ?? null);
  const patients = sanitizeCount(input.patientsWaiting, MAX_PLAUSIBLE_PATIENTS);

  // Frozen readings are kept (so the next scrape can tell the freeze is still
  // going) but marked, and every page query ignores them; the whole run is
  // re-marked so the stuck figure also drops out of charts and averages.
  const runIds = frozenRunIds(db, input.hospitalId, roundedWait, band, patients);
  const freshness = runIds ? "frozen" : "live";
  if (runIds) {
    const mark = db.prepare("UPDATE wait_readings SET freshness = 'frozen' WHERE id = ?");
    for (const id of runIds) mark.run(id);
  }

  db.prepare(
    `INSERT INTO wait_readings (id, hospital_id, wait_minutes, wait_band, patients_waiting, total_patients, source_timestamp, freshness)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'), ?)`
  ).run(
    generateId(),
    input.hospitalId,
    roundedWait,
    band,
    patients,
    sanitizeCount(input.totalPatients, MAX_PLAUSIBLE_PATIENTS),
    freshness
  );

  return { inserted: true, frozen: freshness === "frozen" };
}
