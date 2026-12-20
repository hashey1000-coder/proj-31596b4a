import Link from "next/link";
import { Fragment } from "react";
import { AdSlot, AdRepeater } from "@/components/AdSlot";
import { PageTrust } from "@/components/PageTrust";
import { getAllHospitalsWithWaits, getNationalStats, type HospitalWithWait } from "@/lib/data/hospitals";
import { formatWaitTime, waitSeverity, severityDotColor } from "@/lib/utils";

// Landing page for one department type (urgent treatment centres or minor
// injury units): every unit we track of that type, live waits first, grouped
// by region, plus plain-English guidance on when to use it instead of A&E.

export interface HubFaq {
  q: string;
  a: string;
}

function regionSlug(region: string): string {
  return region.toLowerCase().replace(/\s+&\s+/g, "-and-").replace(/\s+/g, "-");
}

function byWait(a: HospitalWithWait, b: HospitalWithWait): number {
  if (a.wait_minutes !== null && b.wait_minutes === null) return -1;
  if (a.wait_minutes === null && b.wait_minutes !== null) return 1;
  if (a.wait_minutes !== null && b.wait_minutes !== null) return a.wait_minutes - b.wait_minutes;
  return a.name.localeCompare(b.name);
}

function UnitRow({ h }: { h: HospitalWithWait }) {
  const severity = waitSeverity(h.wait_minutes);
  return (
    <li>
      <Link
        href={`/hospitals/${h.slug}`}
        className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 hover:border-[#005EB8] transition-colors"
      >
        <span>
          <span className="block font-medium text-gray-900">{h.name}</span>
          <span className="block text-xs text-gray-500">
            {[h.city, h.opening_hours?.replace(/^Open:\s*/, "")].filter(Boolean).join(" · ")}
          </span>
        </span>
        {h.wait_minutes !== null ? (
          <span className="flex items-center gap-1.5 text-right shrink-0">
            <span className={`w-2 h-2 rounded-full ${severityDotColor(severity)}`} />
            <span className="font-bold text-gray-900">{h.wait_band ?? (h.wait_minutes === 0 ? "No queue" : formatWaitTime(h.wait_minutes))}</span>
          </span>
        ) : (
          <span className="text-xs text-gray-500 shrink-0">No live feed</span>
        )}
      </Link>
    </li>
  );
}

export function UnitTypeHub({
  type,
  heading,
  intro,
  whenToUse,
  faqs,
}: {
  type: "UTC" | "MIU";
  heading: string;
  intro: string;
  whenToUse: { title: string; items: string[] }[];
  faqs: HubFaq[];
}) {
  const units = getAllHospitalsWithWaits().filter((h) => h.type === type).sort(byWait);
  const live = units.filter((h) => h.wait_minutes !== null);
  const nationalAvg = getNationalStats().avgWait;
  const avg = live.length ? Math.round(live.reduce((s, h) => s + h.wait_minutes!, 0) / live.length) : null;

  const regions = new Map<string, HospitalWithWait[]>();
  for (const h of units) {
    const r = h.region ?? "Other";
    regions.set(r, [...(regions.get(r) ?? []), h]);
  }
  const regionList = [...regions.entries()].sort((a, b) => b[1].length - a[1].length);

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
      <nav className="text-sm text-gray-500 mb-4">
        <Link href="/" className="hover:text-gray-700">Home</Link> &rsaquo; {heading}
      </nav>
      <h1 className="text-3xl font-bold text-gray-900 mb-3">{heading}</h1>
      <p className="text-gray-600 mb-2">{intro}</p>
      <p className="text-sm text-gray-500 mb-8">
        Tracking {units.length} units · {live.length} with a live wait right now
        {avg !== null && (
          <>
            {" "}· average live wait <strong>{formatWaitTime(avg)}</strong>
            {nationalAvg > 0 && <> (A&E average {formatWaitTime(nationalAvg)})</>}
          </>
        )}
        .
      </p>

      {live.length > 0 && (
        <section className="mb-10">
          <h2 className="text-xl font-semibold text-gray-900 mb-3">Shortest waits right now</h2>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {live.slice(0, 6).map((h) => (
              <UnitRow key={h.id} h={h} />
            ))}
          </ul>
        </section>
      )}

      <AdSlot unit="Aewaittimes_Uk_Leaderboard" className="mb-10" />

      <section className="mb-10">
        <h2 className="text-xl font-semibold text-gray-900 mb-3">All units by region</h2>
        {regionList.map(([region, list], i) => (
          <Fragment key={region}>
          {i > 0 && i % 3 === 0 && <AdRepeater className="mb-6" />}
          <div className="mb-6">
            <h3 className="text-base font-semibold text-gray-800 mb-2">
              {region !== "Other" ? (
                <Link href={`/regions/${regionSlug(region)}`} className="hover:text-[#005EB8]">
                  {region}
                </Link>
              ) : (
                region
              )}{" "}
              <span className="text-sm font-normal text-gray-500">({list.length})</span>
            </h3>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {list.map((h) => (
                <UnitRow key={h.id} h={h} />
              ))}
            </ul>
          </div>
          </Fragment>
        ))}
      </section>

      <AdSlot unit="Aewaittimes_Uk_In_Content" className="mb-10" />

      <section className="mb-10 grid grid-cols-1 md:grid-cols-2 gap-4">
        {whenToUse.map((block) => (
          <div key={block.title} className="rounded-2xl border border-gray-200 bg-white p-5">
            <h2 className="text-lg font-semibold text-gray-900 mb-2">{block.title}</h2>
            <ul className="list-disc pl-5 text-sm text-gray-700 space-y-1">
              {block.items.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <AdRepeater className="mb-10" />

      <section className="mb-10">
        <h2 className="text-xl font-semibold text-gray-900 mb-3">Frequently asked questions</h2>
        <div className="space-y-4">
          {faqs.map((f) => (
            <div key={f.q}>
              <h3 className="font-semibold text-gray-900">{f.q}</h3>
              <p className="text-sm text-gray-700 mt-1">{f.a}</p>
            </div>
          ))}
        </div>
      </section>

      <p className="text-sm text-gray-600 mb-6">
        In a life-threatening emergency call <strong>999</strong>. If you are not sure where to go, use{" "}
        <a href="https://111.nhs.uk/" className="text-[#005EB8] underline">NHS 111 online</a> or call 111.
        Looking for a full A&E? See <Link href="/near-me" className="text-[#005EB8] underline">A&E near me</Link>.
      </p>
      <PageTrust />
    </div>
  );
}
