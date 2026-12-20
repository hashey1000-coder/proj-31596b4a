import Link from "next/link";
import { AdSlot, AdRepeater } from "@/components/AdSlot";
import Image from "next/image";
import { notFound } from "next/navigation";
import {
  getHospitalBySlug,
  getHospitalReadings,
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
  waitText,
  operatorName,
} from "@/lib/utils";
import { getHospitalImage, optimizedImageUrl } from "@/lib/hospital-images";
import { HospitalHistory } from "@/components/HospitalHistory";
import { WaitTrendChart } from "@/components/WaitTrendChart";
import { WaitPatterns } from "@/components/WaitPatterns";
import { PageTrust } from "@/components/PageTrust";
import { townSlug } from "@/lib/data/towns";
import { HOSPITAL_DESCRIPTIONS } from "@/lib/hospital-descriptions";
import type { Metadata } from "next";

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

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10">
      {/* Breadcrumb */}
      <nav className="text-sm text-gray-500 mb-6">
        <Link href="/" className="hover:text-gray-700">
          Home
        </Link>{" "}
        &rsaquo;{" "}
        <Link href="/hospitals" className="hover:text-gray-700">
          Hospitals
        </Link>{" "}
        {hospital.region && (
          <>
            &rsaquo;{" "}
            <Link
              href={`/regions/${hospital.region.toLowerCase().replace(/\s+&\s+/g, "-and-").replace(/\s+/g, "-")}`}
              className="hover:text-gray-700"
            >
              {hospital.region}
            </Link>{" "}
          </>
        )}
        &rsaquo; {hospital.name}
      </nav>

      {/* Header */}
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden mb-8">
        {(() => {
          const imageUrl = optimizedImageUrl(getHospitalImage(slug) || hospital.image_url);
          return imageUrl ? (
            <div className="relative h-48 md:h-64 w-full">
              <Image
                src={imageUrl}
                alt={`${hospital.name} hospital building`}
                fill
                className="object-cover"
                sizes="(max-width: 768px) 100vw, 1280px"
                priority
                unoptimized
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
            </div>
          ) : (
            <div className="relative h-36 md:h-48 w-full bg-gradient-to-br from-[#005EB8]/10 via-[#005EB8]/5 to-gray-50 flex items-center justify-center">
              <svg viewBox="0 0 120 80" fill="none" className="w-32 h-20 opacity-30">
                <rect x="30" y="20" width="60" height="50" rx="4" stroke="#005EB8" strokeWidth="2" />
                <rect x="45" y="5" width="30" height="55" rx="2" stroke="#005EB8" strokeWidth="2" />
                <rect x="54" y="12" width="12" height="4" rx="1" fill="#005EB8" />
                <rect x="58" y="8" width="4" height="12" rx="1" fill="#005EB8" />
                <rect x="38" y="30" width="10" height="10" rx="1.5" fill="#005EB8" opacity="0.3" />
                <rect x="55" y="30" width="10" height="10" rx="1.5" fill="#005EB8" opacity="0.3" />
                <rect x="72" y="30" width="10" height="10" rx="1.5" fill="#005EB8" opacity="0.3" />
                <rect x="38" y="46" width="10" height="10" rx="1.5" fill="#005EB8" opacity="0.3" />
                <rect x="72" y="46" width="10" height="10" rx="1.5" fill="#005EB8" opacity="0.3" />
                <rect x="55" y="50" width="10" height="20" rx="2" fill="#005EB8" opacity="0.5" />
              </svg>
            </div>
          );
        })()}
        <div className="p-6 md:p-8">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-6">
          <div className="flex-1">
            <h1 className="text-2xl md:text-3xl font-bold text-gray-900">
              {hospital.name}{" "}
              {hospital.type === "UTC"
                ? "UTC"
                : hospital.type === "MIU"
                  ? "MIU"
                  : "A&E"}{" "}
              Waiting Times
            </h1>

            {/* Also known as */}
            {hospital.aliases && (
              <p className="text-sm text-gray-500 mt-1">
                Also known as: {hospital.aliases}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 mt-3">
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                  hospital.opening_hours?.includes("24")
                    ? "bg-green-50 text-green-700"
                    : "bg-gray-100 text-gray-600"
                }`}
              >
                {hospital.opening_hours?.includes("24")
                  ? "Open 24/7"
                  : hospital.opening_hours || "Check hours"}
              </span>
              <span className="text-xs text-gray-500">{hospital.city}</span>
              <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                hospital.type === "UTC"
                  ? "bg-purple-50 text-purple-700"
                  : "bg-blue-50 text-blue-700"
              }`}>
                {hospital.type === "UTC"
                  ? "Urgent Treatment Centre"
                  : hospital.type === "MIU"
                    ? "Minor Injuries Unit"
                    : "A&E"}
              </span>
            </div>

            <p className="text-xs text-gray-500 mt-3">
              Updated{" "}
              {hospital.source_timestamp
                ? formatUkTime(hospital.source_timestamp)
                : "—"}{" "}
              &middot; sourced from {hospital.trust_name}
            </p>
          </div>

          {/* Wait Time Display */}
          <div className="bg-gray-50 rounded-xl p-6 text-center min-w-[200px]">
            <p className="text-xs text-gray-500 uppercase tracking-wider font-medium mb-2">
              {hospital.wait_minutes !== null
                ? `Current wait (${hospital.type === "AE" ? "A&E" : hospital.type})`
                : hospital.typical_wait_minutes !== null
                  ? "Typical wait"
                  : "Current wait"}
            </p>
            {hospital.wait_minutes !== null ? (
              <>
                <div className="flex items-center justify-center gap-2">
                  <span
                    className={`w-3 h-3 rounded-full ${severityDotColor(severity)}`}
                  />
                  {hospital.wait_band ? (
                    <span className="text-3xl font-bold text-gray-900">
                      {hospital.wait_band}
                    </span>
                  ) : (
                    <span className="text-5xl font-bold text-gray-900">
                      {hospital.wait_minutes}
                    </span>
                  )}
                </div>
                <p className="text-sm text-gray-500 mt-1">
                  {hospital.wait_band
                    ? "as published by the trust (a band, not an exact time)"
                    : <>minutes &middot; ~ {formatWaitTime(hospital.wait_minutes)}</>}
                </p>
                {change !== null && !hospital.wait_band && (
                  <p
                    className={`text-sm mt-2 font-medium ${
                      change < 0 ? "text-green-600" : change > 0 ? "text-red-600" : "text-gray-500"
                    }`}
                  >
                    {change > 0 ? "+" : ""}
                    {change} min vs previous reading
                  </p>
                )}
              </>
            ) : hospital.typical_wait_minutes !== null ? (
              <div>
                <p className="text-sm text-gray-500">No live feed — typical wait</p>
                <div className="mt-1">
                  <p className="text-4xl font-bold text-gray-700">
                    {hospital.typical_wait_minutes}
                  </p>
                  <p className="text-sm text-gray-500">
                    minutes &middot; ~ {formatWaitTime(hospital.typical_wait_minutes)}
                  </p>
                  {hospital.typical_pct_within_4h !== null && (
                    <p className="text-xs text-gray-500 mt-2">
                      {hospital.typical_pct_within_4h}% seen within 4 hours
                    </p>
                  )}
                  <p className="text-[11px] text-gray-400 mt-2 leading-snug">
                    Estimate from {hospital.typical_source} official
                    statistics ({hospital.typical_period}) — not live
                  </p>
                </div>
              </div>
            ) : (
              <div>
                <p className="text-lg text-gray-500">Live wait unavailable</p>
                {nationalAvg > 0 && (
                  <div className="mt-2">
                    <p className="text-xs text-gray-500 uppercase tracking-wider">
                      National average (all live departments)
                    </p>
                    <p className="text-3xl font-bold text-gray-500">{nationalAvg}</p>
                    <p className="text-sm text-gray-500">minutes</p>
                  </div>
                )}
              </div>
            )}

            <div className="mt-4 pt-4 border-t border-gray-200 grid grid-cols-2 gap-3">
              {hospital.patients_waiting !== null && (
                <div>
                  <p className="text-xs text-gray-500">Patients Waiting</p>
                  <p className="text-2xl font-bold text-gray-900">
                    {hospital.patients_waiting}
                  </p>
                </div>
              )}
              {hospital.total_patients !== null && (
                <div>
                  <p className="text-xs text-gray-500">Total in Dept</p>
                  <p className="text-2xl font-bold text-gray-900">
                    {hospital.total_patients}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Source Link */}
        {hospital.trust_source_url && (
          <div className="mt-6 pt-4 border-t border-gray-100 flex items-center gap-2">
            <span className="text-xs text-gray-500">Source:</span>
            <a
              href={hospital.trust_source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-[#005EB8] hover:underline"
            >
              {hospital.trust_name} A&E Waiting Times
            </a>
          </div>
        )}
        </div>
      </div>

      <AdSlot unit="Aewaittimes_Uk_Leaderboard" className="mb-8" />

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-8">
        {/* Left Column */}
        <div className="min-w-0 space-y-8">
          {/* About */}
          {descriptionParas.length > 0 && (
            <div className="bg-white rounded-2xl border border-gray-200 p-6">
              <h2 className="text-lg font-semibold text-gray-900 mb-3">
                About {hospital.name}
              </h2>
              <div className="space-y-3 text-sm text-gray-600 leading-relaxed">
                {descriptionParas.map((para, i) => (
                  <p key={i}>{para}</p>
                ))}
              </div>
            </div>
          )}

          {/* Only after About, so it never stacks directly under the leaderboard */}
          {descriptionParas.length > 0 && <AdRepeater />}

          {/* Hospital Details */}
          <div className="bg-white rounded-2xl border border-gray-200 p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">
              Hospital details
            </h2>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              {hospital.address && (
                <div>
                  <dt className="text-gray-500">Address</dt>
                  <dd className="text-gray-900 mt-0.5">{hospital.address}</dd>
                </div>
              )}
              {hospital.city && (
                <div>
                  <dt className="text-gray-500">City</dt>
                  <dd className="text-gray-900 mt-0.5">
                    <Link
                      href={`/towns/${townSlug(hospital.city)}`}
                      className="text-[#005EB8] hover:underline"
                    >
                      {hospital.city}
                    </Link>
                    {hospital.postcode ? `, ${hospital.postcode}` : ""}
                  </dd>
                </div>
              )}
              {hospital.phone && (
                <div>
                  <dt className="text-gray-500">Phone</dt>
                  <dd className="mt-0.5">
                    <a
                      href={`tel:${hospital.phone}`}
                      className="text-[#005EB8] hover:underline"
                    >
                      {hospital.phone}
                    </a>
                  </dd>
                </div>
              )}
              {hospital.opening_hours && (
                <div>
                  <dt className="text-gray-500">Opening Hours</dt>
                  <dd className="text-gray-900 mt-0.5">
                    {hospital.opening_hours}
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-gray-500">
                  {operatorName(hospital.trust_name) ? "NHS Trust" : "Data source"}
                </dt>
                <dd className="text-gray-900 mt-0.5">
                  {operatorName(hospital.trust_name) ?? hospital.trust_name}
                </dd>
              </div>
              <div>
                <dt className="text-gray-500">Type</dt>
                <dd className="text-gray-900 mt-0.5">
                  {hospital.type === "UTC"
                    ? "Urgent Treatment Centre"
                    : hospital.type === "MIU"
                      ? "Minor Injuries Unit"
                      : "Accident & Emergency (Type 1)"}
                </dd>
              </div>
            </dl>
          </div>

          <AdSlot unit="Aewaittimes_Uk_In_Content" />

          {/* Departments */}
          {departments.length > 0 && (
            <div className="bg-white rounded-2xl border border-gray-200 p-6">
              <h2 className="text-lg font-semibold text-gray-900 mb-4">
                Departments & Services
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {departments.map((dept) => (
                  <div key={dept} className="flex items-center gap-2 py-1.5">
                    <svg className="w-4 h-4 text-[#005EB8] flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path d="m4.5 12.75 6 6 9-13.5" />
                    </svg>
                    <span className="text-sm text-gray-700">{dept}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Wait-time trend */}
          <WaitTrendChart readings={trendReadings} hospitalName={hospital.name} />

          <AdRepeater />

          {/* Busiest / quietest times */}
          {patterns && <WaitPatterns patterns={patterns} hospitalName={hospital.name} />}

          {/* 24-Hour History */}
          {readings.length > 0 && (
            <HospitalHistory readings={readings} hospitalName={hospital.name} />
          )}

          {(patterns || readings.length > 0) && <AdRepeater />}

          {/* Regional context */}
          <div className="bg-white rounded-2xl border border-gray-200 p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-3">
              {hospital.name} in context
            </h2>
            <p className="text-sm text-gray-600 leading-relaxed mb-4">
              {hospital.wait_minutes !== null ? (
                <>
                  The latest reading puts {hospital.name} at{" "}
                  {hospital.wait_band ? "" : "roughly "}
                  <strong>{waitText(hospital.wait_minutes, hospital.wait_band).replace(/^Over/, "over").replace(/^Under/, "under")}</strong>.{" "}
                  {(() => {
                    const regionHospitals = allHospitals.filter(
                      (h) => h.region === hospital.region && h.wait_minutes !== null
                    );
                    if (regionHospitals.length < 2) return null;
                    const avgWait = Math.round(
                      regionHospitals.reduce((sum, h) => sum + (h.wait_minutes || 0), 0) /
                        regionHospitals.length
                    );
                    const diff = hospital.wait_minutes! - avgWait;
                    return (
                      <>
                        Across {hospital.region} the typical figure is around{" "}
                        <strong>{formatWaitTime(avgWait)}</strong>.{" "}
                        {diff > 30
                          ? `That puts this department noticeably above the area norm — the nearby-alternatives panel may show a shorter queue.`
                          : diff < -30
                            ? `That is comfortably below the area norm, suggesting a relatively quiet department right now.`
                            : `That places it roughly in line with neighbouring departments.`}
                      </>
                    );
                  })()}
                </>
              ) : (
                `No recent data is available for ${hospital.name}. Refresh later or contact the trust directly for up-to-the-minute information.`
              )}
            </p>
            {hospital.type === "AE" && (
              <Link
                href="/guides/ae-or-utc"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#005EB8] hover:underline"
              >
                Wondering whether you actually need A&E?
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M5 12h14m-7-7 7 7-7 7" />
                </svg>
              </Link>
            )}
          </div>

          <AdRepeater />

          {/* Hospital-specific FAQ */}
          {hospitalFaqs.length > 0 && (
            <div className="bg-white rounded-2xl border border-gray-200 p-6">
              <h2 className="text-lg font-semibold text-gray-900 mb-4">
                Common Questions About {hospital.name}
              </h2>
              <div className="space-y-4">
                {hospitalFaqs.map((faq, i) => (
                  <div key={i} className="border-b border-gray-100 last:border-0 pb-4 last:pb-0">
                    <h3 className="text-sm font-semibold text-gray-900 mb-1.5">
                      {faq.q}
                    </h3>
                    <p className="text-sm text-gray-600 leading-relaxed">
                      {faq.a}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {hospitalFaqs.length > 0 && <AdRepeater />}
        </div>

        {/* Right Column */}
        <div className="space-y-8">
          <AdSlot unit="Aewaittimes_Uk_Sidebar_Top" />

          {/* Nearby Alternatives */}
          {nearby.length > 0 && (
            <div className="bg-white rounded-2xl border border-gray-200 p-6">
              <h2 className="text-lg font-semibold text-gray-900 mb-4">
                Other Departments Nearby
              </h2>
              <div className="space-y-4">
                {nearby.map((h) => {
                  const s = waitSeverity(h.wait_minutes);
                  return (
                    <Link
                      key={h.id}
                      href={`/hospitals/${h.slug}`}
                      className="block p-4 rounded-xl border border-gray-100 hover:shadow-sm hover:border-gray-200 transition-all"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="text-xs text-gray-500 mb-0.5">
                            {h.distance.toFixed(1)} km
                          </p>
                          <p className="text-sm font-medium text-gray-900">
                            {h.name}
                          </p>
                          <p className="text-xs text-gray-500">{h.city}</p>
                          {h.type === "UTC" && (
                            <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-purple-50 text-purple-700">
                              UTC
                            </span>
                          )}
                        </div>
                        {h.wait_minutes !== null ? (
                          <div className="text-right">
                            <div className="flex items-center gap-1">
                              <span
                                className={`w-2 h-2 rounded-full ${severityDotColor(s)}`}
                              />
                              <span className="text-sm font-bold text-gray-900">
                                {h.wait_band ?? h.wait_minutes}
                              </span>
                              {!h.wait_band && <span className="text-xs text-gray-500">min</span>}
                            </div>
                            {!h.wait_band && (
                              <p className="text-xs text-gray-500">
                                ~ {formatWaitTime(h.wait_minutes)}
                              </p>
                            )}
                          </div>
                        ) : (
                          <div className="text-right">
                            <span className="text-xs text-gray-500">
                              No live data
                            </span>
                            {h.avg_wait !== null && (
                              <p className="text-xs text-gray-500 mt-0.5">
                                Avg: {h.avg_wait} min
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
              {hospital.city && (
                <Link
                  href={`/towns/${townSlug(hospital.city)}`}
                  className="mt-4 block text-center text-sm text-[#005EB8] hover:underline"
                >
                  All A&E and urgent care near {hospital.city} &rarr;
                </Link>
              )}
              <Link
                href={`/compare/?h=${[hospital.slug, ...nearby.slice(0, 3).map((h) => h.slug)].join(",")}`}
                className="mt-4 w-full flex items-center justify-center gap-1.5 rounded-xl bg-[#005EB8] text-white px-4 py-2.5 text-sm font-semibold hover:bg-[#00529E] transition-colors"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M9 7h6m-6 5h6m-6 5h6M4.5 7h.008v.008H4.5V7Zm0 5h.008v.008H4.5V12Zm0 5h.008v.008H4.5V17Z" />
                </svg>
                Compare these side by side
              </Link>
              <Link
                href="/near-me"
                className="mt-3 flex items-center gap-1.5 text-sm font-medium text-[#005EB8] hover:underline"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z" />
                  <circle cx="12" cy="9" r="2.5" />
                </svg>
                Find by my location
              </Link>
            </div>
          )}

          {/* Queue colour guide */}
          <div className="bg-white rounded-2xl border border-gray-200 p-6">
            <h2 className="text-sm font-semibold text-gray-900 mb-3">
              Queue Colour Guide
            </h2>
            <div className="space-y-2 text-sm">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-green-500" />
                <span className="text-gray-600">Wait &lt; 120 mins</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-amber-500" />
                <span className="text-gray-600">Wait 120-240 mins</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-red-500" />
                <span className="text-gray-600">Wait &gt; 240 mins</span>
              </div>
            </div>
          </div>

          {/* Related Guides */}
          <div className="bg-white rounded-2xl border border-gray-200 p-6">
            <h2 className="text-sm font-semibold text-gray-900 mb-3">
              Related guides
            </h2>
            <div className="space-y-2.5">
              <Link
                href="/guides/ae-or-utc"
                className="block p-3 rounded-lg border border-gray-100 hover:border-gray-200 hover:shadow-sm text-sm font-medium text-gray-900 transition-all"
              >
                A&E vs UTC — picking the right door
              </Link>
              <Link
                href="/guides/reduce-ae-wait"
                className="block p-3 rounded-lg border border-gray-100 hover:border-gray-200 hover:shadow-sm text-sm font-medium text-gray-900 transition-all"
              >
                Practical ways to shorten your time
              </Link>
              <Link
                href="/guides/busiest-times-ae"
                className="block p-3 rounded-lg border border-gray-100 hover:border-gray-200 hover:shadow-sm text-sm font-medium text-gray-900 transition-all"
              >
                Best &amp; worst hours to arrive
              </Link>
            </div>
          </div>

          {/* Accuracy note */}
          <div className="bg-green-50 rounded-2xl border border-green-200 p-5">
            <div className="flex items-center gap-2 mb-2">
              <svg className="w-5 h-5 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z" />
              </svg>
              <span className="text-sm font-semibold text-green-800">Checked for accuracy</span>
            </div>
            <p className="text-xs text-green-700 leading-relaxed">
              Page content is periodically verified against official sources. All queue data comes from NHS Trust dashboards and government statistical releases.
            </p>
          </div>

          <AdSlot unit="Aewaittimes_Uk_Sidebar_Bottom" className="xl:sticky xl:top-36" />
        </div>
      </div>
      <PageTrust />
    </div>
  );
}

function generateHospitalFaqs(hospital: {
  name: string;
  slug?: string;
  city: string | null;
  wait_minutes: number | null;
  wait_band?: string | null;
  opening_hours: string | null;
  type: string;
  postcode: string | null;
}) {
  const faqs: { q: string; a: string }[] = [];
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
      ? `The most recent figure ${hospital.wait_band ? `is "${hospital.wait_band}"` : `shows roughly ${formatWaitTime(hospital.wait_minutes)} (${hospital.wait_minutes} minutes)`} at ${hospital.name}'s ${deptLabel}. This is pulled from the trust's public dashboard and refreshes regularly, but the actual time you wait will depend on how urgently you need treatment and how busy the department is when you arrive.`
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
