import Link from "next/link";
import { Fragment } from "react";
import { AdSlot, AdRepeater } from "@/components/AdSlot";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { PageTrust } from "@/components/PageTrust";
import { HospitalsMap, type MapHospital } from "@/components/HospitalsMap";
import {
  getTowns,
  getTownBySlug,
  getUnitsNearTown,
  getNearestAe,
  getNearbyTowns,
  getHourlyWaitProfile,
  isChildrensUnit,
  type HourlyWaitProfile,
  TOWN_RADIUS_MILES,
  type NearbyUnit,
  type Town,
} from "@/lib/data/towns";
import {
  formatUkTime,
  formatWaitTime,
  waitSeverity,
  severityDotColor,
  waitText,
} from "@/lib/utils";

export function generateStaticParams() {
  return getTowns().map((t) => ({ slug: t.slug }));
}

const TYPE_LABEL: Record<string, string> = {
  AE: "A&E",
  UTC: "Urgent Treatment Centre",
  MIU: "Minor Injuries Unit",
};

/** Each nation's official finder, for units we don't track. */
const OFFICIAL_FINDER: Record<string, { label: string; url: string }> = {
  England: { label: "NHS website", url: "https://www.nhs.uk/service-search/find-an-urgent-treatment-centre" },
  Scotland: { label: "NHS inform", url: "https://www.nhsinform.scot/scotlands-service-directory/aes-and-minor-injuries-units/" },
  Wales: { label: "NHS 111 Wales", url: "https://111.wales.nhs.uk/localservices/" },
  "Northern Ireland": { label: "nidirect", url: "https://www.nidirect.gov.uk/articles/minor-injuries-units" },
};

function fmtMiles(m: number): string {
  if (m < 1) return "under 1 mile";
  const r = Math.round(m);
  return `${r} mile${r === 1 ? "" : "s"}`;
}

