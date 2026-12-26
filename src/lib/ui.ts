// Shared card styles for the hospital page sections, so the page and the chart
// components it renders use the same frame and header band.
export const CARD = "rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-200 sm:p-6";

// Section title drawn as a header band across the top of a CARD, with a
// divider underneath and a small NHS-blue accent.
export const CARD_H2 =
  "-mx-5 -mt-5 mb-5 flex items-center gap-2.5 rounded-t-2xl border-b border-gray-200 bg-gray-50 px-5 py-3.5 text-lg font-semibold tracking-tight text-gray-900 sm:-mx-6 sm:-mt-6 sm:px-6 before:h-5 before:w-1 before:shrink-0 before:rounded-full before:bg-[#005EB8] before:content-['']";

// Smaller variant for sidebar cards (p-5 only).
export const CARD_SM = "rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-200";
export const CARD_SM_H2 =
  "-mx-5 -mt-5 mb-3 flex items-center gap-2 rounded-t-2xl border-b border-gray-200 bg-gray-50 px-5 py-3 text-sm font-semibold text-gray-900 before:h-4 before:w-1 before:shrink-0 before:rounded-full before:bg-[#005EB8] before:content-['']";
