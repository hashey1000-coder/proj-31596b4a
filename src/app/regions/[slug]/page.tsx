import Link from "next/link";
import { AdSlot, AdRepeater } from "@/components/AdSlot";
import { PageTrust } from "@/components/PageTrust";
import { getTowns } from "@/lib/data/towns";
import { notFound } from "next/navigation";
import { getHospitalsByRegion, getRegions, getNationalStats } from "@/lib/data/hospitals";
import { formatWaitTime, waitSeverity, severityDotColor } from "@/lib/utils";
import type { Metadata } from "next";

export function generateStaticParams() {
  const regions = getRegions();
  return regions.map((r) => ({
    slug: r.region.toLowerCase().replace(/\s+&\s+/g, "-and-").replace(/\s+/g, "-"),
  }));
}

function slugToRegion(slug: string): string | null {
  const regions = getRegions();
  const decoded = decodeURIComponent(slug);
  return (
    regions.find(
      (r) =>
        r.region.toLowerCase().replace(/\s+&\s+/g, "-and-").replace(/\s+/g, "-") ===
        decoded
    )?.region ?? null
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const region = slugToRegion(slug);
  if (!region) return { title: "Region Not Found" };
  return {
    title: `A&E Waiting Times ${region} — Live Waits at Every Hospital`,
    description: `Live A&E, urgent treatment centre and minor injury unit waiting times across ${region}, updated every 30 minutes from each NHS trust's own feed. Find the shortest wait near you.`,
    alternates: { canonical: `/regions/${slug}/` },
  };
}

export default async function RegionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const region = slugToRegion(slug);
  if (!region) notFound();

  const hospitals = getHospitalsByRegion(region);
  const nationalAvg = getNationalStats().avgWait;

  const withData = hospitals.filter((h) => h.wait_minutes !== null);
  const avgWait =
    withData.length > 0
      ? Math.round(
          withData.reduce((sum, h) => sum + h.wait_minutes!, 0) / withData.length
        )
      : null;

  const sorted = [...hospitals].sort((a, b) => {
    if (a.wait_minutes !== null && b.wait_minutes === null) return -1;
    if (a.wait_minutes === null && b.wait_minutes !== null) return 1;
    if (a.wait_minutes !== null && b.wait_minutes !== null) return a.wait_minutes - b.wait_minutes;
    return a.name.localeCompare(b.name);
  });

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10">
      <nav className="text-sm text-gray-500 mb-4">
        <Link href="/" className="hover:text-gray-700">
          Home
        </Link>{" "}
        &rsaquo;{" "}
        <Link href="/regions" className="hover:text-gray-700">
          Regions
        </Link>{" "}
        &rsaquo; {region}
      </nav>

      <h1 className="text-3xl font-bold text-gray-900 mb-2">
        A&E waiting times in {region}
      </h1>
      <p className="text-gray-600 mb-2">
        Live waits at{" "}
        {(
          [
            ["AE", "A&E department", "A&E departments"],
            ["UTC", "urgent treatment centre", "urgent treatment centres"],
            ["MIU", "minor injury unit", "minor injury units"],
          ] as const
        )
          .map(([t, one, many]) => {
            const n = hospitals.filter((h) => h.type === t).length;
            return n ? `${n} ${n === 1 ? one : many}` : null;
          })
          .filter(Boolean)
          .join(", ")}{" "}
        in {region}, sorted shortest first.
      </p>
      {avgWait !== null && (
        <p className="text-sm text-gray-500 mb-8">
          Region average: <strong>{formatWaitTime(avgWait)}</strong>
        </p>
      )}

      <AdSlot unit="Aewaittimes_Uk_Leaderboard" className="mb-8" />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {sorted.map((hospital) => {
          const severity = waitSeverity(hospital.wait_minutes);
          return (
            <Link
              key={hospital.id}
              href={`/hospitals/${hospital.slug}`}
              className="rounded-xl border border-gray-200 bg-white p-5 hover:shadow-md hover:-translate-y-0.5 transition-all"
            >
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="font-semibold text-gray-900">
                    {hospital.name}
                  </h3>
                  <p className="text-sm text-gray-500 mt-0.5">
                    {hospital.city}
                  </p>
                  <span className="inline-block mt-2 text-xs font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                    {hospital.type}
                  </span>
                </div>
                {hospital.wait_minutes !== null ? (
                  <div className="text-right">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full ${severityDotColor(severity)}`}
                      />
                      <span className={`${hospital.wait_band ? "text-sm" : "text-xl"} font-bold text-gray-900`}>
                        {hospital.wait_band ?? hospital.wait_minutes}
                      </span>
                    </div>
                    {!hospital.wait_band && (
                      <>
                        <p className="text-xs text-gray-500">min</p>
                        <p className="text-xs text-gray-500">
                          ~ {formatWaitTime(hospital.wait_minutes)}
                        </p>
                      </>
                    )}
                  </div>
                ) : hospital.typical_wait_minutes !== null ? (
                  <div className="text-right">
                    <span className="text-lg font-bold text-gray-700">
                      ~ {formatWaitTime(hospital.typical_wait_minutes)}
                    </span>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      Typical · {hospital.typical_source}
                    </p>
                  </div>
                ) : (
                  <div className="text-right">
                    <span className="text-xs text-gray-500">No data</span>
                    {nationalAvg > 0 && (
                      <p className="text-xs text-gray-500 mt-0.5">
                        National avg:{" "}
                        <span className="font-semibold">{nationalAvg} min</span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            </Link>
          );
        })}
      </div>
      <AdSlot unit="Aewaittimes_Uk_In_Content" className="mt-10" />
      {(() => {
        const towns = getTowns().filter((t) => t.region === region);
        if (towns.length < 2) return null;
        return (
          <div className="mt-10">
            <h2 className="text-lg font-semibold text-gray-900 mb-3">Towns in {region}</h2>
            <ul className="flex flex-wrap gap-2">
              {towns.map((t) => (
                <li key={t.slug}>
                  <Link
                    href={`/towns/${t.slug}`}
                    className="inline-block rounded-full border border-gray-200 bg-white px-3 py-1 text-sm text-gray-700 hover:border-[#005EB8] hover:text-[#005EB8]"
                  >
                    A&E near {t.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        );
      })()}
      <AdRepeater className="mt-10" />
      <PageTrust />
    </div>
  );
}
