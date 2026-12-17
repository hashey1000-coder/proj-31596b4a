"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

interface NavLink {
  label: string;
  href: string;
  description?: string;
}
type NavEntry = NavLink | { label: string; items: NavLink[] };

const HELP_ITEMS: NavLink[] = [
  { label: "Guides", href: "/guides", description: "What to expect and what to bring" },
  { label: "A&E or urgent care?", href: "/guides/ae-or-utc", description: "Which one to go to" },
  { label: "NHS 111", href: "/guides/nhs-111-guide", description: "When to call and what happens" },
  { label: "FAQ", href: "/faq", description: "How our data works" },
];

// "Near me" is the highlighted button beside the menu, so it isn't repeated here.
const NAV: NavEntry[] = [
  { label: "Hospitals", href: "/hospitals" },
  { label: "Towns", href: "/towns" },
  { label: "Regions", href: "/regions" },
  { label: "Map", href: "/map" },
  { label: "Compare", href: "/compare" },
  { label: "Statistics", href: "/statistics" },
  { label: "Help", items: HELP_ITEMS },
];

const MOBILE_GROUPS: { label: string; items: NavLink[] }[] = [
  {
    label: "Find A&E",
    items: [
      { label: "Near me", href: "/near-me" },
      { label: "All hospitals A–Z", href: "/hospitals" },
      { label: "Urgent treatment centres", href: "/urgent-treatment-centres" },
      { label: "Minor injury units", href: "/minor-injury-units" },
      { label: "By town", href: "/towns" },
      { label: "By region", href: "/regions" },
      { label: "Map", href: "/map" },
    ],
  },
  {
    label: "Compare & data",
    items: [
      { label: "Compare", href: "/compare" },
      { label: "Statistics", href: "/statistics" },
    ],
  },
  { label: "Help", items: HELP_ITEMS },
];

function isActive(pathname: string, href: string): boolean {
  const p = pathname.replace(/\/$/, "") || "/";
  return href === "/" ? p === "/" : p === href || p.startsWith(`${href}/`);
}

