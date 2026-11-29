import React, { useState } from "react";
import { ArrowRight, CheckCircle2, Layers } from "lucide-react";
import type { WorkspacePayload } from "../types.ts";
import type { NavTab } from "./OverviewView.tsx";

interface SkillGapsViewProps {
  workspace: WorkspacePayload;
  onNavigate: (tab: NavTab) => void;
}

export const SkillGapsView: React.FC<SkillGapsViewProps> = ({ workspace, onNavigate }) => {
  const [filter, setFilter] = useState<"all" | "open" | "closed">("all");

  if (!workspace.selected_path) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
        <Layers className="h-8 w-8 text-slate-400" />
        <h2 className="mt-3 font-display text-lg font-semibold text-slate-900 dark:text-white">
          Select a Career Path First
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          Skill gap analysis compares your reconciled skills against the market requirements of a chosen career path.
        </p>
        <button
          type="button"
          onClick={() => onNavigate("discovery")}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
        >
          <span>Go to Career Discovery</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    );
  }

  const filteredGaps = workspace.skill_gaps.filter((g) => {
    if (filter === "open") return g.gap_severity !== "closed";
    if (filter === "closed") return g.gap_severity === "closed";
    return true;
  });

  const openCount = workspace.skill_gaps.filter((g) => g.gap_severity !== "closed").length;
  const closedCount = workspace.skill_gaps.filter((g) => g.gap_severity === "closed").length;
  const market = workspace.market_demand;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Ranked Skill Gaps · {workspace.selected_path.name}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {openCount} gaps remaining · {closedCount} target skills satisfied · Updates automatically with roadmap milestones
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              {(
                [
                  { id: "all", label: `All (${workspace.skill_gaps.length})` },
                  { id: "open", label: `Open (${openCount})` },
                  { id: "closed", label: `Closed (${closedCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    filter === tab.id
                      ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {filteredGaps.map((gap) => {
              const currentPct = Math.round((gap.current_level / Math.max(1, gap.required_level)) * 100);
              const severityText =
                gap.gap_severity === "critical"
                  ? "Critical Gap"
                  : gap.gap_severity === "moderate"
                    ? "Moderate Gap"
                    : gap.gap_severity === "minor"
                      ? "Minor Gap"
                      : "Target Met";
              const severityColor =
                gap.gap_severity === "critical"
                  ? "text-red-700 dark:text-red-400"
                  : gap.gap_severity === "moderate"
                    ? "text-amber-700 dark:text-amber-400"
                    : gap.gap_severity === "minor"
                      ? "text-blue-700 dark:text-blue-400"
                      : "text-emerald-700 dark:text-emerald-400";

              return (
                <div key={gap.id} className="py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-slate-400 tabular-nums">
                        #{gap.rank_order}
                      </span>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        {gap.skill_name}
                      </h3>
                      {gap.gap_severity === "closed" && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      <span className={`font-semibold ${severityColor}`}>{severityText}</span>
                      <span className="font-mono text-slate-600 tabular-nums dark:text-slate-300">
                        {gap.current_level} / {gap.required_level} Lv
                      </span>
                    </div>
                  </div>

                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        gap.gap_severity === "closed"
                          ? "bg-emerald-600"
                          : gap.gap_severity === "critical"
                            ? "bg-red-600"
                            : gap.gap_severity === "moderate"
                              ? "bg-amber-500"
                              : "bg-blue-600"
                      }`}
                      style={{ width: `${Math.min(100, Math.max(4, currentPct))}%` }}
                    />
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>{gap.confidence_note}</span>
                    <span className="font-mono tabular-nums">
                      Appears in {gap.market_demand_pct}% of postings
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <aside className="space-y-6 lg:col-span-4">
          {market && (
            <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Job-Market Signal
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Source: Industry Role Benchmark Dataset · Confidence: {market.coverage_confidence}
              </p>

              <div className="mt-4 border-y border-slate-100 py-4 dark:border-slate-800">
                <div className="text-xs text-slate-500 dark:text-slate-400">Estimated Active Openings</div>
                <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-white">
                  {market.open_roles_estimate.toLocaleString()}
                </div>
              </div>

              <div className="mt-4">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  Most Requested Skills
                </div>
                <div className="mt-2.5 space-y-2">
                  {market.top_demanded_skills.map((item) => (
                    <div key={item.skill} className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate text-slate-700 dark:text-slate-300">{item.skill}</span>
                      <span className="font-mono text-slate-500 tabular-nums dark:text-slate-400">
                        {item.demand_pct}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Close Gaps with a Sequenced Plan
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Turn your ranked gaps into ordered courses, practice projects, certifications, and portfolio milestones.
            </p>
            <button
              type="button"
              onClick={() => onNavigate("roadmap")}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-blue-800"
            >
              <span>Open Learning Roadmap</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
};
