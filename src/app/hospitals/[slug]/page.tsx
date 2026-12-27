import Link from "next/link";
import { AdSlot, AdRepeater } from "@/components/AdSlot";
import Image from "next/image";
import { notFound } from "next/navigation";
import {
  getHospitalBySlug,
  getHospitalReadings,
  isFeedFrozen,
  getHospitalWaitPatterns,
  getAllHospitalsWithWaits,
  getNationalStats,
} from "@/lib/data/hospitals";
import {
  formatWaitTime,
  waitSeverity,
  severityDotColor,
  haversineDistance,
  formatUkTime,
  operatorName,
} from "@/lib/utils";
import { getHospitalImage, optimizedImageUrl } from "@/lib/hospital-images";
import { HospitalHistory } from "@/components/HospitalHistory";
import { hasLiveFeed, waitMetricFor } from "@/lib/wait-metric";
import { WaitTrendChart } from "@/components/WaitTrendChart";
import { WaitPatterns } from "@/components/WaitPatterns";
import { PageTrust } from "@/components/PageTrust";
import { townSlug } from "@/lib/data/towns";
import { HOSPITAL_DESCRIPTIONS } from "@/lib/hospital-descriptions";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CARD, CARD_H2, CARD_SM, CARD_SM_H2 } from "@/lib/ui";

export function generateStaticParams() {
  const hospitals = getAllHospitalsWithWaits();
  return hospitals.map((h) => ({ slug: h.slug }));
}


export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const hospital = getHospitalBySlug(slug);
  if (!hospital) return { title: "Hospital Not Found" };
  const dept =
    hospital.type === "UTC" ? "UTC" : hospital.type === "MIU" ? "MIU" : "A&E";
  const imageUrl = optimizedImageUrl(getHospitalImage(slug) || hospital.image_url);
  return {
    title: `${hospital.name} ${dept} Waiting Times — Live Wait Now`,
    description: `Live ${dept} waiting time at ${hospital.name}${hospital.city ? ` in ${hospital.city}` : ""}${hospital.aliases ? ` (also known as ${hospital.aliases.split(",")[0].trim()})` : ""}, from ${hospital.trust_name}. Busiest times, nearby alternatives${hospital.address ? ", address" : ""}${hospital.phone ? " and phone" : ""}.`,
    alternates: { canonical: `/hospitals/${slug}/` },
    openGraph: imageUrl ? { images: [{ url: imageUrl }] } : undefined,
  };
}

