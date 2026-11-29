import React from "react";
import type { ReadinessBand, ReadinessSnapshot } from "../types.ts";

export function bandStyles(band: ReadinessBand): {
  text: string;
  stroke: string;
  bar: string;
} {
  switch (band) {
    case "Job Ready":
      return {
        text: "text-emerald-700 dark:text-emerald-400",
        stroke: "#16A34A",
        bar: "bg-emerald-600",
      };
    case "Near Ready":
      return {
        text: "text-blue-700 dark:text-blue-400",
        stroke: "#2563EB",
        bar: "bg-blue-600",
      };
    case "Developing":
      return {
        text: "text-amber-700 dark:text-amber-400",
        stroke: "#D97706",
        bar: "bg-amber-600",
      };
    default:
      return {
        text: "text-slate-700 dark:text-slate-300",
        stroke: "#64748B",
        bar: "bg-slate-500",
      };
  }
}

export const ReadinessGauge: React.FC<{ snapshot: ReadinessSnapshot }> = ({ snapshot }) => {
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, snapshot.score));
  const offset = circumference - (clamped / 100) * circumference;
  const styles = bandStyles(snapshot.band);

  const factors = [
    { label: "Skill Gap Closure", weight: "35%", value: snapshot.skill_gap_closure },
    { label: "Roadmap Progress", weight: "30%", value: snapshot.roadmap_progress },
    { label: "Market Fit", weight: "20%", value: snapshot.market_fit },
    { label: "Profile Verification", weight: "15%", value: snapshot.profile_verification },
  ];

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-12 md:items-center">
      <div className="flex flex-col items-center justify-center md:col-span-4">
        <div className="relative flex h-36 w-36 items-center justify-center">
          <svg className="h-36 w-36 -rotate-90" viewBox="0 0 128 128" aria-label={`Career Readiness Score ${clamped} out of 100`}>
            <circle
              cx="64"
              cy="64"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="10"
              className="text-slate-100 dark:text-slate-800"
            />
            <circle
              cx="64"
              cy="64"
              r={radius}
              fill="none"
              stroke={styles.stroke}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              className="transition-all duration-300"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="font-mono text-3xl font-semibold text-slate-900 tabular-nums dark:text-white">
              {clamped}
            </span>
            <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">of 100</span>
          </div>
        </div>
        <div className={`mt-2 text-sm font-semibold ${styles.text}`}>{snapshot.band}</div>
      </div>

      <div className="space-y-3.5 md:col-span-8">
        {factors.map((f) => (
          <div key={f.label}>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200">
                {f.label}{" "}
                <span className="font-mono text-slate-400 tabular-nums dark:text-slate-500">
                  ({f.weight})
                </span>
              </span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums dark:text-white">
                {f.value}%
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className={`h-full rounded-full transition-all duration-300 ${styles.bar}`}
                style={{ width: `${Math.max(2, f.value)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const ScoreTrendChart: React.FC<{ history: ReadinessSnapshot[] }> = ({ history }) => {
  if (history.length === 0) {
    return (
      <div className="flex h-40 items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        Score trend populates as you update skills and complete milestones.
      </div>
    );
  }

  const width = 460;
  const height = 160;
  const padX = 34;
  const padY = 20;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const points = history.map((item, idx) => {
    const x = history.length === 1 ? padX + plotW / 2 : padX + (idx / (history.length - 1)) * plotW;
    const y = padY + plotH - (Math.max(0, Math.min(100, item.score)) / 100) * plotH;
    return { x, y, item };
  });

  const polyline = points.map((p) => `${p.x},${p.y}`).join(" ");
  const areaPath =
    points.length > 1
      ? `M ${points[0].x},${padY + plotH} L ${points.map((p) => `${p.x},${p.y}`).join(" L ")} L ${
          points[points.length - 1].x
        },${padY + plotH} Z`
      : "";

  const ticks = [0, 40, 60, 80, 100];

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-40 w-full min-w-[320px]" role="img" aria-label="Career Readiness Score trend chart">
        {ticks.map((t) => {
          const y = padY + plotH - (t / 100) * plotH;
          return (
            <g key={t}>
              <line
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="currentColor"
                strokeDasharray={t === 80 ? "3 3" : undefined}
                className={t === 80 ? "text-emerald-300 dark:text-emerald-800" : "text-slate-100 dark:text-slate-800"}
              />
              <text
                x={padX - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-400 font-mono text-[10px] tabular-nums"
              >
                {t}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} className="fill-blue-600/10 dark:fill-blue-400/10" />}
        {points.length > 1 && (
          <polyline
            fill="none"
            stroke="#2563EB"
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={polyline}
          />
        )}

        {points.map(({ x, y, item }) => (
          <g key={item.id}>
            <circle cx={x} cy={y} r="4.5" className="fill-white stroke-blue-600 dark:fill-slate-900" strokeWidth="2.5" />
            <text
              x={x}
              y={y - 10}
              textAnchor="middle"
              className="fill-slate-700 font-mono text-[10px] font-semibold tabular-nums dark:fill-slate-200"
            >
              {item.score}
            </text>
            <text
              x={x}
              y={height - 4}
              textAnchor="middle"
              className="fill-slate-400 font-mono text-[9px] tabular-nums"
            >
              {item.score_date.slice(5)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
};
