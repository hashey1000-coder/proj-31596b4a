import { getAllHospitalsWithWaits, type HospitalWithWait } from "./hospitals";
import { getDb } from "../db";
import { TOWN_COORDS } from "../town-coords";
import { haversineDistance, slugify } from "../utils";

/** How far around a town we look for other departments. */
export const TOWN_RADIUS_MILES = 20;
/** Most units listed on a town page (units in the town itself always show). */
const MAX_UNITS = 12;
const KM_PER_MILE = 1.609344;

export interface Town {
  name: string;
  slug: string;
  region: string | null;
  country: string;
  lat: number;
  lng: number;
}

export interface NearbyUnit extends HospitalWithWait {
  miles: number;
  inTown: boolean;
}

/** Specialist units that shouldn't be offered to the general public as "the quickest". */
export function isChildrensUnit(h: { name: string }): boolean {
  return /children/i.test(h.name);
}

export function townSlug(name: string): string {
  return slugify(name.replace(/['’]/g, ""));
}

let townsCache: Town[] | null = null;

/** Every town (hospitals.city) with at least one department we track. */
export function getTowns(): Town[] {
  if (townsCache) return townsCache;
  const byCity = new Map<string, HospitalWithWait[]>();
  for (const h of getAllHospitalsWithWaits()) {
    if (!h.city || h.lat === null || h.lng === null) continue;
    const list = byCity.get(h.city) ?? [];
    list.push(h);
    byCity.set(h.city, list);
  }
  townsCache = [...byCity.entries()]
    .map(([name, hs]) => {
      // Town centre from OS Open Names where we have it; otherwise the
      // average position of the town's own departments.
      const c = TOWN_COORDS[name] ?? {
        lat: hs.reduce((s, h) => s + h.lat!, 0) / hs.length,
        lng: hs.reduce((s, h) => s + h.lng!, 0) / hs.length,
      };
      return {
        name,
        slug: townSlug(name),
        region: hs[0].region,
        country: hs[0].country,
        lat: c.lat,
        lng: c.lng,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return townsCache;
}

export function getTownBySlug(slug: string): Town | null {
  return getTowns().find((t) => t.slug === slug) ?? null;
}

function milesFrom(town: Town, h: HospitalWithWait): number {
  return haversineDistance(town.lat, town.lng, h.lat!, h.lng!) / KM_PER_MILE;
}

/**
 * Departments in the town plus the nearest others within TOWN_RADIUS_MILES,
 * closest first.
 */
export function getUnitsNearTown(town: Town): NearbyUnit[] {
  const all = getAllHospitalsWithWaits()
    .filter((h) => h.lat !== null && h.lng !== null)
    .map((h) => ({ ...h, miles: milesFrom(town, h), inTown: h.city === town.name }))
    .sort((a, b) => a.miles - b.miles);
  const inTown = all.filter((h) => h.inTown);
  const others = all
    .filter((h) => !h.inTown && h.miles <= TOWN_RADIUS_MILES)
    .slice(0, Math.max(0, MAX_UNITS - inTown.length));
  return [...inTown, ...others].sort((a, b) => a.miles - b.miles);
}

/** Nearest full A&E (not children-only), however far — for towns with only a UTC/MIU nearby. */
export function getNearestAe(town: Town): NearbyUnit | null {
  return (
    getAllHospitalsWithWaits()
      .filter((h) => h.type === "AE" && !isChildrensUnit(h) && h.lat !== null && h.lng !== null)
      .map((h) => ({ ...h, miles: milesFrom(town, h), inTown: h.city === town.name }))
      .sort((a, b) => a.miles - b.miles)[0] ?? null
  );
}

/** Other towns with pages, closest first (for internal links). */
export function getNearbyTowns(town: Town, limit = 6): (Town & { miles: number })[] {
  return getTowns()
    .filter((t) => t.slug !== town.slug)
    .map((t) => ({ ...t, miles: haversineDistance(town.lat, town.lng, t.lat, t.lng) / KM_PER_MILE }))
    .sort((a, b) => a.miles - b.miles)
    .slice(0, limit);
}

export interface HourlyWaitProfile {
  /** Average live wait (minutes) for each UK clock hour 0–23. */
  hours: { hour: number; avg: number; readings: number }[];
  departments: { name: string; slug: string }[];
  days: number;
  readings: number;
}

const UK_HOUR = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "numeric", hourCycle: "h23" });
const UK_DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", dateStyle: "short" });

/**
 * Average live wait by hour of day over the last 7 days, across the nearby
 * departments that report around the clock. Units that close overnight are
 * left out (they'd make the night look quieter than it is), as are banded
 * readings ("Over 4 hours" isn't a number you can average). Returns null
 * until there's enough history for every hour.
 */
export function getHourlyWaitProfile(units: NearbyUnit[]): HourlyWaitProfile | null {
  const candidates = units.filter((u) => !isChildrensUnit(u));
  if (candidates.length === 0) return null;
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT hospital_id, scraped_at, wait_minutes FROM wait_readings
       WHERE hospital_id IN (${candidates.map(() => "?").join(",")})
         AND wait_minutes IS NOT NULL AND wait_band IS NULL AND freshness != 'frozen'
         AND scraped_at > datetime('now', '-7 days')`
    )
    .all(...candidates.map((u) => u.id)) as { hospital_id: string; scraped_at: string; wait_minutes: number }[];

  const parsed = rows.map((r) => {
    const d = new Date(r.scraped_at.replace(" ", "T") + "Z");
    return { id: r.hospital_id, hour: Number(UK_HOUR.format(d)), day: UK_DAY.format(d), mins: r.wait_minutes };
  });

  // Keep departments with readings in at least 20 of the 24 hours.
  const hoursById = new Map<string, Set<number>>();
  for (const r of parsed) {
    if (!hoursById.has(r.id)) hoursById.set(r.id, new Set());
    hoursById.get(r.id)!.add(r.hour);
  }
  const included = new Set([...hoursById.entries()].filter(([, hs]) => hs.size >= 20).map(([id]) => id));
  const used = parsed.filter((r) => included.has(r.id));
  if (used.length === 0) return null;

  const hours = Array.from({ length: 24 }, (_, hour) => {
    const xs = used.filter((r) => r.hour === hour);
    return {
      hour,
      avg: xs.length ? Math.round(xs.reduce((s, r) => s + r.mins, 0) / xs.length) : 0,
      readings: xs.length,
    };
  });
  // Too thin to say anything about some hours: show nothing rather than guess.
  if (hours.some((h) => h.readings < 3)) return null;
  // A 7-day window touches 8 calendar dates; report it as at most a week.
  const days = Math.min(7, new Set(used.map((r) => r.day)).size);
  if (days < 3) return null;

  return {
    hours,
    departments: candidates.filter((u) => included.has(u.id)).map((u) => ({ name: u.name, slug: u.slug })),
    days,
    readings: used.length,
  };
}
