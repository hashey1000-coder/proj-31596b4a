export function generateId(): string {
  return crypto.randomUUID();
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/['']/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function haversineDistance(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Absolute UK clock time for a reading, e.g. "8:37pm, 11 Dec". Pages are
 * statically exported, so relative phrases ("just now", "5 min ago") were
 * frozen at build time and went stale for every visitor after that. SQLite
 * timestamps are UTC without a zone marker, so treat them as UTC explicitly.
 */
export function formatUkTime(dateStr: string): string {
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(dateStr) ? dateStr : dateStr.replace(" ", "T") + "Z";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const time = d
    .toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "numeric", minute: "2-digit", hour12: true })
    .replace(/\s/g, "")
    .toLowerCase();
  const day = d.toLocaleDateString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short" });
  return `${time}, ${day}`;
}

/**
 * Some "trusts" in the DB are really the names of the feeds we read
 * ("Kent & Medway UTCs", "Cornwall NHS Trusts", "HSC Northern Ireland"), not
 * the organisation that runs the unit. Returns the real operator name, or
 * null when we only know the feed.
 */
export function operatorName(name: string | null | undefined): string | null {
  if (!name) return null;
  if (name === "NHS Forth Valley (MIU)") return "NHS Forth Valley";
  if (/^(Kent & Medway UTCs|Cornwall NHS Trusts|HSC Northern Ireland)$|\(via /.test(name)) return null;
  return name;
}

/**
 * A live wait as people should read it: the source's own band wording when
 * it publishes one ("Over 5 hours"), otherwise the formatted exact figure.
 */
export function waitText(minutes: number, band?: string | null): string {
  return band ? band : formatWaitTime(minutes);
}

export function formatWaitTime(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (mins === 0) return `${hrs} hr`;
  return `${hrs} hr ${mins} min`;
}

export function waitSeverity(
  minutes: number | null
): "short" | "moderate" | "long" | "unknown" {
  if (minutes === null) return "unknown";
  if (minutes < 120) return "short";
  if (minutes < 240) return "moderate";
  return "long";
}

export function severityColor(severity: string): string {
  switch (severity) {
    case "short":
      return "text-green-600 bg-green-50 border-green-200";
    case "moderate":
      return "text-amber-600 bg-amber-50 border-amber-200";
    case "long":
      return "text-red-600 bg-red-50 border-red-200";
    default:
      return "text-gray-500 bg-gray-50 border-gray-200";
  }
}

export function severityDotColor(severity: string): string {
  switch (severity) {
    case "short":
      return "bg-green-500";
    case "moderate":
      return "bg-amber-500";
    case "long":
      return "bg-red-500";
    default:
      return "bg-gray-400";
  }
}

// Gridline values for a wait-time chart axis, on whole hours (half hours for
// short ranges) so the labels read as times rather than raw minute counts.
export function waitAxisTicks(min: number, max: number): number[] {
  const range = max - min;
  const step = range <= 150 ? 30 : range <= 420 ? 60 : 120;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) ticks.push(v);
  return ticks;
}

// Short axis label for a number of minutes: "30m", "1h", "1h30", "4h".
export function waitAxisLabel(minutes: number): string {
  if (minutes === 0) return "0";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m ? `${h}h${m}` : `${h}h`;
}
