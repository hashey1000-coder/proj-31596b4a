import type { WaitPatterns as Patterns } from "@/lib/data/hospitals";
import { CARD_H2 } from "@/lib/ui";
import { formatWaitTime, waitAxisTicks, waitAxisLabel } from "@/lib/utils";

// Server-rendered "when is it usually busiest?" view, built from this unit's
// own stored live readings. Static SVG (no client state) like WaitTrendChart.

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function barColor(v: number): string {
  return v < 120 ? "#16a34a" : v <= 240 ? "#d97706" : "#dc2626";
}

function hourLabel(h: number): string {
  if (h === 0) return "midnight";
  if (h === 12) return "midday";
  return h < 12 ? `${h}am` : `${h - 12}pm`;
}

function extremes(values: (number | null)[]) {
  let hi = -1, lo = -1;
  values.forEach((v, i) => {
    if (v === null) return;
    if (hi < 0 || v > (values[hi] as number)) hi = i;
    if (lo < 0 || v < (values[lo] as number)) lo = i;
  });
  return { hi, lo };
}

function Bars({
  values,
  labels,
  showLabel,
  ariaLabel,
}: {
  values: (number | null)[];
  labels: string[];
  showLabel: (i: number) => boolean;
  ariaLabel: string;
}) {
  const W = 800, H = 200, padL = 40, padR = 8, padT = 12, padB = 28;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const max = Math.max(60, ...values.filter((v): v is number => v !== null));
  const yMax = Math.ceil((max * 1.1) / 30) * 30;
  const slot = plotW / values.length;
  const bw = Math.max(4, slot * 0.7);
  const y = (v: number) => padT + (1 - v / yMax) * plotH;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={ariaLabel}>
      {waitAxisTicks(0, yMax).map((val) => (
        <g key={val}>
          <line x1={padL} y1={y(val)} x2={W - padR} y2={y(val)} stroke="#f1f5f9" strokeWidth="1" />
          <text x={padL - 6} y={y(val) + 4} textAnchor="end" className="fill-gray-400" style={{ fontSize: "12px" }}>
            {waitAxisLabel(val)}
          </text>
        </g>
      ))}
      {values.map((v, i) => {
        const x = padL + i * slot + (slot - bw) / 2;
        return (
          <g key={i}>
            {v !== null ? (
              <rect x={x} y={y(v)} width={bw} height={padT + plotH - y(v)} rx="2" fill={barColor(v)} opacity="0.85">
                <title>{`${labels[i]}: ${formatWaitTime(v)}`}</title>
              </rect>
            ) : (
              <rect x={x} y={padT + plotH - 2} width={bw} height="2" fill="#e5e7eb" />
            )}
            {showLabel(i) && (
              <text x={x + bw / 2} y={H - 8} textAnchor="middle" className="fill-gray-400" style={{ fontSize: "12px" }}>
                {labels[i]}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function WaitPatterns({ patterns, hospitalName }: { patterns: Patterns; hospitalName: string }) {
  const { byHour, byDay, daysCovered } = patterns;
  const h = extremes(byHour);
  const d = extremes(byDay);
  const dayValues = byDay.filter((v) => v !== null).length;
  const hourLabels = Array.from({ length: 24 }, (_, i) => hourLabel(i));

  return (
    <div>
      <h2 className={CARD_H2}>
        When is it usually busiest?
      </h2>
      <p className="mb-5 text-sm text-gray-600">
        Waits at {hospitalName} are usually shortest around{" "}
        <strong className="text-gray-900">{hourLabels[h.lo]}</strong> (about {formatWaitTime(byHour[h.lo] as number)}) and
        longest around <strong className="text-gray-900">{hourLabels[h.hi]}</strong> (about{" "}
        {formatWaitTime(byHour[h.hi] as number)}), based on the last {daysCovered} days. This is a guide
        only: if you need urgent care, go now.
      </p>

      <h3 className="text-sm font-semibold text-gray-700 mb-2">Average wait by time of day</h3>
      <Bars
        values={byHour}
        labels={hourLabels}
        showLabel={(i) => i % 3 === 0}
        ariaLabel={`Bar chart of average wait at ${hospitalName} by hour of day. Quietest around ${hourLabels[h.lo]}, busiest around ${hourLabels[h.hi]}.`}
      />

      {dayValues >= 5 && (
        <>
          <h3 className="text-sm font-semibold text-gray-700 mt-5 mb-2">Average wait by day of the week</h3>
          <Bars
            values={byDay}
            labels={DAY_SHORT}
            showLabel={() => true}
            ariaLabel={`Bar chart of average wait at ${hospitalName} by day of week. Busiest on ${DAY_NAMES[d.hi]}, quietest on ${DAY_NAMES[d.lo]}.`}
          />
          <p className="text-sm text-gray-600 mt-2">
            Usually busiest on <strong>{DAY_NAMES[d.hi]}</strong> (about {formatWaitTime(byDay[d.hi] as number)}) and
            quietest on <strong>{DAY_NAMES[d.lo]}</strong> (about {formatWaitTime(byDay[d.lo] as number)}).
          </p>
        </>
      )}
    </div>
  );
}
