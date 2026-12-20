"use client";

import { OPEN_EVENT } from "@/components/CookieConsent";

/** Footer link that reopens the cookie banner so consent can be changed. */
export function CookieSettingsButton({ className = "" }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}
      className={className}
    >
      Cookie settings
    </button>
  );
}
