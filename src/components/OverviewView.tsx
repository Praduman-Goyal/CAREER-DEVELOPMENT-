import React, { useState } from "react";
import { ArrowRight, Award, CheckCircle2, Flame, ShieldAlert, Snowflake, Trophy } from "lucide-react";
import { updateMilestoneStatus, useStreakFreeze } from "../api.ts";
import type { WorkspacePayload } from "../types.ts";
import { ReadinessGauge, ScoreTrendChart } from "./ReadinessVisuals.tsx";
import { useToast } from "./ToastContext.tsx";

export type NavTab = "overview" | "discovery" | "skills" | "gaps" | "roadmap" | "settings";

interface OverviewViewProps {
  workspace: WorkspacePayload;
  onNavigate: (tab: NavTab) => void;
  onWorkspaceUpdate: (w: WorkspacePayload) => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  workspace,
  onNavigate,
  onWorkspaceUpdate,
}) => {
  const { showToast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isModern = workspace.student.dashboard_mode === "modern";
  const selectedPath = workspace.selected_path;
  const readiness = workspace.readiness_latest;
  const openGaps = workspace.skill_gaps.filter((g) => g.gap_severity !== "closed");
  const reviewSkills = workspace.skills.filter((s) => s.reconciliation_status === "needs_review");
  const milestones = workspace.roadmap?.milestones ?? [];
  const nextMilestone =
    milestones.find((m) => m.status === "in_progress") ||
    milestones.find((m) => m.status === "not_started") ||
    null;
  const completedCount = milestones.filter((m) => m.status === "completed").length;

  const handleMilestoneAction = async (id: string, status: "in_progress" | "completed") => {
    setBusyId(id);
    setError(null);
    try {
      const res = await updateMilestoneStatus(id, status);
      onWorkspaceUpdate(res.workspace);
      showToast({
        type: status === "completed" ? "success" : "info",
        title: status === "completed" ? "Milestone completed" : "Milestone started",
        description: status === "completed" ? "Readiness score and skill gaps updated." : undefined,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not update milestone.";
      setError(msg);
      showToast({ type: "error", title: "Milestone update failed", description: msg });
    } finally {
      setBusyId(null);
    }
  };

  const handleFreeze = async () => {
    setBusyId("freeze");
    setError(null);
    try {
      const res = await useStreakFreeze();
      onWorkspaceUpdate(res.workspace);
      showToast({
        type: "success",
        title: "Streak freeze applied",
        description: `${res.workspace.engagement.streak_freezes} freeze(s) remaining.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not apply streak freeze.";
      setError(msg);
      showToast({ type: "error", title: "Could not apply freeze", description: msg });
    } finally {
      setBusyId(null);
    }
  };

  if (!selectedPath) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Welcome, {workspace.student.name}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            Start by running Career Path Discovery. Pathcraft combines your interest intake with your resume and project portfolio to recommend fitting roles, reconcile your skills, and calculate your Career Readiness Score.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => onNavigate("discovery")}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
            >
              <span>Start Career Discovery</span>
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate("settings")}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Add Resume & Projects
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {reviewSkills.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-300 bg-amber-50/70 px-5 py-3.5 dark:border-amber-800/70 dark:bg-amber-950/30">
          <div className="flex items-center gap-3">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
            <p className="text-sm text-amber-950 dark:text-amber-200">
              <span className="font-semibold">{reviewSkills.length} skill reconciliation {reviewSkills.length === 1 ? "item" : "items"}</span>{" "}
              where self-reported proficiency has no project or resume evidence yet.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("skills")}
            className="text-sm font-medium text-amber-900 underline underline-offset-4 hover:text-amber-700 whitespace-nowrap dark:text-amber-300"
          >
            Reconcile Skills
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Career Readiness Score
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Scoped to {selectedPath.name} · {selectedPath.demand_level} Demand
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {completedCount}/{milestones.length} Milestones Done
            </span>
          </div>

          <div className="mt-5">
            {readiness ? (
              <ReadinessGauge snapshot={readiness} />
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400">Calculating score...</p>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-baseline justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Score Trend Over Time
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Tracks readiness gains as gaps close
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {workspace.readiness_history.length} checkpoints
            </span>
          </div>
          <div className="mt-4">
            <ScoreTrendChart history={workspace.readiness_history} />
          </div>
        </section>
      </div>

      {isModern && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Momentum & Peer Cohort
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Modern Mode · Toggleable to Classic Mode anytime in Settings
              </p>
            </div>
            {workspace.engagement.streak_freezes > 0 && (
              <button
                type="button"
                onClick={handleFreeze}
                disabled={busyId === "freeze"}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Snowflake className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                <span>Use Streak Freeze ({workspace.engagement.streak_freezes} left)</span>
              </button>
            )}
          </div>

          <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-5 lg:col-span-6">
              <div className="grid grid-cols-3 gap-4 border-b border-slate-100 pb-5 dark:border-slate-800">
                <div>
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <Flame className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    <span>Daily Streak</span>
                  </div>
                  <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-white">
                    {workspace.engagement.streak_count}d
                  </div>
                </div>
                <div>
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <Trophy className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Total XP</span>
                  </div>
                  <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-white">
                    {workspace.engagement.points}
                  </div>
                </div>
                <div>
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <Award className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Level</span>
                  </div>
                  <div className="mt-1 font-display text-lg font-semibold text-slate-900 dark:text-white">
                    {workspace.engagement.level_name}
                  </div>
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Unlocked Badges ({workspace.engagement.badges.length})
                </div>
                {workspace.engagement.badges.length > 0 ? (
                  <ul className="mt-2.5 space-y-1.5">
                    {workspace.engagement.badges.map((badge) => (
                      <li key={badge} className="flex items-center gap-2 text-sm text-slate-800 dark:text-slate-200">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span>{badge}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                    Complete milestones or add your resume and projects to unlock your first badge.
                  </p>
                )}
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="flex items-baseline justify-between">
                <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Opt-In Peer Group · {selectedPath.name}
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate("settings")}
                  className="text-xs text-blue-700 hover:underline dark:text-blue-400"
                >
                  Privacy Settings
                </button>
              </div>
              {workspace.student.leaderboard_opt_in && workspace.peer_leaderboard.length > 0 ? (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <th className="py-2 pr-3 font-medium">Rank</th>
                        <th className="py-2 pr-3 font-medium">Student</th>
                        <th className="py-2 pr-3 text-right font-medium">Score</th>
                        <th className="py-2 text-right font-medium">XP</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {workspace.peer_leaderboard.map((peer, idx) => (
                        <tr
                          key={peer.id}
                          className={peer.is_self ? "bg-blue-50/70 font-semibold dark:bg-blue-950/30" : ""}
                        >
                          <td className="py-2 pr-3 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                            #{idx + 1}
                          </td>
                          <td className="py-2 pr-3 text-slate-900 dark:text-slate-100">
                            {peer.name} {peer.is_self ? "(You)" : ""}
                            <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">
                              {peer.college}
                            </span>
                          </td>
                          <td className="py-2 pr-3 text-right font-mono text-xs tabular-nums text-slate-800 dark:text-slate-200">
                            {peer.readiness_score}
                          </td>
                          <td className="py-2 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                            {peer.points}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                  Peer cohort comparison is paused. Enable opt-in inside Settings if you want to benchmark with peers on the same path.
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-baseline justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Priority Skill Gaps
            </h2>
            <button
              type="button"
              onClick={() => onNavigate("gaps")}
              className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
            >
              View All ({openGaps.length} open)
            </button>
          </div>
          {openGaps.length > 0 ? (
            <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              {openGaps.slice(0, 4).map((gap) => (
                <div key={gap.id} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-900 dark:text-white">
                      {gap.skill_name}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      <span
                        className={
                          gap.gap_severity === "critical"
                            ? "font-medium text-red-700 dark:text-red-400"
                            : gap.gap_severity === "moderate"
                              ? "font-medium text-amber-700 dark:text-amber-400"
                              : "text-slate-600 dark:text-slate-300"
                        }
                      >
                        {gap.gap_severity.charAt(0).toUpperCase() + gap.gap_severity.slice(1)} Gap
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>Market demand {gap.market_demand_pct}%</span>
                    </div>
                  </div>
                  <div className="shrink-0 font-mono text-xs text-slate-700 tabular-nums dark:text-slate-300">
                    Lv {gap.current_level}/{gap.required_level}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-4 text-sm text-slate-600 dark:text-slate-300">
              All core required skills for {selectedPath.name} are at target proficiency.
            </p>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-baseline justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Next Roadmap Milestone
            </h2>
            <button
              type="button"
              onClick={() => onNavigate("roadmap")}
              className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
            >
              Open Full Roadmap
            </button>
          </div>
          {nextMilestone ? (
            <div className="mt-4 space-y-4">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Step {nextMilestone.sequence_no} ·{" "}
                  {nextMilestone.type.charAt(0).toUpperCase() + nextMilestone.type.slice(1)} ·{" "}
                  <span className="font-mono tabular-nums">{nextMilestone.estimated_hours} hrs</span>
                </div>
                <h3 className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-white">
                  {nextMilestone.title}
                </h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
                  {nextMilestone.description}
                </p>
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Closes: <span className="font-medium text-slate-800 dark:text-slate-200">{nextMilestone.target_skill}</span> · Deliverable: {nextMilestone.deliverable}
              </div>
              <div className="flex flex-wrap gap-3 pt-1">
                {nextMilestone.status !== "in_progress" && (
                  <button
                    type="button"
                    disabled={busyId === nextMilestone.id}
                    onClick={() => handleMilestoneAction(nextMilestone.id, "in_progress")}
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  >
                    Mark In Progress
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyId === nextMilestone.id}
                  onClick={() => handleMilestoneAction(nextMilestone.id, "completed")}
                  className="rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
                >
                  {busyId === nextMilestone.id ? "Updating..." : "Complete Milestone"}
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {milestones.length === 0
                  ? "No personalized roadmap generated for this path yet."
                  : "Every milestone in your current roadmap is complete."}
              </p>
              <button
                type="button"
                onClick={() => onNavigate("roadmap")}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
              >
                {milestones.length === 0 ? "Generate AI Roadmap" : "Review Roadmap"}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