export default async function HospitalDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const hospital = getHospitalBySlug(slug);
  if (!hospital) notFound();

  const readings = getHospitalReadings(hospital.id, 24);
  // A wider window for the trend chart than the 24-hour detail table.
  const trendReadings = getHospitalReadings(hospital.id, 168);
  // Hour-of-day / day-of-week averages from up to 4 weeks of stored readings.
  const patterns = getHospitalWaitPatterns(hospital.id, 28);
  const severity = waitSeverity(hospital.wait_minutes);

  const allHospitals = getAllHospitalsWithWaits();
  const nationalAvg = getNationalStats().avgWait;
  // Nearest departments by distance, capped at 100 km so a hospital in a
  // sparse area never recommends "alternatives" hundreds of kilometres away.
  // Hospitals without live data still appear — a real A&E 40 km away is a
  // better suggestion than one across the country that happens to have a feed.
  const nearby =
    hospital.lat && hospital.lng
      ? allHospitals
          .filter(
            (h) => h.id !== hospital.id && h.lat !== null && h.lng !== null
          )
          .map((h) => ({
            ...h,
            distance: haversineDistance(
              hospital.lat!,
              hospital.lng!,
              h.lat!,
              h.lng!
            ),
          }))
          .filter((h) => h.distance <= 100)
          .sort((a, b) => a.distance - b.distance)
          .slice(0, 5)
      : [];

  const prevReading = readings.length > 1 ? readings[1] : null;
  const change =
    hospital.wait_minutes !== null && prevReading?.wait_minutes !== null && prevReading?.wait_minutes !== undefined
      ? hospital.wait_minutes - prevReading.wait_minutes
      : null;

  const departments: string[] = hospital.departments
    ? JSON.parse(hospital.departments)
    : [];

  const hospitalFaqs = generateHospitalFaqs(hospital);

  // Prefer a curated description; otherwise use the generated factual one.
  const description =
    hospital.about_text?.trim() || HOSPITAL_DESCRIPTIONS[hospital.slug] || null;
  const descriptionParas = description ? description.split("\n\n") : [];

  const deptShort =
    hospital.type === "UTC" ? "UTC" : hospital.type === "MIU" ? "MIU" : "A&E";
  const deptLong =
    hospital.type === "UTC"
      ? "Urgent Treatment Centre"
      : hospital.type === "MIU"
        ? "Minor Injuries Unit"
        : "Accident & Emergency";
  const isOpen247 = !!hospital.opening_hours?.includes("24");
  const imageUrl = optimizedImageUrl(getHospitalImage(slug) || hospital.image_url);
  const isLive = hospital.wait_minutes !== null;
  const hasTypical = !isLive && hospital.typical_wait_minutes !== null;
  const tone = isLive ? TONES[severity] : TONES.unknown;
  // A feed that published within the last week but has nothing current (a
  // stalled feed, or figures rejected by the plausibility check) is not the
  // same as a department with no feed at all.
  // Repeating one exact figure for 12h+ gets a reading marked stuck; those
  // are left out of every query, so say so rather than "no live feed".
  const feedFrozen = !isLive && isFeedFrozen(hospital.id);
  // A feed we scrape that has nothing current right now (stale page stamp,
  // error, figures rejected) is not the same as a department with no feed.
  const hasRecentFeed =
    feedFrozen || hasLiveFeed(hospital.slug) || trendReadings.some((r) => r.wait_minutes !== null);
  // What this trust's figure measures, only where its own page says.
  const metric = isLive ? waitMetricFor(hospital.slug, hospital.trust_name) : null;
  const trendShown =
    trendReadings.filter((r) => r.wait_minutes !== null).length >= 3;
  const operator = operatorName(hospital.trust_name);
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    [hospital.name, hospital.postcode || hospital.city].filter(Boolean).join(", ")
  )}`;
  const compareUrl = `/compare/?h=${[hospital.slug, ...nearby.slice(0, 3).map((h) => h.slug)].join(",")}`;
  const regionSlug = hospital.region
    ?.toLowerCase()
    .replace(/\s+&\s+/g, "-and-")
    .replace(/\s+/g, "-");

  // Quietest / busiest hour from this unit's own readings.
  const usualTimes = (() => {
    if (!patterns) return null;
    let hi = -1, lo = -1;
    patterns.byHour.forEach((v, i) => {
      if (v === null) return;
      if (hi < 0 || v > (patterns.byHour[hi] as number)) hi = i;
      if (lo < 0 || v < (patterns.byHour[lo] as number)) lo = i;
    });
    if (hi < 0 || hi === lo) return null;
    const label = (h: number) =>
      h === 0 ? "midnight" : h === 12 ? "midday" : h < 12 ? `${h}am` : `${h - 12}pm`;
    return {
      quiet: label(lo),
      quietWait: patterns.byHour[lo] as number,
      busy: label(hi),
      busyWait: patterns.byHour[hi] as number,
    };
  })();

  // Compare against live departments of the same kind in the same region, so an
  // A&E is never measured against minor-injury units with near-zero waits.
  const regionCompare = (() => {
    if (!isLive || hospital.wait_band) return null;
    const peers = allHospitals.filter(
      (h) =>
        h.region === hospital.region &&
        h.type === hospital.type &&
        h.wait_minutes !== null &&
        !h.wait_band
    );
    if (peers.length < 3) return null;
    const avg = Math.round(peers.reduce((sum, h) => sum + h.wait_minutes!, 0) / peers.length);
    const diff = hospital.wait_minutes! - avg;
    const kind = hospital.type === "AE" ? "A&E" : hospital.type === "UTC" ? "UTC" : "MIU";
    const where = `${hospital.region} ${kind} average`;
    return diff > 20
      ? `Longer than the ${where} (${formatWaitTime(avg)})`
      : diff < -20
        ? `Shorter than the ${where} (${formatWaitTime(avg)})`
        : `Close to the ${where} (${formatWaitTime(avg)})`;
  })();

  // Short facts shown in one strip under the hero.
  const quickerNearby =
    isLive && !hospital.wait_band
      ? nearby
          .filter(
            (h) =>
              h.wait_minutes !== null &&
              !h.wait_band &&
              h.wait_minutes <= hospital.wait_minutes! - 30 &&
              h.distance <= 50
          )
          .sort((a, b) => a.distance - b.distance)[0]
      : undefined;
  const facts: { label: string; value: string; sub?: string; href?: string }[] = [];
  if (usualTimes) {
    facts.push({
      label: "Usually quietest",
      value: `Around ${usualTimes.quiet}`,
      sub: `Typical wait ${formatWaitTime(usualTimes.quietWait)}`,
    });
    facts.push({
      label: "Usually busiest",
      value: `Around ${usualTimes.busy}`,
      sub: `Typical wait ${formatWaitTime(usualTimes.busyWait)}`,
    });
  }
  if (patterns && patterns.todayMin !== null && patterns.todayMax !== null) {
    facts.push({
      label: "Today so far",
      value:
        patterns.todayMin === patterns.todayMax
          ? formatWaitTime(patterns.todayMin)
          : `${formatWaitTime(patterns.todayMin)} to ${formatWaitTime(patterns.todayMax)}`,
      sub: "Shortest to longest wait",
    });
  }
  if (hospital.typical_pct_within_4h !== null) {
    facts.push({
      label: "Seen within 4 hours",
      value: `${hospital.typical_pct_within_4h}% of patients`,
      sub: `NHS figures, ${hospital.typical_period}`,
    });
  }
  if (hospital.patients_waiting !== null) {
    facts.push({ label: "Patients waiting", value: String(hospital.patients_waiting) });
  }
  if (quickerNearby) {
    facts.unshift({
      label: "Quicker nearby",
      value: quickerNearby.name,
      sub: `${formatWaitTime(quickerNearby.wait_minutes!)} wait · ${Math.max(1, Math.round(quickerNearby.distance / KM_PER_MILE))} mi away`,
      href: `/hospitals/${quickerNearby.slug}`,
    });
  }
  const shownFacts = facts.slice(0, 4);

  const nearbyList =
    nearby.length > 0 ? (
      <>
        <ul className="divide-y divide-gray-100">
          {nearby.map((h) => {
            const s = waitSeverity(h.wait_minutes);
            const miles = h.distance / KM_PER_MILE;
            return (
              <li key={h.id}>
                <Link
                  href={`/hospitals/${h.slug}`}
                  className="group flex items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-gray-900 group-hover:text-[#005EB8]">
                      {h.name}
                    </p>
                    <p className="mt-0.5 text-xs text-gray-500">
                      {h.type === "AE" ? "A&E" : h.type} · {miles < 1 ? "under 1 mi" : `${Math.round(miles)} mi`}
                      {h.city ? ` · ${h.city}` : ""}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    {h.wait_minutes !== null ? (
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-900">
                        <span className={`h-2 w-2 rounded-full ${severityDotColor(s)}`} />
                        {h.wait_band ?? formatWaitTime(h.wait_minutes)}
                      </span>
                    ) : h.typical_wait_minutes !== null ? (
                      <span className="text-xs text-gray-500">
                        typically {formatWaitTime(h.typical_wait_minutes)}
                      </span>
                    ) : (
                      <span className="text-xs text-gray-400">no live wait</span>
                    )}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {hospital.city && (
            <Link href={`/towns/${townSlug(hospital.city)}`} className="font-medium text-[#005EB8] hover:underline">
              All near {hospital.city} &rarr;
            </Link>
          )}
          <Link href="/near-me" className="font-medium text-[#005EB8] hover:underline">
            Use my location
          </Link>
        </div>
      </>
    ) : null;


  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6 md:py-8">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#003087] to-[#005EB8] text-white">
        {imageUrl && (
          <Image
            src={imageUrl}
            alt={`${hospital.name} hospital building`}
            fill
            className="object-cover"
            sizes="(max-width: 1280px) 100vw, 1280px"
            priority
            unoptimized
          />
        )}
        <div
          className={`absolute inset-0 ${
            imageUrl
              ? "bg-gradient-to-t from-[#00163d] via-[#00163d]/70 to-[#00163d]/25"
              : "bg-[radial-gradient(circle_at_85%_15%,rgba(255,255,255,0.14),transparent_45%)]"
          }`}
        />
        <div className="relative flex min-h-[340px] flex-col p-5 sm:p-8 md:min-h-[400px] md:p-10">
          <nav aria-label="Breadcrumb" className="truncate text-sm text-white/75">
            <Link href="/" className="hover:text-white">Home</Link>
            <span className="mx-1.5 text-white/40">/</span>
            <Link href="/hospitals" className="hover:text-white">Hospitals</Link>
            {hospital.region && (
              <>
                <span className="mx-1.5 text-white/40">/</span>
                <Link href={`/regions/${regionSlug}`} className="hover:text-white">{hospital.region}</Link>
              </>
            )}
          </nav>

          <div className="mt-auto flex flex-col gap-6 pt-16 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0 max-w-2xl">
              <div className="flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur-sm ring-1 ring-white/25">
                  <span className={`h-1.5 w-1.5 rounded-full ${isOpen247 ? "bg-green-400" : "bg-white/60"}`} />
                  {isOpen247 ? "Open 24/7" : hospital.opening_hours?.replace(/^Open:?\s*/i, "").replace(/\.$/, "") || "Check opening hours"}
                </span>
                <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur-sm ring-1 ring-white/25">
                  {deptLong}
                </span>
              </div>
              <h1 className="mt-3 text-3xl font-bold leading-tight tracking-tight sm:text-4xl md:text-5xl">
                {hospital.name}
              </h1>
              <p className="mt-2 text-base text-white/85 md:text-lg">
                {deptShort} waiting times
                {hospital.city && (
                  <>
                    {" · "}
                    <Link href={`/towns/${townSlug(hospital.city)}`} className="underline decoration-white/40 underline-offset-4 hover:decoration-white">
                      {hospital.city}
                    </Link>
                  </>
                )}
              </p>
              {hospital.aliases && (
                <p className="mt-1 text-sm text-white/70">Also known as {hospital.aliases}</p>
              )}
            </div>

            {/* Wait */}
            <div className="w-full shrink-0 rounded-2xl bg-white p-5 text-gray-900 shadow-2xl shadow-black/30 sm:w-[360px]">
              <div className="flex items-center justify-between gap-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                  {isLive ? (metric?.label ?? "Current wait") : hasTypical ? "Typical wait" : "Current wait"}
                </p>
                {isLive ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600">
                    <span className="relative flex h-2 w-2">
                      <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${tone.dot}`} />
                      <span className={`relative inline-flex h-2 w-2 rounded-full ${tone.dot}`} />
                    </span>
                    Live
                  </span>
                ) : (
                  <span className="text-xs font-medium text-gray-500">Not live</span>
                )}
              </div>
              {isLive && hospital.wait_band ? (
                <>
                  <p className={`mt-2 text-3xl font-bold tracking-tight ${tone.text}`}>{hospital.wait_band}</p>
                  <p className="mt-1 text-xs text-gray-500">Band published by the trust</p>
                </>
              ) : isLive || hasTypical ? (
                <>
                  <p className={`mt-1 flex items-baseline gap-1.5 ${isLive ? tone.text : "text-gray-800"}`}>
                    <span className="text-6xl font-bold tracking-tight tabular-nums">
                      {isLive ? hospital.wait_minutes : hospital.typical_wait_minutes}
                    </span>
                    <span className="text-lg font-semibold">min</span>
                  </p>
                  {(isLive ? hospital.wait_minutes! : hospital.typical_wait_minutes!) >= 60 && (
                    <p className="mt-1 text-sm text-gray-600">
                      That&apos;s {formatWaitTime((isLive ? hospital.wait_minutes : hospital.typical_wait_minutes)!)}
                    </p>
                  )}
                  {isLive && (change !== null || regionCompare) && (
                    <ul className="mt-3 space-y-1 border-t border-gray-100 pt-3 text-sm text-gray-700">
                      {change !== null && (
                        <li className="flex items-center gap-2">
                          <span
                            aria-hidden
                            className={`text-xs ${change > 0 ? "text-red-600" : change < 0 ? "text-green-600" : "text-gray-400"}`}
                          >
                            {change > 0 ? "▲" : change < 0 ? "▼" : "●"}
                          </span>
                          {change === 0
                            ? "Same as the previous reading"
                            : `${change > 0 ? "Up" : "Down"} ${Math.abs(change)} min since the previous reading`}
                        </li>
                      )}
                      {regionCompare && (
                        <li className="flex items-center gap-2">
                          <span aria-hidden className="text-xs text-gray-400">●</span>
                          {regionCompare}
                        </li>
                      )}
                    </ul>
                  )}
                  {!isLive && (
                    <p className="mt-1 text-xs text-gray-500">
                      From {hospital.typical_source} statistics, {hospital.typical_period}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p className="mt-2 text-2xl font-semibold text-gray-700">Unavailable</p>
                  {nationalAvg > 0 && (
                    <p className="mt-1 text-sm text-gray-500">UK average: {formatWaitTime(nationalAvg)}</p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Actions + source */}
      <div className="flex flex-col gap-4 border-b border-gray-200 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#004f99]"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="m3 11 18-8-8 18-2-8-8-2Z" />
            </svg>
            Directions
          </a>
          {hospital.phone && (
            <a
              href={`tel:${hospital.phone}`}
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-semibold text-gray-800 ring-1 ring-gray-300 transition hover:ring-gray-400"
            >
              Call {hospital.phone}
            </a>
          )}
          {nearby.length > 0 && (
            <Link
              href={compareUrl}
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-semibold text-gray-800 ring-1 ring-gray-300 transition hover:ring-gray-400"
            >
              Compare nearby
            </Link>
          )}
        </div>
        <p className="text-xs text-gray-500">
          {hospital.source_timestamp && `Checked ${formatUkTime(hospital.source_timestamp)} · `}Source:{" "}
          {hospital.trust_source_url ? (
            <a href={hospital.trust_source_url} target="_blank" rel="noopener noreferrer" className="font-medium text-[#005EB8] hover:underline">
              {hospital.trust_name}
            </a>
          ) : (
            hospital.trust_name
          )}
        </p>
      </div>

      <p className="mt-4 max-w-3xl text-sm leading-relaxed text-gray-600">
        {isLive
          ? `The wait shown is the latest figure ${hospital.trust_name} publishes for this department. ${metric ? `${metric.explain} ` : ""}`
          : hasTypical
            ? feedFrozen
              ? "The live feed for this department has repeated exactly the same figure for over 12 hours, so it looks stuck. We show its typical wait from the latest official NHS statistics instead. "
              : hasRecentFeed
              ? "The live feed for this department hasn't given an up-to-date figure in the last couple of hours, so we show its typical wait from the latest official NHS statistics instead. "
              : "This department has no live feed, so we show its typical wait from the latest official NHS statistics. "
            : feedFrozen
              ? "The live feed for this department has repeated exactly the same figure for over 12 hours, so it looks stuck, and there are no official statistics to estimate a typical wait. "
              : hasRecentFeed
                ? "The live feed for this department hasn't given an up-to-date figure in the last couple of hours, and there are no official statistics to estimate a typical wait. "
                : "There is no live or recent wait figure for this department. "}
        Patients are seen in order of urgency, not arrival time, so your own wait may be shorter or longer.{" "}
        <Link href="/methodology" className="font-medium text-[#005EB8] hover:underline">
          How we get these figures
        </Link>
      </p>

      {/* Fact strip */}
      {shownFacts.length >= 2 && (
        <dl
          className={`mt-6 grid grid-cols-2 overflow-hidden rounded-2xl bg-gray-200 gap-px ring-1 ring-gray-200 ${
            shownFacts.length >= 4 ? "lg:grid-cols-4" : shownFacts.length === 3 ? "lg:grid-cols-3" : ""
          }`}
        >
          {shownFacts.map((f, i) => (
            <div
              key={f.label}
              className={`bg-white p-4 sm:p-5 ${
                shownFacts.length % 2 === 1 && i === shownFacts.length - 1 ? "col-span-2 lg:col-span-1" : ""
              }`}
            >
              <dt className="text-xs font-medium text-gray-500">{f.label}</dt>
              <dd className="mt-1">
                {f.href ? (
                  <Link href={f.href} className="block truncate text-base font-semibold text-[#005EB8] hover:underline">
                    {f.value}
                  </Link>
                ) : (
                  <span className="block truncate text-base font-semibold text-gray-900">{f.value}</span>
                )}
                {f.sub && <span className="mt-0.5 block text-xs text-gray-500">{f.sub}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}

      <AdSlot unit="Aewaittimes_Uk_Leaderboard" className="mt-8" />

      {/* Below xl the sidebar drops to the bottom, so nearby goes up here */}
      {nearbyList && (
        <section className={`mt-8 xl:hidden ${CARD}`}>
          <h2 className={CARD_H2}>Nearby departments</h2>
          <div className="-mt-3">{nearbyList}</div>
        </section>
      )}

      <div className="mt-8 grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          {trendShown && (
            <section className={CARD}>
              <WaitTrendChart readings={trendReadings} hospitalName={hospital.name} />
            </section>
          )}

          {trendShown && patterns && <AdRepeater />}

          {patterns && (
            <section className={CARD}>
              <WaitPatterns patterns={patterns} hospitalName={hospital.name} />
            </section>
          )}

          {(trendShown || patterns) && <AdRepeater />}

          {descriptionParas.length > 0 && (
            <section className={CARD}>
              <h2 className={CARD_H2}>About {hospital.name}</h2>
              <div className="space-y-4 text-[15px] leading-7 text-gray-700">
                {descriptionParas.map((para, i) => (
                  <p key={i}>{para}</p>
                ))}
              </div>
              {hospital.type === "AE" && (
                <Link
                  href="/guides/ae-or-utc"
                  className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[#005EB8] hover:underline"
                >
                  Not sure you need A&E? Compare it with an urgent treatment centre &rarr;
                </Link>
              )}
            </section>
          )}

          <AdSlot unit="Aewaittimes_Uk_In_Content" />

          <section className={CARD}>
            <h2 className={CARD_H2}>Hospital details</h2>
            <dl className="grid grid-cols-1 gap-x-8 gap-y-5 text-sm sm:grid-cols-2">
              {(hospital.address || hospital.postcode) && (
                <DetailRow label="Address" icon="pin">
                  {hospital.address || hospital.city}
                  {hospital.postcode && !hospital.address?.includes(hospital.postcode) ? `, ${hospital.postcode}` : ""}
                  <a href={directionsUrl} target="_blank" rel="noopener noreferrer" className="mt-0.5 block font-medium text-[#005EB8] hover:underline">
                    Get directions
                  </a>
                </DetailRow>
              )}
              {hospital.phone && (
                <DetailRow label="Phone" icon="phone">
                  <a href={`tel:${hospital.phone}`} className="font-medium text-[#005EB8] hover:underline">
                    {hospital.phone}
                  </a>
                </DetailRow>
              )}
              <DetailRow label="Opening hours" icon="clock">
                {isOpen247
                  ? "Open 24 hours, every day"
                  : hospital.opening_hours?.replace(/^Open:?\s*/i, "").replace(/\.$/, "") || "Check with the hospital"}
              </DetailRow>
              <DetailRow label={operator ? "NHS trust" : "Data source"} icon="building">
                {operator ?? hospital.trust_name}
              </DetailRow>
              <DetailRow label="Type" icon="cross">
                {hospital.type === "AE" ? "Accident & Emergency (Type 1)" : deptLong}
              </DetailRow>
              {hospital.city && (
                <DetailRow label="Town" icon="map">
                  <Link href={`/towns/${townSlug(hospital.city)}`} className="font-medium text-[#005EB8] hover:underline">
                    {hospital.city}
                  </Link>
                </DetailRow>
              )}
            </dl>
            {departments.length > 0 && (
              <>
                <h3 className="mt-6 border-t border-gray-100 pt-5 text-sm font-semibold text-gray-900">Departments &amp; services</h3>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {departments.map((dept) => (
                    <li key={dept} className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-700">
                      {dept}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <AdRepeater />

          {readings.length > 0 && (
            <>
              <section className={CARD}>
                <HospitalHistory readings={readings} hospitalName={hospital.name} />
              </section>
              <AdRepeater />
            </>
          )}

          {hospitalFaqs.length > 0 && (
            <section className={CARD}>
              <h2 className={CARD_H2}>Common questions about {hospital.name}</h2>
              <div className="-my-4 divide-y divide-gray-100">
                {hospitalFaqs.map((faq, i) => (
                  <details key={i} className="group py-4" open={i === 0}>
                    <summary className="flex cursor-pointer list-none items-start justify-between gap-4 text-[15px] font-semibold text-gray-900 [&::-webkit-details-marker]:hidden">
                      {faq.q}
                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500 transition-transform group-open:rotate-45">
                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                          <path d="M12 5v14M5 12h14" />
                        </svg>
                      </span>
                    </summary>
                    <p className="mt-2 pr-10 text-sm leading-relaxed text-gray-600">{faq.a}</p>
                  </details>
                ))}
              </div>
            </section>
          )}

          {hospitalFaqs.length > 0 && <AdRepeater />}
        </div>

        {/* Sidebar */}
        <aside className="space-y-6">
          <AdSlot unit="Aewaittimes_Uk_Sidebar_Top" />

          {nearbyList && (
            <div className={`hidden xl:block ${CARD_SM}`}>
              <h2 className={CARD_SM_H2}>Nearby departments</h2>
              <div className="-mt-1">{nearbyList}</div>
            </div>
          )}

          <div className={CARD_SM}>
            <h2 className={CARD_SM_H2}>Related guides</h2>
            <ul className="-my-1 divide-y divide-gray-100">
              {[
                { href: "/guides/ae-or-utc", label: "A&E or urgent treatment centre?" },
                { href: "/guides/reduce-ae-wait", label: "Practical ways to shorten your wait" },
                { href: "/guides/busiest-times-ae", label: "Best and worst times to arrive" },
              ].map((g) => (
                <li key={g.href}>
                  <Link href={g.href} className="flex items-center justify-between py-3 text-sm font-medium text-gray-800 hover:text-[#005EB8]">
                    {g.label}
                    <span aria-hidden className="text-gray-400">&rarr;</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className={CARD_SM}>
            <h2 className={CARD_SM_H2}>Colour key</h2>
            <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-2 text-sm text-gray-600 xl:flex-col">
              <li className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-green-500" />Under 2 hours</li>
              <li className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" />2 to 4 hours</li>
              <li className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-red-500" />Over 4 hours</li>
            </ul>
            <p className="mt-4 border-t border-gray-100 pt-3 text-xs leading-relaxed text-gray-500">
              Figures come from NHS trust dashboards and official statistics. In an emergency, call 999.
            </p>
          </div>

          <AdSlot unit="Aewaittimes_Uk_Sidebar_Bottom" className="xl:sticky xl:top-36" />
        </aside>
      </div>
      <PageTrust />
    </div>
  );
}

const KM_PER_MILE = 1.609344;

const TONES = {
  short: { card: "bg-green-50 ring-green-200", text: "text-green-800", dot: "bg-green-500" },
  moderate: { card: "bg-amber-50 ring-amber-200", text: "text-amber-800", dot: "bg-amber-500" },
  long: { card: "bg-red-50 ring-red-200", text: "text-red-800", dot: "bg-red-500" },
  unknown: { card: "bg-gray-50 ring-gray-200", text: "text-gray-800", dot: "bg-gray-400" },
} as const;

const ICONS: Record<string, string> = {
  pin: "M12 21s-7-6.1-7-11.5A7 7 0 0 1 19 9.5C19 14.9 12 21 12 21Zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  phone:
    "M3 5a2 2 0 0 1 2-2h2.3a1 1 0 0 1 .95.68l1.2 3.6a1 1 0 0 1-.5 1.2L7.4 9.6a11 11 0 0 0 7 7l1.1-1.6a1 1 0 0 1 1.2-.5l3.6 1.2a1 1 0 0 1 .7.95V19a2 2 0 0 1-2 2h-1C9.7 21 3 14.3 3 6V5Z",
  clock: "M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  building: "M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16m0-10h2a2 2 0 0 1 2 2v8M3 21h18M8 7h4M8 11h4M8 15h4",
  cross: "M9 3h6v6h6v6h-6v6H9v-6H3V9h6V3Z",
  map: "m9 4-6 2v14l6-2 6 2 6-2V4l-6 2-6-2Zm0 0v14m6-12v14",
};

function DetailRow({
  label,
  icon,
  children,
}: {
  label: string;
  icon: keyof typeof ICONS;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#005EB8]/10 text-[#005EB8]">
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path d={ICONS[icon]} />
        </svg>
      </span>
      <div className="min-w-0">
        <dt className="text-xs text-gray-500">{label}</dt>
        <dd className="mt-0.5 text-gray-900">{children}</dd>
      </div>
    </div>
  );
}

function generateHospitalFaqs(hospital: {
  name: string;
  slug?: string;
  trust_name?: string | null;
  city: string | null;
  wait_minutes: number | null;
  wait_band?: string | null;
  opening_hours: string | null;
  type: string;
  postcode: string | null;
}) {
  const faqs: { q: string; a: string }[] = [];
  const metric =
    hospital.wait_minutes !== null && hospital.slug
      ? waitMetricFor(hospital.slug, hospital.trust_name)
      : null;
  const deptLabel =
    hospital.type === "UTC" ? "UTC" : hospital.type === "MIU" ? "MIU" : "A&E";

  // Vary question wording per hospital so the 158 pages don't all ask the exact
  // same questions (the answers are already data-specific). Seeded by slug/name
  // so it's deterministic across builds.
  const seedStr = hospital.slug || hospital.name;
  let seed = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    seed ^= seedStr.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  const variant = (options: string[], slot: number) =>
    options[((seed ^ (slot * 2654435761)) >>> 0) % options.length];

  faqs.push({
    q: variant(
      [
        `How long is the queue at ${hospital.name} right now?`,
        `What is the current wait at ${hospital.name}?`,
        `How busy is ${hospital.name}'s ${deptLabel} at the moment?`,
      ],
      1
    ),
    a: hospital.wait_minutes !== null
      ? `The most recent figure ${hospital.wait_band ? `is "${hospital.wait_band}"` : `shows roughly ${formatWaitTime(hospital.wait_minutes)} (${hospital.wait_minutes} minutes)`} at ${hospital.name}'s ${deptLabel}. This is pulled from the trust's public dashboard and refreshes regularly.${metric ? ` ${metric.explain}` : ""} The actual time you wait will depend on how urgently you need treatment and how busy the department is when you arrive.`
      : `We do not have a current reading for ${hospital.name}. Try refreshing later, or ring the hospital switchboard for the latest situation.`,
  });

  faqs.push({
    q: variant(
      [
        `What are ${hospital.name}'s opening hours?`,
        `When is ${hospital.name} open?`,
        `Is ${hospital.name}'s ${deptLabel} open 24 hours?`,
      ],
      2
    ),
    a: hospital.opening_hours?.includes("24")
      ? `The ${deptLabel} at ${hospital.name} runs around the clock — 24 hours, seven days a week, bank holidays included. No appointment is needed; patients are assessed on arrival and seen in order of clinical urgency, not arrival time.`
      : `${hospital.name} is open: ${hospital.opening_hours || "contact the hospital for confirmed hours"}. If you need care outside those hours, dial 111 for advice on the nearest open department.`,
  });

  if (hospital.type === "AE") {
    faqs.push({
      q: `Do I actually need A&E, or could a UTC near ${hospital.city || "here"} be faster?`,
      a: `A&E at ${hospital.name} is the right place for anything that could be life-threatening — chest pain, stroke symptoms, uncontrolled bleeding, serious breathing problems or major injuries. For less severe issues (sprains, small cuts, minor fractures, bites, burns), a nearby Urgent Treatment Centre will almost always see you sooner. If you are unsure, ring 111 — they can point you to the best service and sometimes book you a timed slot.`,
    });
  }

  faqs.push({
    q: variant(
      [
        `How do I get to ${hospital.name}?`,
        `Where is ${hospital.name}?`,
        `What is the address for ${hospital.name}?`,
      ],
      3
    ),
    a: `${hospital.name} is in ${hospital.city || "the local area"}${hospital.postcode ? `, postcode ${hospital.postcode}` : ""}. Use the location search on this site to see the distance from where you are and compare it against other departments nearby.`,
  });

  faqs.push({
    q: variant(
      [
        `When is ${hospital.name} ${deptLabel} typically quietest?`,
        `What is the best time to go to ${hospital.name}?`,
        `When is ${hospital.name} least busy?`,
      ],
      4
    ),
    a: `Nationally, emergency departments see the fewest arrivals between about 6 am and 9 am. Demand tends to peak on Monday mornings, weekday evenings after 6 pm, and on Friday and Saturday nights. Arriving during a quieter window — if your condition allows it — can noticeably cut the time you spend waiting.`,
  });

  return faqs;
}
