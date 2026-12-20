/**
 * Placeholder for an Advergic ad unit.
 *
 * The Advergic script (loaded only after the visitor accepts cookies — see
 * layout.tsx and CookieConsent.tsx) finds these containers by id and fills
 * them. Each id may appear at most once per page; use <AdRepeater /> for
 * additional in-content units.
 *
 * Until an ad actually renders, the container is collapsed to zero height and
 * zero margin (see `.ad-slot` in globals.css), so visitors who decline, or
 * slots that go unfilled, leave no gap in the layout.
 *
 * Placement rule for this site: never above the live wait, the emergency
 * (999 / NHS 111) guidance, or the nearest-department information.
 */
export type AdUnit =
  | "Aewaittimes_Uk_Leaderboard"
  | "Aewaittimes_Uk_In_Content"
  | "Aewaittimes_Uk_Sidebar_Top"
  | "Aewaittimes_Uk_Sidebar_Bottom"
  | "Aewaittimes_Uk_Bottom_BTF";

export function AdSlot({ unit, className = "" }: { unit: AdUnit; className?: string }) {
  return <div id={unit} className={`ad-slot ${className}`} />;
}

/** Lazy in-content repeater linked to the main In_Content unit. Reusable. */
export function AdRepeater({ className = "" }: { className?: string }) {
  return (
    <div
      className={`lazy ad-slot ${className}`}
      {...{ "parent-unit": "Aewaittimes_Uk_In_Content" }}
    />
  );
}

/** Raw HTML equivalents, for content rendered via dangerouslySetInnerHTML. */
export const IN_CONTENT_HTML =
  '<div id="Aewaittimes_Uk_In_Content" class="ad-slot my-8"></div>';
export const REPEATER_HTML =
  '<div class="lazy ad-slot my-8" parent-unit="Aewaittimes_Uk_In_Content"></div>';