/** "Over 4 hours" reads as "over 4 hours" mid-sentence. */
function inSentence(text: string): string {
  return /^(Over|Under) /.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

function liveText(h: NearbyUnit): string {
  return inSentence(waitText(h.wait_minutes!, h.wait_band));
}

/** One-clause summary of what we know about a unit's wait. */
function waitClause(h: NearbyUnit): string {
  if (h.wait_minutes !== null) return `currently reports a wait of ${liveText(h)}`;
  if (h.typical_wait_minutes !== null)
    return `has no live feed; ${h.typical_source} figures for ${h.typical_period} suggest a typical stay of about ${formatWaitTime(h.typical_wait_minutes)}`;
  return "doesn't publish a wait we can show";
}

function hourLabel(h: number): string {
  if (h === 0) return "midnight";
  if (h === 12) return "midday";
  return h < 12 ? `${h}am` : `${h - 12}pm`;
}

function profileExtremes(profile: HourlyWaitProfile) {
  const sorted = [...profile.hours].sort((a, b) => a.avg - b.avg);
  return { low: sorted[0], high: sorted[sorted.length - 1] };
}

function namesList(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function countsPhrase(units: NearbyUnit[]): string {
  const n = (t: string) => units.filter((u) => u.type === t).length;
  const parts = [
    [n("AE"), "A&E department", "A&E departments"],
    [n("UTC"), "urgent treatment centre", "urgent treatment centres"],
    [n("MIU"), "minor injuries unit", "minor injuries units"],
  ]
    .filter(([c]) => (c as number) > 0)
    .map(([c, one, many]) => `${c} ${c === 1 ? one : many}`);
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

function buildPage(town: Town) {
  const units = getUnitsNearTown(town);
  const nearestAe = getNearestAe(town);
  const general = units.filter((u) => !isChildrensUnit(u));
  const live = general
    .filter((u) => u.wait_minutes !== null)
    .sort((a, b) => a.wait_minutes! - b.wait_minutes!);
  const quickest = live[0] ?? null;
  const longest = live.length > 1 ? live[live.length - 1] : null;
  const urgentCare = general.filter((u) => u.type === "UTC" || u.type === "MIU");
  const aeInList = general.some((u) => u.type === "AE");
  const profile = getHourlyWaitProfile(units);
  const performance = general
    .filter((u) => u.type === "AE" && u.typical_pct_within_4h !== null)
    .sort((a, b) => b.typical_pct_within_4h! - a.typical_pct_within_4h!);
  return { units, nearestAe, live, quickest, longest, urgentCare, aeInList, profile, performance };
}

function buildFaqs(town: Town, p: ReturnType<typeof buildPage>, builtAt: string) {
  const faqs: { q: string; a: string }[] = [];
  if (p.nearestAe) {
    faqs.push({
      q: `Where is the nearest A&E to ${town.name}?`,
      a: `${p.nearestAe.name}${p.nearestAe.city && p.nearestAe.city !== town.name ? ` in ${p.nearestAe.city}` : ""} is the nearest A&E department we track, ${fmtMiles(p.nearestAe.miles)} from ${town.name} in a straight line. It ${waitClause(p.nearestAe)}. In a life-threatening emergency, call 999 rather than travelling yourself.`,
    });
  }
  const uc = p.urgentCare.slice(0, 2);
  faqs.push({
    q: `Is there an urgent treatment centre or minor injuries unit near ${town.name}?`,
    a:
      uc.length > 0
        ? uc
            .map(
              (u, i) =>
                `${i === 0 ? "The nearest we track is " : "There is also "}${u.name} (${TYPE_LABEL[u.type].toLowerCase()}, ${fmtMiles(u.miles)} away)${u.opening_hours ? `, ${u.opening_hours.replace(/^Open:\s*/i, "open ").replace(/\.$/, "")}` : ""}.`
            )
            .join(" ") +
          " These treat minor injuries and illnesses such as sprains, cuts and minor burns, and are often quicker than A&E."
        : `We don't track an urgent treatment centre or minor injuries unit within ${TOWN_RADIUS_MILES} miles of ${town.name}. There may still be one: NHS 111 can tell you the nearest service that's open.`,
  });
  faqs.push({
    q: `What is the A&E waiting time near ${town.name} right now?`,
    a: p.quickest
      ? `At ${builtAt}, the shortest live wait within ${TOWN_RADIUS_MILES} miles of ${town.name} was ${liveText(p.quickest)} at ${p.quickest.name}${p.longest ? `, and the longest was ${liveText(p.longest)} at ${p.longest.name}` : ""}. Waits change through the day and you'll be seen in order of clinical need, not arrival.`
      : `None of the departments we track near ${town.name} publishes a live wait at the moment. Where official statistics exist, we show a typical wait instead, clearly labelled.`,
  });
  if (p.profile) {
    const { low, high } = profileExtremes(p.profile);
    faqs.push({
      q: `When is the quietest time to go to A&E or urgent care near ${town.name}?`,
      a: `Over the past ${p.profile.days} days, live waits at ${namesList(p.profile.departments.map((d) => d.name))} were shortest around ${hourLabel(low.hour)} (about ${formatWaitTime(low.avg)} on average) and longest around ${hourLabel(high.hour)} (about ${formatWaitTime(high.avg)}). That's a pattern, not a promise: a busy night or a major incident can change it, and you should never delay going to A&E if you need it.`,
    });
  }
  return faqs;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const town = getTownBySlug(slug);
  if (!town) return { title: "Town Not Found" };
  const p = buildPage(town);
  const nearest = p.units[0];
  return {
    title: `A&E Waiting Times ${town.name} — Live A&E & Urgent Care Waits Near You`,
    description: `Live waiting times at ${countsPhrase(p.units)} within ${TOWN_RADIUS_MILES} miles of ${town.name}${nearest ? `, including ${nearest.name} (${fmtMiles(nearest.miles)})` : ""}. Distances, opening hours and the quickest option right now.`,
    alternates: { canonical: `/towns/${slug}/` },
  };
}

export default async function TownPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const town = getTownBySlug(slug);
  if (!town) notFound();

  const p = buildPage(town);
  const builtAt = formatUkTime(new Date().toISOString());
  const faqs = buildFaqs(town, p, builtAt);
  const nearbyTowns = getNearbyTowns(town);
  const finder = OFFICIAL_FINDER[town.country] ?? OFFICIAL_FINDER.England;
  const mapHospitals: MapHospital[] = p.units.map((h) => ({
    slug: h.slug,
    name: h.name,
    city: h.city,
    type: h.type,
    lat: h.lat!,
    lng: h.lng!,
    wait_minutes: h.wait_minutes,
    wait_band: h.wait_band,
    typical_wait_minutes: h.typical_wait_minutes,
  }));
  const extremes = p.profile ? profileExtremes(p.profile) : null;
  const mixedSources =
    new Set(p.performance.map((h) => `${h.typical_source}|${h.typical_period}`)).size > 1;
  const regionSlug = town.region
    ? town.region.toLowerCase().replace(/\s+&\s+/g, "-and-").replace(/\s+/g, "-")
    : null;

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: "https://aewaittimes.uk/" },
        { "@type": "ListItem", position: 2, name: "Towns", item: "https://aewaittimes.uk/towns/" },
        { "@type": "ListItem", position: 3, name: town.name, item: `https://aewaittimes.uk/towns/${slug}/` },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faqs.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <nav className="text-sm text-gray-500 mb-4">
        <Link href="/" className="hover:text-gray-700">Home</Link> &rsaquo;{" "}
        <Link href="/towns" className="hover:text-gray-700">Towns</Link> &rsaquo; {town.name}
      </nav>

      <h1 className="text-3xl font-bold text-gray-900 mb-2">
        A&E waiting times in {town.name}
      </h1>
      <p className="text-lg text-gray-700 mb-2">Live A&E and urgent care waits in and near {town.name}</p>
      <p className="text-gray-600 mb-1">
        {p.units.length > 1 ? (
          <>
            We track {countsPhrase(p.units)} within {TOWN_RADIUS_MILES} miles of {town.name}
            {town.region && town.region !== town.name ? `, ${town.region}` : ""}, listed closest first.
          </>
        ) : (
          <>
            We track one department near {town.name}
            {town.region && town.region !== town.name ? `, ${town.region}` : ""}.
          </>
        )}
      </p>
      <p className="text-xs text-gray-500 mb-6">
        Page updated {builtAt} · live waits refresh every 30 minutes · distances are straight-line from the
        town centre
      </p>

      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 mb-6">
        <strong>Life-threatening emergency? Call 999.</strong> For anything else urgent,{" "}
        <Link href="/guides/nhs-111-guide" className="underline">NHS 111</Link> can tell you where to go and
        may book you a time slot.
      </div>

      {/* At-a-glance */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
        {p.nearestAe && (
          <Link
            href={`/hospitals/${p.nearestAe.slug}`}
            className="rounded-xl border border-gray-200 bg-white p-4 hover:shadow-md transition-shadow"
          >
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Nearest A&E</p>
            <p className="font-semibold text-gray-900 mt-1">{p.nearestAe.name}</p>
            <p className="text-sm text-gray-500">{fmtMiles(p.nearestAe.miles)}</p>
          </Link>
        )}
        {p.quickest ? (
          <Link
            href={`/hospitals/${p.quickest.slug}`}
            className="rounded-xl border border-green-200 bg-green-50 p-4 hover:shadow-md transition-shadow"
          >
            <p className="text-xs font-semibold text-green-700 uppercase tracking-wide">Quickest live wait within {TOWN_RADIUS_MILES} miles</p>
            <p className="font-semibold text-gray-900 mt-1">{p.quickest.name}</p>
            <p className="text-sm text-gray-600">
              {waitText(p.quickest.wait_minutes!, p.quickest.wait_band)} · {fmtMiles(p.quickest.miles)} ·{" "}
              {TYPE_LABEL[p.quickest.type]}
            </p>
          </Link>
        ) : (
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Live waits</p>
            <p className="text-sm text-gray-600 mt-1">
              No department near {town.name} is publishing a live wait right now.
            </p>
          </div>
        )}
        {p.urgentCare[0] ? (
          <Link
            href={`/hospitals/${p.urgentCare[0].slug}`}
            className="rounded-xl border border-gray-200 bg-white p-4 hover:shadow-md transition-shadow"
          >
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Nearest for minor injuries</p>
            <p className="font-semibold text-gray-900 mt-1">{p.urgentCare[0].name}</p>
            <p className="text-sm text-gray-500">
              {TYPE_LABEL[p.urgentCare[0].type]} · {fmtMiles(p.urgentCare[0].miles)}
            </p>
          </Link>
        ) : (
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Minor injuries</p>
            <p className="text-sm text-gray-600 mt-1">
              We don&apos;t track a UTC or minor injuries unit within {TOWN_RADIUS_MILES} miles.
            </p>
          </div>
        )}
      </div>

      {!p.aeInList && p.nearestAe && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 mb-6">
          There&apos;s no A&E department within {TOWN_RADIUS_MILES} miles of {town.name} that we track. The
          departments below treat minor injuries and illnesses; for anything serious, the nearest A&E is{" "}
          <Link href={`/hospitals/${p.nearestAe.slug}`} className="underline font-medium">
            {p.nearestAe.name}
          </Link>{" "}
          ({fmtMiles(p.nearestAe.miles)}).
        </div>
      )}

      {/* Map */}
      <div className="mb-8">
        <HospitalsMap
          hospitals={mapHospitals}
          focus={{ lat: town.lat, lng: town.lng, label: town.name }}
          compact
        />
      </div>

      <AdSlot unit="Aewaittimes_Uk_Leaderboard" className="mb-8" />

      {/* Full list */}
      <h2 className="text-xl font-semibold text-gray-900 mb-3">
        Departments near {town.name}
      </h2>
      <div className="space-y-3 mb-10">
        {p.units.map((h, i) => {
          const severity = waitSeverity(h.wait_minutes);
          return (
            <Fragment key={h.id}>
            {/* Ad break mid-list on long lists */}
            {i === 6 && p.units.length > 8 && <AdRepeater />}
            <Link
              href={`/hospitals/${h.slug}`}
              className="flex items-start justify-between gap-4 rounded-xl border border-gray-200 bg-white p-4 hover:shadow-md transition-shadow"
            >
              <div className="min-w-0">
                <p className="font-semibold text-gray-900">{h.name}</p>
                <p className="text-sm text-gray-500 mt-0.5">
                  {TYPE_LABEL[h.type] ?? h.type}
                  {isChildrensUnit(h) ? " · children only" : ""} · {h.city} · {fmtMiles(h.miles)}
                </p>
                {(h.address || h.postcode) && (
                  <p className="text-xs text-gray-500 mt-1">
                    {[h.address, h.postcode].filter(Boolean).join(", ")}
                  </p>
                )}
                {h.opening_hours && (
                  <p className="text-xs text-gray-500 mt-1">{h.opening_hours}</p>
                )}
              </div>
              <div className="text-right shrink-0">
                {h.wait_minutes !== null ? (
                  <>
                    <div className="flex items-center justify-end gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${severityDotColor(severity)}`} />
                      <span className="font-bold text-gray-900">
                        {waitText(h.wait_minutes, h.wait_band)}
                      </span>
                    </div>
                    <p className="text-xs text-green-700">Live</p>
                  </>
                ) : h.typical_wait_minutes !== null ? (
                  <>
                    <p className="font-semibold text-gray-600">~ {formatWaitTime(h.typical_wait_minutes)}</p>
                    <p className="text-xs text-gray-500">Typical ({h.typical_period})</p>
                  </>
                ) : (
                  <p className="text-xs text-gray-500">No live wait</p>
                )}
              </div>
            </Link>
            </Fragment>
          );
        })}
      </div>

      <AdRepeater className="mb-10" />

      {/* Where to go */}
      <h2 className="text-xl font-semibold text-gray-900 mb-3">Where to go near {town.name}</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-10 text-sm">
        <div className="rounded-xl border border-red-200 bg-white p-4">
          <p className="font-semibold text-red-700">Call 999</p>
          <p className="text-gray-600 mt-1">
            For life-threatening emergencies, such as chest pain, difficulty breathing, severe bleeding,
            loss of consciousness or signs of a stroke. Don&apos;t drive yourself.
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="font-semibold text-gray-900">A&E</p>
          <p className="text-gray-600 mt-1">
            For serious injuries and illnesses that can&apos;t wait.
            {p.nearestAe && (
              <>
                {" "}The nearest we track is{" "}
                <Link href={`/hospitals/${p.nearestAe.slug}`} className="text-[#005EB8] hover:underline">
                  {p.nearestAe.name}
                </Link>{" "}
                ({fmtMiles(p.nearestAe.miles)}).
              </>
            )}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="font-semibold text-gray-900">Urgent treatment centre or minor injuries unit</p>
          <p className="text-gray-600 mt-1">
            For minor injuries and illnesses, such as sprains, cuts, bites and minor burns. Usually quicker
            than A&E.
            {p.urgentCare[0] ? (
              <>
                {" "}Nearest:{" "}
                <Link href={`/hospitals/${p.urgentCare[0].slug}`} className="text-[#005EB8] hover:underline">
                  {p.urgentCare[0].name}
                </Link>{" "}
                ({fmtMiles(p.urgentCare[0].miles)}
                {p.urgentCare[0].opening_hours
                  ? `; ${p.urgentCare[0].opening_hours.replace(/^Open:\s*/i, "").replace(/\.$/, "")}`
                  : ""}
                ).
              </>
            ) : (
              <> We don&apos;t track one within {TOWN_RADIUS_MILES} miles.</>
            )}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="font-semibold text-gray-900">NHS 111 or a pharmacy</p>
          <p className="text-gray-600 mt-1">
            If you&apos;re not sure where to go, call 111 or use 111 online.
            {town.country === "England"
              ? " Under Pharmacy First, pharmacists in England can also treat some common conditions, such as sore throat, earache and infected insect bites, without a GP appointment."
              : " A pharmacist can advise on many minor illnesses without an appointment."}
          </p>
        </div>
      </div>

      <AdSlot unit="Aewaittimes_Uk_In_Content" className="mb-10" />

      {/* When waits are shortest */}
      {p.profile && extremes && (
        <section className="mb-10">
          <h2 className="text-xl font-semibold text-gray-900 mb-1">
            When waits are shortest near {town.name}
          </h2>
          <p className="text-sm text-gray-600 mb-4">
            Average live wait by time of day over the past {p.profile.days} days at{" "}
            {namesList(p.profile.departments.map((d) => d.name))}. Waits were shortest around{" "}
            <strong>{hourLabel(extremes.low.hour)}</strong> ({formatWaitTime(extremes.low.avg)}) and longest
            around <strong>{hourLabel(extremes.high.hour)}</strong> ({formatWaitTime(extremes.high.avg)}).
          </p>
          <div className="rounded-2xl border border-gray-200 bg-white p-4">
            <div className="flex items-end gap-[3px] h-40" role="img" aria-label={`Average wait by hour near ${town.name}`}>
              {p.profile.hours.map((h) => {
                const max = extremes.high.avg || 1;
                const color =
                  h.hour === extremes.low.hour
                    ? "bg-green-500"
                    : h.hour === extremes.high.hour
                      ? "bg-red-500"
                      : "bg-[#005EB8]/60";
                return (
                  <div
                    key={h.hour}
                    className={`flex-1 rounded-t ${color}`}
                    style={{ height: `${Math.max(4, (h.avg / max) * 100)}%` }}
                    title={`${hourLabel(h.hour)}: ${formatWaitTime(h.avg)} average (${h.readings} readings)`}
                  />
                );
              })}
            </div>
            <div className="flex justify-between text-[10px] text-gray-500 mt-1">
              {[0, 6, 12, 18, 23].map((h) => (
                <span key={h}>{hourLabel(h)}</span>
              ))}
            </div>
          </div>
          <p className="text-xs text-gray-500 mt-2">
            From {p.profile.readings.toLocaleString("en-GB")} live readings. Only departments that report
            around the clock are included. A pattern, not a promise: never delay going to A&E if you need it.
          </p>
        </section>
      )}

      {/* Official performance */}
      {p.performance.length > 0 && (
        <section className="mb-10">
          <h2 className="text-xl font-semibold text-gray-900 mb-1">How nearby A&Es performed</h2>
          <p className="text-sm text-gray-600 mb-4">
            Share of patients who spent less than 4 hours in A&E, from official{" "}
            {mixedSources
              ? "figures (source and month shown for each)"
              : `${p.performance[0].typical_source} figures for ${p.performance[0].typical_period}`}
            .
            {town.country === "England" &&
              " NHS England's target for 2026/27 is 82%."}
          </p>
          <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-3">
            {p.performance.map((h) => (
              <div key={h.slug}>
                <div className="flex justify-between text-sm">
                  <Link href={`/hospitals/${h.slug}`} className="text-gray-900 hover:text-[#005EB8]">
                    {h.name}
                  </Link>
                  <span className="font-semibold text-gray-900">
                    {h.typical_pct_within_4h}%
                    {mixedSources && (
                      <span className="ml-1 text-xs font-normal text-gray-500">
                        ({h.typical_source}, {h.typical_period})
                      </span>
                    )}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-gray-100 mt-1 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#005EB8]"
                    style={{ width: `${Math.min(100, h.typical_pct_within_4h!)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          {p.performance.some((h) => h.typical_source === "NHS England") && (
            <p className="text-xs text-gray-500 mt-2">
              NHS England publishes these figures per trust, so a trust with more than one A&E shows the same
              figure for each.
            </p>
          )}
        </section>
      )}

      <AdRepeater className="mb-10" />

      {/* Questions */}
      <h2 className="text-xl font-semibold text-gray-900 mb-3">
        Common questions about urgent care near {town.name}
      </h2>
      <div className="rounded-2xl border border-gray-200 bg-white p-6 space-y-4 mb-10">
        {faqs.map((f) => (
          <div key={f.q} className="border-b border-gray-100 last:border-0 pb-4 last:pb-0">
            <h3 className="text-sm font-semibold text-gray-900 mb-1.5">{f.q}</h3>
            <p className="text-sm text-gray-600 leading-relaxed">{f.a}</p>
          </div>
        ))}
        <p className="text-sm text-gray-600">
          Not sure which to choose? Read{" "}
          <Link href="/guides/ae-or-utc" className="text-[#005EB8] hover:underline">
            A&E or urgent treatment centre?
          </Link>
        </p>
      </div>

      <p className="text-sm text-gray-500 mb-8">
        This list covers the departments we track, so there may be others near {town.name}. For a complete
        list, use the{" "}
        <a href={finder.url} className="text-[#005EB8] hover:underline" rel="noopener">
          {finder.label}
        </a>{" "}
        service finder.
      </p>

      <AdRepeater className="mb-10" />

      {/* Internal links */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        {nearbyTowns.length > 0 && (
          <div>
            <h2 className="text-sm font-semibold text-gray-900 mb-2">Nearby towns</h2>
            <ul className="flex flex-wrap gap-2">
              {nearbyTowns.map((t) => (
                <li key={t.slug}>
                  <Link
                    href={`/towns/${t.slug}`}
                    className="inline-block rounded-full border border-gray-200 bg-white px-3 py-1 text-sm text-gray-700 hover:border-[#005EB8] hover:text-[#005EB8]"
                  >
                    {t.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {regionSlug && (
          <div>
            <h2 className="text-sm font-semibold text-gray-900 mb-2">Wider area</h2>
            <Link href={`/regions/${regionSlug}`} className="text-sm text-[#005EB8] hover:underline">
              All departments in {town.region} &rarr;
            </Link>
          </div>
        )}
      </div>

      <PageTrust />
    </div>
  );
}
