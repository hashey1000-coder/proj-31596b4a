"use client";

import { AdSlot } from "@/components/AdSlot";
import { useState, useMemo } from "react";
import Link from "next/link";
import type { HospitalWithWait } from "@/lib/data/hospitals";
import { formatWaitTime, waitSeverity, severityDotColor } from "@/lib/utils";

export function HospitalsTable({
  hospitals,
  nationalAvg,
  initialQuery = "",
}: {
  hospitals: HospitalWithWait[];
  nationalAvg: number;
  initialQuery?: string;
}) {
  const [query, setQuery] = useState(initialQuery);

  const normalize = (s: string) => s.toLowerCase().replace(/['']/g, "");

  const { filtered, sorted } = useMemo(() => {
    const f = query
      ? hospitals.filter(
          (h) =>
            normalize(h.name).includes(normalize(query)) ||
            (h.city && normalize(h.city).includes(normalize(query))) ||
            (h.region && normalize(h.region).includes(normalize(query)))
        )
      : hospitals;

    const s = [...f].sort((a, b) => {
      // Live waits first (shortest first), then no-live hospitals ordered by
      // their official typical wait, then those with nothing at all.
      if (a.wait_minutes === null && b.wait_minutes === null) {
        const at = a.typical_wait_minutes;
        const bt = b.typical_wait_minutes;
        if (at === null && bt === null) return 0;
        if (at === null) return 1;
        if (bt === null) return -1;
        return at - bt;
      }
      if (a.wait_minutes === null) return 1;
      if (b.wait_minutes === null) return -1;
      return a.wait_minutes - b.wait_minutes;
    });

    return { filtered: f, sorted: s };
  }, [hospitals, query]);

  return (
    <>
      <div className="mb-8">
        <nav className="text-sm text-gray-500 mb-4">
          <Link href="/" className="hover:text-gray-700">
            Home
          </Link>{" "}
          &rsaquo; Hospitals
        </nav>
        <h1 className="text-3xl font-bold text-gray-900">
          All NHS A&E Departments
        </h1>
        <p className="mt-2 text-gray-600">
          {hospitals.length} hospitals tracked across the UK. Sorted by shortest
          wait time first.
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            href="/map"
            className="inline-flex items-center gap-1.5 rounded-full border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:border-[#005EB8] hover:text-[#005EB8] transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path d="M9 6.75 3.75 4.5v12.75L9 19.5m0-12.75 6 2.25m-6-2.25v12.75m6-10.5 5.25-2.25V16.5L15 18.75m0-12v12" />
            </svg>
            View on map
          </Link>
          <Link
            href="/compare"
            className="inline-flex items-center gap-1.5 rounded-full border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:border-[#005EB8] hover:text-[#005EB8] transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M9 7h6m-6 5h6m-6 5h6M4.5 7h.008v.008H4.5V7Zm0 5h.008v.008H4.5V12Zm0 5h.008v.008H4.5V17Z" />
            </svg>
            Compare hospitals
          </Link>
        </div>

        <div className="mt-4 max-w-md">
          <input
            type="text"
            placeholder="Filter by name, city or region…"
            aria-label="Filter hospitals by name, city or region"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-[#005EB8] focus:border-transparent"
          />
          {query && (
            <p className="mt-2 text-sm text-gray-500">
              {filtered.length} hospital{filtered.length !== 1 ? "s" : ""}{" "}
              matching &ldquo;{query}&rdquo;
              <button
                onClick={() => setQuery("")}
                className="ml-2 text-[#005EB8] hover:underline"
              >
                Clear
              </button>
            </p>
          )}
        </div>
      </div>

      <AdSlot unit="Aewaittimes_Uk_Leaderboard" className="mb-8" />

      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full" aria-label="All NHS A&E departments, sorted by current wait">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                <th scope="col" className="px-4 sm:px-6 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  Hospital
                </th>
                <th scope="col" className="hidden sm:table-cell px-4 sm:px-6 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  Region
                </th>
                <th scope="col" className="hidden sm:table-cell px-4 sm:px-6 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  Type
                </th>
                <th scope="col" className="px-4 sm:px-6 py-3 text-right text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  Current Wait
                </th>
                <th scope="col" className="hidden sm:table-cell px-4 sm:px-6 py-3 text-right text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  Patients
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {sorted.map((hospital) => {
                const severity = waitSeverity(hospital.wait_minutes);
                return (
                  <tr
                    key={hospital.id}
                    className="hover:bg-gray-50 transition-colors"
                  >
                    <td className="px-4 sm:px-6 py-4">
                      <Link
                        href={`/hospitals/${hospital.slug}`}
                        className="text-sm font-medium text-[#005EB8] hover:underline"
                      >
                        {hospital.name}
                      </Link>
                      <p className="text-xs text-gray-500">{hospital.city}</p>
                    </td>
                    <td className="hidden sm:table-cell px-4 sm:px-6 py-4 text-sm text-gray-600">
                      {hospital.region}
                    </td>
                    <td className="hidden sm:table-cell px-4 sm:px-6 py-4">
                      <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                        {hospital.type}
                      </span>
                    </td>
                    <td className="px-4 sm:px-6 py-4 text-right">
                      {hospital.wait_minutes !== null ? (
                        <div className="flex items-center justify-end gap-2">
                          <span
                            className={`w-2 h-2 rounded-full ${severityDotColor(severity)}`}
                          />
                          <span className="text-sm font-semibold text-gray-900 whitespace-nowrap">
                            {hospital.wait_band ?? `${hospital.wait_minutes} min`}
                          </span>
                          {!hospital.wait_band && (
                            <span className="hidden sm:inline text-xs text-gray-500">
                              ({formatWaitTime(hospital.wait_minutes)})
                            </span>
                          )}
                        </div>
                      ) : hospital.typical_wait_minutes !== null ? (
                        <div className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            <span className="text-sm font-semibold text-gray-700 whitespace-nowrap">
                              ~ {formatWaitTime(hospital.typical_wait_minutes)}
                            </span>
                          </div>
                          <p className="text-[11px] text-gray-500 mt-0.5">
                            Typical · {hospital.typical_source}
                          </p>
                        </div>
                      ) : (
                        <div className="text-right">
                          <span className="text-xs text-gray-500">
                            No data
                          </span>
                          {nationalAvg > 0 && (
                            <p className="text-xs text-gray-500 mt-0.5">
                              National avg:{" "}
                              <span className="font-medium">
                                {nationalAvg} min
                              </span>
                            </p>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="hidden sm:table-cell px-4 sm:px-6 py-4 text-right text-sm text-gray-600">
                      {hospital.patients_waiting ?? hospital.total_patients ?? "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
