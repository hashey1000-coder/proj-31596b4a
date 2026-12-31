"use client";

import { useEffect, useState } from "react";

// The site is rebuilt and re-uploaded about every 30 minutes. If the copy a
// visitor is looking at is older than this, the upload has stalled (observed
// Dec 2026: the host was unreachable for ~11h) and "live" figures are not.
export const STALE_AFTER_MINUTES = 90;

/**
 * True once the visitor's clock shows the page is older than
 * STALE_AFTER_MINUTES. False during SSR and the first client render, so the
 * static HTML and hydration agree; it then re-checks once a minute.
 */
export function useIsStale(builtAt: string): boolean {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    // Intentional one-shot sync after mount: the clock must only start on the
    // client, otherwise the SSR HTML and first client render disagree.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  if (now === null) return false;
  return now - new Date(builtAt).getTime() > STALE_AFTER_MINUTES * 60_000;
}

function ukTime(iso: string): string {
  return new Date(iso)
    .toLocaleString("en-GB", {
      timeZone: "Europe/London",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      weekday: "short",
    })
    .replace(" am", "am")
    .replace(" pm", "pm");
}

/** Site-wide notice shown under the header when this copy of the page is stale. */
export function StaleNotice({ builtAt }: { builtAt: string }) {
  const stale = useIsStale(builtAt);
  if (!stale) return null;
  return (
    <div role="status" className="border-b border-amber-200 bg-amber-50">
      <p className="mx-auto max-w-7xl px-4 py-2.5 text-sm text-amber-900 sm:px-6 lg:px-8">
        <strong className="font-semibold">Updates are delayed.</strong> The wait times on this
        page are from {ukTime(builtAt)}, so they may be out of date. Check back shortly, or call
        111 if you&apos;re unsure where to go.
      </p>
    </div>
  );
}

/** The "Live" badge on a wait card; turns into "Delayed" when the page is stale. */
export function LiveBadge({ builtAt, dotClass }: { builtAt: string; dotClass: string }) {
  const stale = useIsStale(builtAt);
  if (stale) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
        <span className="inline-flex h-2 w-2 rounded-full bg-amber-500" />
        Delayed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600">
      <span className="relative flex h-2 w-2">
        <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${dotClass}`} />
        <span className={`relative inline-flex h-2 w-2 rounded-full ${dotClass}`} />
      </span>
      Live
    </span>
  );
}
