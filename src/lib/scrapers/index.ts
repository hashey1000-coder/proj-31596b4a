import { scrapeNorthernIreland } from "./northern-ireland";
import { scrapeSource } from "./generic";
import { SOURCES } from "./sources";

export interface ScrapeResult {
  source: string;
  success: boolean;
  hospitalsUpdated: number;
  errors: string[];
}

export async function runAllScrapers(): Promise<ScrapeResult[]> {
  const results: ScrapeResult[] = [];

  // NHS Wales: aeinfo.nhs.wales was decommissioned (no live A&E waits are
  // published for Wales any more), so it is no longer scraped. Welsh pages show
  // typical waits from StatsWales. scrapeWales() is kept in ./wales for if a
  // live national feed returns.

  const niResult = await scrapeNorthernIreland();
  results.push({ source: "HSC Northern Ireland", ...niResult });

  for (const source of SOURCES) {
    try {
      const result = await scrapeSource(source);
      results.push({ source: source.name, ...result });
    } catch (err) {
      results.push({
        source: source.name,
        success: false,
        hospitalsUpdated: 0,
        errors: [err instanceof Error ? err.message : String(err)],
      });
    }
  }

  return results;
}