function NavDropdown({
  label,
  items,
  pathname,
}: {
  label: string;
  items: NavLink[];
  pathname: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const active = items.some((i) => isActive(pathname, i.href));

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div
      ref={ref}
      className="relative group"
      onMouseLeave={() => setOpen(false)}
      onBlur={(e) => {
        // Tabbing out of the menu closes it.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`inline-flex items-center gap-1 whitespace-nowrap px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
          active ? "text-[#005EB8] bg-blue-50" : "text-gray-600 hover:text-gray-900 hover:bg-gray-100"
        }`}
      >
        {label}
        <svg className="w-3.5 h-3.5 opacity-60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {/* Always in the HTML (crawlable); shown on hover, or opened with click/Enter/Space. */}
      <div
        className={`${open ? "block" : "hidden"} group-hover:block absolute left-0 top-full pt-2 z-50`}
      >
        <ul className="w-72 rounded-xl border border-gray-200 bg-white p-2 shadow-lg">
          {items.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                onClick={() => setOpen(false)}
                className={`block rounded-lg px-3 py-2 hover:bg-gray-50 ${
                  isActive(pathname, item.href) ? "bg-blue-50" : ""
                }`}
              >
                <span className="block text-sm font-medium text-gray-900">{item.label}</span>
                {item.description && (
                  <span className="block text-xs text-gray-500 mt-0.5">{item.description}</span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

const COUNTRIES = [
  { label: "England", href: "/regions" },
  { label: "Scotland", href: "/regions/scotland" },
  { label: "Wales", href: "/regions/wales" },
  { label: "Northern Ireland", href: "/regions/northern-ireland" },
];

export function Header({ builtAt }: { builtAt?: string }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname() || "/";

  // The page is rebuilt every ~30 min; if this copy is much older than that,
  // the feeds indicator must not claim to be live. Ticks once a minute.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    // Intentional one-shot sync after mount: the clock must only start on the
    // client, otherwise the SSR HTML and first client render disagree.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  const dataFresh =
    !builtAt || now === null
      ? true
      : now - new Date(builtAt).getTime() < 90 * 60_000;

  return (
    <header className="sticky top-0 z-50 bg-white border-b border-gray-200 shadow-sm">
      {/* Country bar */}
      <div className="hidden lg:block border-b border-gray-100 bg-gray-50">
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-8">
            <div className="flex items-center gap-1 text-xs text-gray-500">
              <span className="font-medium">Region:</span>
              {COUNTRIES.map((c) => (
                <Link
                  key={c.label}
                  href={c.href}
                  className="px-2 py-0.5 rounded hover:bg-gray-200 text-gray-600 hover:text-gray-900 transition-colors"
                >
                  {c.label}
                </Link>
              ))}
            </div>
            <div className="flex items-center gap-1.5" suppressHydrationWarning>
              {dataFresh ? (
                <>
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500" />
                  </span>
                  <span className="text-xs text-green-700 font-medium">
                    data feeds active
                  </span>
                </>
              ) : (
                <>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
                  <span className="text-xs text-amber-700 font-medium">
                    data update delayed
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main nav */}
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-14 items-center justify-between">
          <Link href="/" className="flex items-baseline gap-0.5">
            <span className="text-xl font-extrabold text-[#005EB8]">A&E</span>
            <span className="text-xl font-bold text-gray-700">Tracker</span>
            <span className="text-lg font-medium text-gray-400">UK</span>
          </Link>

          <nav className="hidden lg:flex items-center gap-1" aria-label="Main">
            {NAV.map((entry) =>
              "items" in entry ? (
                <NavDropdown key={entry.label} label={entry.label} items={entry.items} pathname={pathname} />
              ) : (
                <Link
                  key={entry.href}
                  href={entry.href}
                  className={`whitespace-nowrap px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                    isActive(pathname, entry.href)
                      ? "text-[#005EB8] bg-blue-50"
                      : "text-gray-600 hover:text-gray-900 hover:bg-gray-100"
                  }`}
                >
                  {entry.label}
                </Link>
              )
            )}
          </nav>

          <div className="flex items-center gap-3">
            <Link
              href="/near-me"
              className="hidden lg:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-sm font-semibold bg-[#005EB8] text-white hover:bg-[#00529E] transition-colors"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z" />
                <circle cx="12" cy="9.5" r="2.5" />
              </svg>
              Near me
            </Link>
            <a
              href="https://www.nhs.uk"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden lg:inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold bg-[#007F3B] text-white hover:bg-[#006B32] transition-colors"
            >
              NHS.uk
              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
              </svg>
            </a>

            {/* Mobile menu button */}
            <button
              onClick={() => setMenuOpen(!menuOpen)}
              className="lg:hidden p-2 rounded-lg hover:bg-gray-100"
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              aria-controls="mobile-menu"
              onKeyDown={(e) => {
                if (e.key === "Escape") setMenuOpen(false);
              }}
            >
              <svg className="w-5 h-5 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                {menuOpen ? (
                  <path d="M6 18L18 6M6 6l12 12" />
                ) : (
                  <path d="M4 6h16M4 12h16M4 18h16" />
                )}
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile menu */}
      {menuOpen && (
        <div id="mobile-menu" className="lg:hidden border-t border-gray-200 bg-white">
          <div className="px-4 py-4 space-y-1">
            <Link
              href="/"
              onClick={() => setMenuOpen(false)}
              className="block px-3 py-2.5 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-100"
            >
              Home
            </Link>
            {MOBILE_GROUPS.map((group) => (
              <div key={group.label} className="pt-3 border-t border-gray-100 mt-3">
                <p className="px-3 text-xs text-gray-400 font-medium uppercase tracking-wider mb-1">
                  {group.label}
                </p>
                {group.items.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMenuOpen(false)}
                    className="block px-3 py-2.5 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-100"
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            ))}
            <div className="pt-3 border-t border-gray-100 mt-3">
              <p className="px-3 text-xs text-gray-400 font-medium uppercase tracking-wider mb-2">
                By country
              </p>
              {COUNTRIES.map((c) => (
                <Link
                  key={c.label}
                  href={c.href}
                  onClick={() => setMenuOpen(false)}
                  className="block px-3 py-2 rounded-lg text-sm text-gray-600 hover:bg-gray-100"
                >
                  {c.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
