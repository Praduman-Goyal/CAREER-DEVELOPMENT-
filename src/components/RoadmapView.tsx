import React, { useState } from "react";
import {
  Award,
  BookOpen,
  Briefcase,
  Check,
  Code2,
  Loader2,
  RefreshCw,
  SkipForward,
  Sparkles,
} from "lucide-react";
import { adaptRoadmap, generateRoadmap, updateMilestoneStatus } from "../api.ts";
import type { MilestoneStatus, MilestoneType, RoadmapMilestone, WorkspacePayload } from "../types.ts";
import type { NavTab } from "./OverviewView.tsx";
import { useToast } from "./ToastContext.tsx";

interface RoadmapViewProps {
  workspace: WorkspacePayload;
  onWorkspaceUpdate: (w: WorkspacePayload) => void;
  onNavigate: (tab: NavTab) => void;
}

const TYPE_META: Record<MilestoneType, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  course: { label: "Course", icon: BookOpen },
  project: { label: "Practice Project", icon: Code2 },
  certification: { label: "Certification", icon: Award },
  portfolio: { label: "Portfolio Piece", icon: Briefcase },
};

export const RoadmapView: React.FC<RoadmapViewProps> = ({
  workspace,
  onWorkspaceUpdate,
  onNavigate,
}) => {
  const { showToast, updateToast } = useToast();
  const [generating, setGenerating] = useState(false);
  const [adapting, setAdapting] = useState(false);
  const [busyMilestoneId, setBusyMilestoneId] = useState<string | null>(null);
  const [adaptReason, setAdaptReason] = useState("");
  const [showAdaptForm, setShowAdaptForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isModern = workspace.student.dashboard_mode === "modern";
  const roadmap = workspace.roadmap;

  if (!workspace.selected_path) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
          Select a Career Path First
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          Personalized roadmaps are sequenced specifically around the skill gaps of your chosen career path.
        </p>
        <button
          type="button"
          onClick={() => onNavigate("discovery")}
          className="mt-4 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
        >
          Go to Career Discovery
        </button>
      </div>
    );
  }

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    setNotice(null);
    const toastId = showToast({
      type: "loading",
      title: "Generating AI learning roadmap...",
      description: `Sequencing milestones around your open skill gaps for ${workspace.selected_path?.name ?? "your path"}.`,
    });
    try {
      const res = await generateRoadmap();
      onWorkspaceUpdate(res.workspace);
      setNotice("Generated sequenced learning roadmap tailored to your open skill gaps.");
      updateToast(toastId, {
        type: "success",
        title: "Learning roadmap ready",
        description: `${res.workspace.roadmap?.milestones.length ?? 0} milestones sequenced.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to generate roadmap.";
      setError(msg);
      updateToast(toastId, {
        type: "error",
        title: "Roadmap generation failed",
        description: msg,
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleAdapt = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdapting(true);
    setError(null);
    setNotice(null);
    const toastId = showToast({
      type: "loading",
      title: "Adapting roadmap with AI...",
      description: "Re-sequencing remaining milestones while preserving completed work.",
    });
    try {
      const res = await adaptRoadmap(
        adaptReason.trim() || "Re-sequence remaining milestones around skipped steps and current pace."
      );
      onWorkspaceUpdate(res.workspace);
      setShowAdaptForm(false);
      setAdaptReason("");
      setNotice("Roadmap adapted while preserving your completed milestones.");
      updateToast(toastId, {
        type: "success",
        title: "Roadmap adapted",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to adapt roadmap.";
      setError(msg);
      updateToast(toastId, {
        type: "error",
        title: "Roadmap adaptation failed",
        description: msg,
      });
    } finally {
      setAdapting(false);
    }
  };

  const handleStatusChange = async (milestone: RoadmapMilestone, status: MilestoneStatus) => {
    setBusyMilestoneId(milestone.id);
    setError(null);
    setNotice(null);
    try {
      const res = await updateMilestoneStatus(milestone.id, status);
      onWorkspaceUpdate(res.workspace);
      if (status === "completed") {
        setNotice(`Completed "${milestone.title}". Skill gaps and Career Readiness Score updated.`);
        showToast({
          type: "success",
          title: `Completed "${milestone.title}"`,
          description: "Skill gaps and readiness score updated.",
        });
      } else {
        showToast({
          type: "info",
          title: `Milestone marked ${status.replace("_", " ")}`,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to update milestone.";
      setError(msg);
      showToast({
        type: "error",
        title: "Milestone update failed",
        description: msg,
      });
    } finally {
      setBusyMilestoneId(null);
    }
  };

  const milestones = roadmap?.milestones ?? [];
  const completedCount = milestones.filter((m) => m.status === "completed").length;
  const skippedCount = milestones.filter((m) => m.status === "skipped").length;
  const activeTotal = Math.max(1, milestones.length - skippedCount);
  const pct = milestones.length > 0 ? Math.round((completedCount / activeTotal) * 100) : 0;

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {isModern ? "Modern Skill-Tree View" : "Classic Milestone Checklist"} · {workspace.selected_path.name}
            </div>
            <h2 className="mt-1 font-display text-lg font-semibold text-slate-900 dark:text-white">
              {roadmap ? roadmap.title : `${workspace.selected_path.name} — Learning Roadmap`}
            </h2>
            {roadmap && (
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {roadmap.adaptation_note}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {roadmap && (
              <button
                type="button"
                onClick={() => setShowAdaptForm((s) => !s)}
                disabled={adapting || generating}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Adapt Roadmap</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleGenerate}
              disabled={generating || adapting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
            >
              {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              <span>{generating ? "Building Plan..." : roadmap ? "Regenerate Plan" : "Generate AI Roadmap"}</span>
            </button>
          </div>
        </div>

        {roadmap && (
          <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600 dark:text-slate-300">
                Completion Progress · Estimated <span className="font-mono tabular-nums">{roadmap.estimated_weeks} weeks</span>
              </span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums dark:text-white">
                {completedCount}/{activeTotal} ({pct}%)
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-blue-600 transition-all duration-300"
                style={{ width: `${Math.max(2, pct)}%` }}
              />
            </div>
          </div>
        )}

        {showAdaptForm && (
          <form onSubmit={handleAdapt} className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              Why are you adjusting the roadmap? (e.g. skipped a milestone, less time this week, new skill verified)
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={adaptReason}
                onChange={(e) => setAdaptReason(e.target.value)}
                placeholder="Fell behind 1 week / want more hands-on projects"
                className="min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <button
                type="submit"
                disabled={adapting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
              >
                {adapting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                <span>{adapting ? "Adapting..." : "Re-sequence with AI"}</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {!roadmap ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            No Sequenced Roadmap Created Yet
          </h3>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
            Click Generate AI Roadmap above to create ordered course, practice project, certification, and portfolio milestones for {workspace.selected_path.name}.
          </p>
        </div>
      ) : isModern ? (
        <div className="relative space-y-4 pl-6 sm:pl-8">
          <div
            aria-hidden="true"
            className="absolute top-6 bottom-6 left-2.5 w-0.5 bg-slate-200 sm:left-3.5 dark:bg-slate-800"
          />
          {milestones.map((m) => {
            const meta = TYPE_META[m.type] || TYPE_META.project;
            const Icon = meta.icon;
            const isDone = m.status === "completed";
            const isActive = m.status === "in_progress";
            const isSkipped = m.status === "skipped";

            return (
              <div key={m.id} className="relative">
                <div
                  aria-hidden="true"
                  className={`absolute top-6 -left-6 flex h-5 w-5 items-center justify-center rounded-full border-2 sm:-left-8 ${
                    isDone
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : isActive
                        ? "border-blue-600 bg-white text-blue-700 dark:bg-slate-900 dark:text-blue-400"
                        : "border-slate-300 bg-white text-slate-400 dark:border-slate-700 dark:bg-slate-900"
                  }`}
                >
                  {isDone ? <Check className="h-3 w-3" /> : <span className="font-mono text-[10px]">{m.sequence_no}</span>}
                </div>

                <div
                  className={`rounded-xl border bg-white p-5 transition-colors dark:bg-slate-900 ${
                    isActive
                      ? "border-blue-400 dark:border-blue-700"
                      : "border-slate-200 dark:border-slate-800"
                  } ${isSkipped ? "opacity-60" : ""}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <Icon className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                        <span className="font-medium text-slate-700 dark:text-slate-200">{meta.label}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{m.estimated_hours} hrs</span>
                        <span aria-hidden="true">·</span>
                        <span>Closes {m.target_skill}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">+{50 * m.difficulty_weight} XP</span>
                      </div>
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        {m.sequence_no}. {m.title}
                      </h3>
                      <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                        {m.description}
                      </p>
                      <div className="pt-1 text-xs text-slate-500 dark:text-slate-400">
                        Deliverable: <span className="font-medium text-slate-700 dark:text-slate-200">{m.deliverable}</span> · Suggested resource: {m.resource_hint}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!isDone && (
                        <>
                          {!isActive && (
                            <button
                              type="button"
                              disabled={busyMilestoneId === m.id}
                              onClick={() => handleStatusChange(m, "in_progress")}
                              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              Start
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyMilestoneId === m.id}
                            onClick={() => handleStatusChange(m, "completed")}
                            className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
                          >
                            {busyMilestoneId === m.id ? "Saving..." : "Mark Complete"}
                          </button>
                          {!isSkipped && (
                            <button
                              type="button"
                              disabled={busyMilestoneId === m.id}
                              onClick={() => handleStatusChange(m, "skipped")}
                              title="Skip milestone"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-500 hover:text-slate-800 whitespace-nowrap dark:border-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                            >
                              <SkipForward className="h-3.5 w-3.5" />
                              <span>Skip</span>
                            </button>
                          )}
                        </>
                      )}
                      {isDone && (
                        <button
                          type="button"
                          disabled={busyMilestoneId === m.id}
                          onClick={() => handleStatusChange(m, "not_started")}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Completed</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {milestones.map((m) => {
              const isDone = m.status === "completed";
              return (
                <div key={m.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Step {m.sequence_no} · {TYPE_META[m.type]?.label || m.type} ·{" "}
                      <span className="font-mono tabular-nums">{m.estimated_hours} hrs</span> · Target: {m.target_skill}
                    </div>
                    <h3
                      className={`text-sm font-semibold ${
                        isDone ? "text-slate-400 line-through dark:text-slate-500" : "text-slate-900 dark:text-white"
                      }`}
                    >
                      {m.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {m.deliverable} · {m.resource_hint}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      aria-label={`Status for ${m.title}`}
                      value={m.status}
                      disabled={busyMilestoneId === m.id}
                      onChange={(e) => handleStatusChange(m, e.target.value as MilestoneStatus)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="not_started">Not Started</option>
                      <option value="in_progress">In Progress</option>
                      <option value="completed">Completed</option>
                      <option value="skipped">Skipped</option>
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
