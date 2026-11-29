import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Sparkles } from "lucide-react";
import { inferSkillsFromProfile, reconcileSkill, saveSelfAssessment } from "../api.ts";
import type { SkillCategory, WorkspacePayload } from "../types.ts";
import type { NavTab } from "./OverviewView.tsx";
import { useToast } from "./ToastContext.tsx";

interface SkillsViewProps {
  workspace: WorkspacePayload;
  onWorkspaceUpdate: (w: WorkspacePayload) => void;
  onNavigate: (tab: NavTab) => void;
}

export const SkillsView: React.FC<SkillsViewProps> = ({
  workspace,
  onWorkspaceUpdate,
  onNavigate,
}) => {
  const { showToast, updateToast } = useToast();
  const [inferring, setInferring] = useState(false);
  const [savingRatings, setSavingRatings] = useState(false);
  const [reconcilingId, setReconcilingId] = useState<string | null>(null);
  const [proofUrls, setProofUrls] = useState<Record<string, string>>({});
  const [ratingsMap, setRatingsMap] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const checklistSkills: Array<{ skill_name: string; category: SkillCategory }> = React.useMemo(() => {
    const items = new Map<string, SkillCategory>();
    if (workspace.selected_path) {
      for (const req of workspace.selected_path.required_skills) {
        items.set(req.skill_name, req.category);
      }
    }
    for (const s of workspace.skills) {
      if (!items.has(s.skill_name)) items.set(s.skill_name, s.category);
    }
    return Array.from(items.entries()).map(([skill_name, category]) => ({ skill_name, category }));
  }, [workspace.selected_path, workspace.skills]);

  useEffect(() => {
    const initial: Record<string, number> = {};
    for (const item of checklistSkills) {
      const existing = workspace.skills.find(
        (s) => s.skill_name.toLowerCase() === item.skill_name.toLowerCase()
      );
      initial[item.skill_name] = existing?.self_level ?? existing?.reconciled_level ?? 0;
    }
    setRatingsMap(initial);
  }, [checklistSkills, workspace.skills]);

  const handleInfer = async () => {
    setInferring(true);
    setError(null);
    setNotice(null);
    const toastId = showToast({
      type: "loading",
      title: "Extracting skills from resume & portfolio...",
      description: "AI is reconciling demonstrated evidence against your profile.",
    });
    try {
      const res = await inferSkillsFromProfile();
      onWorkspaceUpdate(res.workspace);
      setNotice("AI extracted skills from your resume and project portfolio and updated reconciliation.");
      updateToast(toastId, {
        type: "success",
        title: "Skills extracted",
        description: `${res.workspace.skills.length} skills reconciled in your matrix.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to infer skills.";
      setError(msg);
      updateToast(toastId, {
        type: "error",
        title: "Skill extraction failed",
        description: msg,
      });
    } finally {
      setInferring(false);
    }
  };

  const handleSaveSelfRatings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRatings(true);
    setError(null);
    setNotice(null);
    const toastId = showToast({
      type: "loading",
      title: "Saving self-assessment...",
    });
    try {
      const ratings = checklistSkills.map((c) => ({
        skill_name: c.skill_name,
        category: c.category,
        self_level: ratingsMap[c.skill_name] ?? 0,
      }));
      const res = await saveSelfAssessment(ratings);
      onWorkspaceUpdate(res.workspace);
      setNotice("Self-assessment saved and reconciled against demonstrated evidence.");
      updateToast(toastId, {
        type: "success",
        title: "Self-assessment saved",
        description: "Skill matrix and gaps updated.",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save self-assessment.";
      setError(msg);
      updateToast(toastId, {
        type: "error",
        title: "Save failed",
        description: msg,
      });
    } finally {
      setSavingRatings(false);
    }
  };

  const handleReconcile = async (
    skillId: string,
    action: "attach_proof" | "accept_inferred" | "confirm_level",
    adjustedLevel?: number
  ) => {
    setReconcilingId(skillId);
    setError(null);
    setNotice(null);
    const toastId = showToast({
      type: "loading",
      title: "Updating skill reconciliation...",
    });
    try {
      const res = await reconcileSkill({
        skill_id: skillId,
        action,
        project_proof_url: proofUrls[skillId],
        adjusted_level: adjustedLevel,
      });
      onWorkspaceUpdate(res.workspace);
      setNotice("Skill reconciliation updated.");
      updateToast(toastId, {
        type: "success",
        title: "Skill reconciled",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to reconcile skill.";
      setError(msg);
      updateToast(toastId, {
        type: "error",
        title: "Reconciliation failed",
        description: msg,
      });
    } finally {
      setReconcilingId(null);
    }
  };

  const discrepancies = workspace.skills.filter((s) => s.reconciliation_status === "needs_review");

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

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            AI Skill Inference & Evidence Sync
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Resume: {workspace.student.resume_filename || (workspace.student.resume_text ? "Text Provided" : "Not uploaded")} · Portfolio:{" "}
            {workspace.student.portfolio_summary ? "Added" : "Not added"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!workspace.student.resume_text && !workspace.student.portfolio_summary && (
            <button
              type="button"
              onClick={() => onNavigate("settings")}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Add Resume & Projects in Settings
            </button>
          )}
          <button
            type="button"
            disabled={inferring}
            onClick={handleInfer}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
          >
            {inferring ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            <span>{inferring ? "Inferring Skills..." : "Extract Skills from Resume & Projects"}</span>
          </button>
        </div>
      </div>

      {discrepancies.length > 0 && (
        <section className="rounded-xl border border-amber-300 bg-amber-50/50 p-6 dark:border-amber-800/70 dark:bg-amber-950/20">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Reconciliation Review ({discrepancies.length})
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Self-reported ratings without matching resume or portfolio proof are flagged here so your gap plan stays honest.
          </p>

          <div className="mt-4 divide-y divide-amber-200 dark:divide-amber-900/50">
            {discrepancies.map((item) => (
              <div key={item.id} className="space-y-3 py-4 first:pt-1 last:pb-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {item.skill_name}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">{item.evidence}</p>
                  </div>
                  <div className="font-mono text-xs text-slate-700 tabular-nums dark:text-slate-300">
                    Self: {item.self_level ?? 0}/5 · Inferred: {item.inferred_level ?? 0}/5
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="url"
                    value={proofUrls[item.id] ?? ""}
                    onChange={(e) => setProofUrls((p) => ({ ...p, [item.id]: e.target.value }))}
                    placeholder="https://portfolio.example.edu/sample-project"
                    className="min-w-[240px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={reconcilingId === item.id || !(proofUrls[item.id] || "").trim()}
                    onClick={() => handleReconcile(item.id, "attach_proof", item.self_level ?? 3)}
                    className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    Verify with Project Link
                  </button>
                  <button
                    type="button"
                    disabled={reconcilingId === item.id}
                    onClick={() => handleReconcile(item.id, "accept_inferred", item.inferred_level ?? 1)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Adjust to Evidence ({item.inferred_level ?? 0}/5)
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleSaveSelfRatings}
          className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="border-b border-slate-100 pb-4 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Self-Assessment Checklist
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Rate 0 (None) to 5 (Advanced) across skills for {workspace.selected_path?.name || "your profile"}.
            </p>
          </div>

          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {checklistSkills.map((item) => {
              const val = ratingsMap[item.skill_name] ?? 0;
              return (
                <div key={item.skill_name} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-900 dark:text-white">
                      {item.skill_name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {item.category.charAt(0).toUpperCase() + item.category.slice(1)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {[0, 1, 2, 3, 4, 5].map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setRatingsMap((prev) => ({ ...prev, [item.skill_name]: lvl }))}
                        className={`h-7 w-7 rounded-md font-mono text-xs font-medium tabular-nums transition-colors ${
                          val === lvl
                            ? "bg-blue-700 text-white"
                            : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="submit"
            disabled={savingRatings}
            className="mt-5 w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-blue-700 dark:hover:bg-blue-800"
          >
            {savingRatings ? "Saving..." : "Save Self-Assessment & Reconcile"}
          </button>
        </form>

        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-baseline justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Reconciled Skill Matrix
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Combines self-reported input and AI-inferred signals.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("gaps")}
              className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
            >
              View Skill Gaps
            </button>
          </div>

          {workspace.skills.length > 0 ? (
            <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              {workspace.skills.map((skill) => (
                <div key={skill.id} className="py-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {skill.skill_name}
                        </span>
                        {skill.reconciliation_status === "verified" && (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {skill.reconciliation_status === "verified"
                          ? "Verified by evidence"
                          : skill.reconciliation_status === "needs_review"
                            ? "Needs evidence review"
                            : "Aligned"}
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono tabular-nums">{skill.confidence}% confidence</span>
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        Net {skill.reconciled_level}/5
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        Self {skill.self_level ?? "—"} · AI {skill.inferred_level ?? "—"}
                      </div>
                    </div>
                  </div>
                  {skill.evidence && (
                    <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">{skill.evidence}</p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-6 text-sm text-slate-500 dark:text-slate-400">
              Save your self-assessment or run AI extraction to populate your reconciled skill matrix.
            </p>
          )}
        </section>
      </div>
    </div>
  );
};
