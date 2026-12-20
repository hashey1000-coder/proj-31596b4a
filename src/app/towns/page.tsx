import Link from "next/link";
import { Fragment } from "react";
import { AdSlot, AdRepeater } from "@/components/AdSlot";
import type { Metadata } from "next";
import { PageTrust } from "@/components/PageTrust";
import { getTowns, TOWN_RADIUS_MILES } from "@/lib/data/towns";

export const metadata: Metadata = {
  title: "A&E and Urgent Care by Town — Live Waits Near You",
  description: `Find A&E departments, urgent treatment centres and minor injuries units near your town, with live waiting times and distances, across England, Scotland, Wales and Northern Ireland.`,
  alternates: { canonical: "/towns/" },
};

const COUNTRY_ORDER = ["England", "Scotland", "Wales", "Northern Ireland"];

export default function TownsIndexPage() {
  const towns = getTowns();
  const byCountry = COUNTRY_ORDER.map((country) => ({
    country,
    towns: towns.filter((t) => t.country === country),
  })).filter((g) => g.towns.length > 0);

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-10">
      <nav className="text-sm text-gray-500 mb-4">
        <Link href="/" className="hover:text-gray-700">Home</Link> &rsaquo; Towns
      </nav>
      <h1 className="text-3xl font-bold text-gray-900 mb-2">A&E and urgent care by town</h1>
      <p className="text-gray-600 mb-8">
        Pick a town to see every department we track within {TOWN_RADIUS_MILES} miles, with live waits,
        distances and opening hours. Or{" "}
        <Link href="/near-me" className="text-[#005EB8] hover:underline">use your location</Link>.
      </p>

      <AdSlot unit="Aewaittimes_Uk_Leaderboard" className="mb-8" />

      {byCountry.map((g, i) => (
        <Fragment key={g.country}>
        {i === 1 && <AdSlot unit="Aewaittimes_Uk_In_Content" className="mb-8" />}
        {i === 3 && <AdRepeater className="mb-8" />}
        <section className="mb-8">
          <h2 className="text-lg font-semibold text-gray-900 mb-3">
            {g.country} <span className="text-sm font-normal text-gray-500">({g.towns.length})</span>
          </h2>
          <ul className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-6 gap-y-1.5">
            {g.towns.map((t) => (
              <li key={t.slug}>
                <Link href={`/towns/${t.slug}`} className="text-sm text-[#005EB8] hover:underline">
                  {t.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
        </Fragment>
      ))}

      <PageTrust />
    </div>
  );
}
