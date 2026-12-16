"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from "react";
import { formatPercent } from "@/lib/format";
import type { MetricPoint } from "@/types/api";

/** A dashed horizontal line: an alert threshold ("CPU > 90 %"). */
export interface ChartThreshold {
  label: string;
  value: number;
}

interface Props {
  points: MetricPoint[];
  /** Time window shown, in ms since 1970. */
  from: number;
  to: number;
  thresholds?: ChartThreshold[];
  height?: number;
}

interface Sample {
  time: number;
  cpu: number;
  ram: number;
  up: boolean;
}

const SERIES = [
  { key: "cpu", label: "CPU", color: "var(--series-1)" },
  { key: "ram", label: "RAM", color: "var(--series-2)" },
] as const;

const MARGIN = { top: 12, right: 84, bottom: 28, left: 44 };
const Y_TICKS = [0, 25, 50, 75, 100];
const MINUTE = 60_000;
const X_STEPS = [1, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880].map(
  (m) => m * MINUTE,
);

const clock = new Intl.DateTimeFormat("fr-FR", {
  hour: "2-digit",
  minute: "2-digit",
});
/** Over 36 h the axis shows days ("lun. 14") instead of hours. */
const day = new Intl.DateTimeFormat("fr-FR", {
  weekday: "short",
  day: "numeric",
});
const clockSeconds = new Intl.DateTimeFormat("fr-FR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/**
 * CPU and RAM (%) over time, one shared 0-100 % axis.
 * - the line breaks where the server was down or where measures are missing
 * - down measures are marked under the axis
 * - hover: crosshair + tooltip with both values
 * Plain SVG: no chart library needed for two lines.
 */
export function UsageChart({
  points,
  from,
  to,
  thresholds = [],
  height = 260,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const [hover, setHover] = useState<number | null>(null);

  const samples = useMemo<Sample[]>(
    () =>
      points
        .map((p) => ({
          time: new Date(p.recordedAt).getTime(),
          cpu: p.cpuUsage,
          ram: p.ramUsage,
          up: p.isUp,
        }))
        .sort((a, b) => a.time - b.time),
    [points],
  );

  const plotW = Math.max(width - MARGIN.left - MARGIN.right, 10);
  const plotH = height - MARGIN.top - MARGIN.bottom;
  const span = Math.max(to - from, 1);
  const x = (t: number) => MARGIN.left + ((t - from) / span) * plotW;
  const y = (v: number) => MARGIN.top + (1 - v / 100) * plotH;
  const bottom = MARGIN.top + plotH;

  const segments = useMemo(() => splitSegments(samples), [samples]);
  const last = [...samples].reverse().find((s) => s.up);
  const endLabels = last
    ? spreadLabels(SERIES.map((s) => ({ ...s, value: last[s.key] })), y)
    : [];
  const ticks = timeTicks(from, to, plotW);
  const tickFormat = to - from > 36 * 60 * MINUTE ? day : clock;
  const hovered = hover === null ? null : samples[hover];

  function onMove(e: PointerEvent<SVGRectElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const t = from + ((e.clientX - box.left) / box.width) * span;
    setHover(nearest(samples, t));
  }

  return (
    <div ref={ref} className="relative w-full">
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={
            last
              ? `Usage CPU et RAM. Dernière mesure : CPU ${formatPercent(last.cpu)}, RAM ${formatPercent(last.ram)}.`
              : "Usage CPU et RAM"
          }
          className="block select-none"
        >
          {/* Grid and axes: hairlines, behind the data. */}
          {Y_TICKS.map((v) => (
            <g key={v}>
              <line
                x1={MARGIN.left}
                x2={MARGIN.left + plotW}
                y1={y(v)}
                y2={y(v)}
                stroke="var(--border)"
                strokeWidth={1}
              />
              <text
                x={MARGIN.left - 8}
                y={y(v)}
                dy="0.32em"
                textAnchor="end"
                className="fill-muted-foreground text-[11px] tabular-nums"
              >
                {v} %
              </text>
            </g>
          ))}
          {ticks.map((t) => (
            <text
              key={t}
              x={x(t)}
              y={bottom + 18}
              textAnchor="middle"
              className="fill-muted-foreground text-[11px] tabular-nums"
            >
              {tickFormat.format(t)}
            </text>
          ))}

          {/* Alert thresholds: dashed, over the grid, under the lines. */}
          {thresholds
            .filter((th) => th.value >= 0 && th.value <= 100)
            .map((th) => (
              <g key={th.label}>
                <line
                  x1={MARGIN.left}
                  x2={MARGIN.left + plotW}
                  y1={y(th.value)}
                  y2={y(th.value)}
                  stroke="var(--muted-foreground)"
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                />
                <text
                  x={MARGIN.left + plotW - 4}
                  y={y(th.value) - 5}
                  textAnchor="end"
                  className="fill-muted-foreground text-[11px]"
                >
                  {th.label}
                </text>
              </g>
            ))}

          {/* Measures taken while the server was down. */}
          {samples
            .filter((s) => !s.up)
            .map((s) => (
              <rect
                key={s.time}
                x={x(s.time) - 1}
                y={bottom - 4}
                width={2}
                height={4}
                fill="var(--danger)"
              />
            ))}

          {SERIES.map((series) => (
            <path
              key={series.key}
              d={segments
                .map((seg) =>
                  seg
                    .map(
                      (s, i) =>
                        `${i === 0 ? "M" : "L"}${x(s.time).toFixed(1)},${y(s[series.key]).toFixed(1)}`,
                    )
                    .join(""),
                )
                .join("")}
              fill="none"
              stroke={series.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}

          {/* A piece of line with one measure has no length: draw it as a dot. */}
          {segments
            .filter((seg) => seg.length === 1)
            .flatMap((seg) =>
              SERIES.map((series) => (
                <circle
                  key={`${series.key}-${seg[0].time}`}
                  cx={x(seg[0].time)}
                  cy={y(seg[0][series.key])}
                  r={4}
                  fill={series.color}
                  stroke="var(--card)"
                  strokeWidth={2}
                />
              )),
            )}

          {/* Value at the end of each line, in text color with a color key. */}
          {last &&
            endLabels.map((l) => (
              <g key={l.key}>
                <line
                  x1={x(last.time) + 6}
                  x2={x(last.time) + 14}
                  y1={l.labelY}
                  y2={l.labelY}
                  stroke={l.color}
                  strokeWidth={2}
                />
                <text
                  x={x(last.time) + 18}
                  y={l.labelY}
                  dy="0.32em"
                  className="fill-foreground text-xs tabular-nums"
                >
                  {l.label} {formatPercent(l.value)}
                </text>
              </g>
            ))}

          {hovered && (
            <g pointerEvents="none">
              <line
                x1={x(hovered.time)}
                x2={x(hovered.time)}
                y1={MARGIN.top}
                y2={bottom}
                stroke="var(--muted-foreground)"
                strokeWidth={1}
              />
              {hovered.up &&
                SERIES.map((s) => (
                  <circle
                    key={s.key}
                    cx={x(hovered.time)}
                    cy={y(hovered[s.key])}
                    r={4}
                    fill={s.color}
                    stroke="var(--card)"
                    strokeWidth={2}
                  />
                ))}
            </g>
          )}

          {/* Hit area: the whole plot, bigger than the thin lines. */}
          <rect
            x={MARGIN.left}
            y={MARGIN.top}
            width={plotW}
            height={plotH}
            fill="transparent"
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
      )}

      {hovered && (
        <div
          role="status"
          className="pointer-events-none absolute top-2 z-10 rounded-md border border-border bg-card px-3 py-2 text-xs shadow-md"
          style={
            x(hovered.time) > width / 2
              ? { right: width - x(hovered.time) + 12 }
              : { left: x(hovered.time) + 12 }
          }
        >
          <p className="mb-1 text-muted-foreground tabular-nums">
            {clockSeconds.format(hovered.time)}
          </p>
          {hovered.up ? (
            SERIES.map((s) => (
              <p key={s.key} className="flex items-center gap-2 tabular-nums">
                <span
                  className="inline-block h-0.5 w-3 rounded"
                  style={{ background: s.color }}
                  aria-hidden
                />
                {s.label}
                <span className="ml-auto pl-3 font-medium">
                  {formatPercent(hovered[s.key])}
                </span>
              </p>
            ))
          ) : (
            <p className="font-medium text-danger">Serveur injoignable</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Line keys for the card header: "— CPU  — RAM". */
export function UsageLegend() {
  return (
    <div className="flex items-center gap-4 text-xs text-muted-foreground">
      {SERIES.map((s) => (
        <span key={s.key} className="flex items-center gap-1.5">
          <span
            className="inline-block h-0.5 w-4 rounded"
            style={{ background: s.color }}
            aria-hidden
          />
          {s.label}
        </span>
      ))}
    </div>
  );
}

/** Width of the container, followed when the window is resized. */
function useWidth(ref: RefObject<HTMLDivElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.floor(entry.contentRect.width)),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/**
 * Pieces of line between interruptions: a down measure, or a hole longer
 * than 3 times the usual interval (server stopped, API off...).
 */
function splitSegments(samples: Sample[]): Sample[][] {
  const gaps = samples
    .slice(1)
    .map((s, i) => s.time - samples[i].time)
    .sort((a, b) => a - b);
  const usual = gaps.length ? gaps[Math.floor(gaps.length / 2)] : MINUTE;
  const maxGap = Math.max(usual * 3, 90_000);

  const segments: Sample[][] = [];
  let current: Sample[] = [];
  let previous: Sample | undefined;
  for (const s of samples) {
    const broken = !s.up || (previous && s.time - previous.time > maxGap);
    if (broken && current.length) {
      segments.push(current);
      current = [];
    }
    if (s.up) current.push(s);
    previous = s;
  }
  if (current.length) segments.push(current);
  return segments;
}

/** Keeps the two end labels at least 14 px apart. */
function spreadLabels<T extends { value: number }>(
  labels: T[],
  y: (v: number) => number,
): (T & { labelY: number })[] {
  const placed = labels
    .map((l) => ({ ...l, labelY: y(l.value) }))
    .sort((a, b) => a.labelY - b.labelY);
  for (let i = 1; i < placed.length; i++) {
    const gap = placed[i].labelY - placed[i - 1].labelY;
    if (gap < 14) {
      const shift = (14 - gap) / 2;
      placed[i - 1].labelY -= shift;
      placed[i].labelY += shift;
    }
  }
  return placed;
}

/** Round times (every 5 min, 1 h...) with about one label per 90 px. */
function timeTicks(from: number, to: number, plotW: number): number[] {
  const wanted = Math.max(Math.floor(plotW / 90), 2);
  const step =
    X_STEPS.find((s) => (to - from) / s <= wanted) ?? X_STEPS.at(-1)!;
  // Local round times (the hours on the axis are the user's hours).
  const offset = new Date(from).getTimezoneOffset() * MINUTE;
  const first = Math.ceil((from - offset) / step) * step + offset;
  const ticks: number[] = [];
  for (let t = first; t <= to; t += step) ticks.push(t);
  return ticks;
}

/** Index of the sample closest to time t (samples are sorted). */
function nearest(samples: Sample[], t: number): number | null {
  if (samples.length === 0) return null;
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].time < t) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && t - samples[lo - 1].time < samples[lo].time - t) lo -= 1;
  return lo;
}
