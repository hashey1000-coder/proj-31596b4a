import { SOURCES, type WaitMetric } from "./scrapers/sources";

// Northern Ireland's EDs come from their own scraper (not SOURCES). nidirect
// describes its figure as the "median times of patients currently waiting in
// ED ... from arrival to being seen by a clinician".
const NI_TRUST_NAME = "HSC Northern Ireland";

interface MetricCopy {
  /** Short label above the number. */
  label: string;
  /** One sentence saying what the number is, in plain words. */
  explain: string;
}

export const WAIT_METRICS: Record<WaitMetric, MetricCopy> = {
  longest: {
    label: "Longest current wait",
    explain:
      "This is how long the longest-waiting patient there now has been waiting, so many people are seen sooner.",
  },
  average: {
    label: "Average wait",
    explain: "This is an average across patients, so your own wait could be shorter or longer.",
  },
  median: {
    label: "Median wait",
    explain:
      "This is the middle wait of patients there now, from arrival to being seen by a clinician.",
  },
  "triage-average": {
    label: "Average wait for triage",
    explain:
      "This is the average time to first assessment (triage) over the last hour, not the full wait to see a doctor.",
  },
};

// Keyed by hospital slug, not trust: some hospitals are filed under a
// different trust record from the source that feeds them (e.g. Royal Cornwall
// Hospital sits under "Royal Cornwall Hospitals NHS Trust" but its live figure
// comes from the "Cornwall NHS Trusts" page).
const BY_SLUG = new Map<string, WaitMetric>();
const LIVE_FEED_SLUGS = new Set<string>();
for (const s of SOURCES) {
  for (const h of s.hospitals) {
    LIVE_FEED_SLUGS.add(h.slug);
    if (s.metric) BY_SLUG.set(h.slug, s.metric);
  }
}

/**
 * True when we scrape a live feed for this department (it is mapped in
 * SOURCES), so a missing figure means the feed isn't giving an up-to-date one
 * (stale "last updated" stamp, error, or nothing parseable), not that the
 * trust publishes none. Northern Ireland is discovered dynamically and not
 * covered here.
 */
export function hasLiveFeed(slug: string): boolean {
  return LIVE_FEED_SLUGS.has(slug);
}

/** What a department's live figure measures, or null when its source doesn't say. */
export function waitMetricFor(
  slug: string,
  trustName: string | null | undefined
): MetricCopy | null {
  const m = BY_SLUG.get(slug) ?? (trustName === NI_TRUST_NAME ? "median" : undefined);
  return m ? WAIT_METRICS[m] : null;
}
