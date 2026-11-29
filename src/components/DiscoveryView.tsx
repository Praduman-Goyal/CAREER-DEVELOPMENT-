import React, { useState } from "react";
import { Check, Compass, FileText, GitCompare, Loader2, Sparkles, Upload } from "lucide-react";
import { analyzeResumeReport, runCareerDiscovery, selectCareerPath } from "../api.ts";
import type { IntakeAnswers, WorkspacePayload } from "../types.ts";
import type { NavTab } from "./OverviewView.tsx";
import { useToast } from "./ToastContext.tsx";

interface DiscoveryViewProps {
  workspace: WorkspacePayload;
  onWorkspaceUpdate: (w: WorkspacePayload) => void;
  onNavigate: (tab: NavTab) => void;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read the selected file."));
    reader.readAsDataURL(file);
  });
}

function resolveResumeMime(file: File): "application/pdf" | "text/markdown" | "text/plain" {
  const lower = file.name.toLowerCase();
  if (file.type === "application/pdf" || lower.endsWith(".pdf")) return "application/pdf";
  if (file.type === "text/markdown" || lower.endsWith(".md")) return "text/markdown";
  return "text/plain";
}

export const DiscoveryView: React.FC<DiscoveryViewProps> = ({
  workspace,
  onWorkspaceUpdate,
  onNavigate,
}) => {
  const { showToast, updateToast } = useToast();
  const existingIntake = workspace.student.intake;
  const [excites, setExcites] = useState(
    existingIntake?.excites ??
      "Building practical software or data tools that solve real user problems and show measurable impact."
  );
  const [workStyle, setWorkStyle] = useState(
    existingIntake?.work_style ?? "Hands-on prototyping, experimenting with code, and iterating quickly."
  );
  const [strengths, setStrengths] = useState(
    existingIntake?.strengths ?? "Analytical problem solving, structured debugging, quick self-learning."
  );
  const [domainInterest, setDomainInterest] = useState(
    existingIntake?.domain_interest ?? "Applied AI, Cloud Systems, or Product Engineering"
  );
  const [weeklyHours, setWeeklyHours] = useState<number>(existingIntake?.weekly_hours ?? 10);
  const [goalTimeline, setGoalTimeline] = useState(
    existingIntake?.goal_timeline ?? "Internship / Placement Ready in 10 weeks"
  );

  const [pastedResume, setPastedResume] = useState("");
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [analyzingResume, setAnalyzingResume] = useState(false);

  const [runningAi, setRunningAi] = useState(false);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<[string, string] | null>(() => {
    if (workspace.student.selected_path_id && workspace.student.compare_path_id) {
      return [workspace.student.selected_path_id, workspace.student.compare_path_id];
    }
    return null;
  });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleResumeFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      const msg = "Resume file must be 5 MB or smaller.";
      setError(msg);
      showToast({ type: "error", title: "File too large", description: msg });
      return;
    }

    const mimeType = resolveResumeMime(file);
    setAnalyzingResume(true);
    setError(null);
    setNotice(null);
    const toastId = showToast({
      type: "loading",
      title: `Uploading & analyzing ${file.name}...`,
      description: "Gemini AI is building your portfolio, career paths, skills, and starter roadmap.",
    });

    try {
      if (mimeType === "application/pdf") {
        const fileBase64 = await readFileAsBase64(file);
        const res = await analyzeResumeReport({
          filename: file.name,
          mimeType,
          fileBase64,
        });
        onWorkspaceUpdate(res.workspace);
      } else {
        const text = (await file.text()).slice(0, 12000);
        if (!text.trim()) {
          throw new Error("The uploaded file appears empty.");
        }
        const res = await analyzeResumeReport({
          filename: file.name,
          mimeType,
          resumeText: text,
        });
        onWorkspaceUpdate(res.workspace);
      }
      const successMsg = `AI analyzed ${file.name} and generated your project portfolio, recommended career paths, inferred skills, gaps, and starter roadmap.`;
      setNotice(successMsg);
      updateToast(toastId, {
        type: "success",
        title: "Resume report ready",
        description: `Portfolio, fitting career paths, skills, and roadmap updated from ${file.name}.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not analyze the uploaded resume.";
      setError(msg);
      updateToast(toastId, {
        type: "error",
        title: "Resume analysis failed",
        description: msg,
      });
    } finally {
      setAnalyzingResume(false);
    }
  };

  const handleAnalyzeExistingOrPastedResume = async () => {
    const textToAnalyze = (showPasteBox && pastedResume.trim()) ? pastedResume.trim() : workspace.student.resume_text;
    if (!textToAnalyze?.trim()) {
      const msg = "Upload a PDF/TXT resume file or paste your resume text first.";
      setError(msg);
      showToast({ type: "error", title: "No resume content", description: msg });
      return;
    }
    setAnalyzingResume(true);
    setError(null);
    setNotice(null);
    const toastId = showToast({
      type: "loading",
      title: "Reading resume & building career report...",
      description: "Extracting project portfolio, career paths, skills, and starter roadmap.",
    });
    try {
      const res = await analyzeResumeReport({
        filename: workspace.student.resume_filename || "resume.txt",
        mimeType: "text/plain",
        resumeText: textToAnalyze.slice(0, 12000),
      });
      onWorkspaceUpdate(res.workspace);
      setShowPasteBox(false);
      setPastedResume("");
      const successMsg =
        "AI read your resume and built your project portfolio summary, fitting career paths, skill inventory, and roadmap.";
      setNotice(successMsg);
      updateToast(toastId, {
        type: "success",
        title: "Career report updated",
        description: "Portfolio summary, fitting paths, skills, and roadmap are ready.",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Resume analysis failed.";
      setError(msg);
      updateToast(toastId, {
        type: "error",
        title: "Resume analysis failed",
        description: msg,
      });
    } finally {
      setAnalyzingResume(false);
    }
  };

  const handleRunDiscovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunningAi(true);
    setError(null);
    setNotice(null);
    const toastId = showToast({
      type: "loading",
      title: "Processing Career Discovery report...",
      description: "Matching your interests, resume, and portfolio against career paths.",
    });
    try {
      const payload: IntakeAnswers = {
        excites,
        work_style: workStyle,
        strengths,
        domain_interest: domainInterest,
        weekly_hours: Number(weeklyHours) || 10,
        goal_timeline: goalTimeline,
      };
      const res = await runCareerDiscovery(payload);
      onWorkspaceUpdate(res.workspace);
      setNotice("Career Discovery updated based on your intake, resume, and project portfolio.");
      updateToast(toastId, {
        type: "success",
        title: "Career paths discovered",
        description: `${res.workspace.suggestions.length} recommended paths generated.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "AI Career Discovery failed.";
      setError(msg);
      updateToast(toastId, {
        type: "error",
        title: "Career Discovery failed",
        description: msg,
      });
    } finally {
      setRunningAi(false);
    }
  };

  const handleSelectPath = async (pathId: string) => {
    setSelectingId(pathId);
    setError(null);
    const toastId = showToast({
      type: "loading",
      title: "Updating target career path...",
    });
    try {
      const compareOther =
        compareIds && compareIds.includes(pathId)
          ? compareIds.find((id) => id !== pathId) ?? null
          : workspace.student.compare_path_id;
      const res = await selectCareerPath(pathId, compareOther);
      onWorkspaceUpdate(res.workspace);
      setNotice("Target career path updated. Skill gaps and readiness score now reflect this path.");
      updateToast(toastId, {
        type: "success",
        title: `Selected ${res.workspace.selected_path?.name || "career path"}`,
        description: "Skill gaps and readiness score recalculated.",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not select career path.";
      setError(msg);
      updateToast(toastId, {
        type: "error",
        title: "Could not update path",
        description: msg,
      });
    } finally {
      setSelectingId(null);
    }
  };

  const toggleCompareCandidate = (pathId: string) => {
    if (!compareIds) {
      const fallbackSecond =
        workspace.suggestions.find((s) => s.suggested_path_id !== pathId)?.suggested_path_id || pathId;
      setCompareIds([pathId, fallbackSecond]);
      return;
    }
    if (compareIds[0] === pathId || compareIds[1] === pathId) {
      setCompareIds(null);
      return;
    }
    setCompareIds([compareIds[0], pathId]);
  };

  const leftCompare = compareIds ? workspace.all_paths.find((p) => p.id === compareIds[0]) : null;
  const rightCompare = compareIds ? workspace.all_paths.find((p) => p.id === compareIds[1]) : null;

  const hasResume = Boolean(workspace.student.resume_text?.trim());
  const hasPortfolio = Boolean(workspace.student.portfolio_summary?.trim());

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

      {/* Resume Upload & Full AI Report Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              AI Resume Reader & Career Report Builder
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Upload your PDF or text resume once. AI reads your projects, coursework, and experience to populate your Project Portfolio, match fitting career paths, infer skills, identify gaps, and build a starter roadmap.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              className={`inline-flex cursor-pointer items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap ${
                analyzingResume ? "pointer-events-none opacity-60" : ""
              }`}
            >
              {analyzingResume ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              <span>{analyzingResume ? "Reading Resume & Building Report..." : "Upload Resume (PDF / TXT)"}</span>
              <input
                type="file"
                accept=".pdf,.txt,.md"
                disabled={analyzingResume}
                onChange={handleResumeFileUpload}
                className="hidden"
              />
            </label>

            {hasResume && (
              <button
                type="button"
                disabled={analyzingResume}
                onClick={handleAnalyzeExistingOrPastedResume}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Re-Analyze Saved Resume</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowPasteBox((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>{showPasteBox ? "Hide Paste Box" : "Paste Resume Text"}</span>
            </button>
          </div>
        </div>

        {showPasteBox && (
          <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <textarea
              rows={5}
              value={pastedResume}
              onChange={(e) => setPastedResume(e.target.value)}
              placeholder="Paste your full resume content here (projects, internships, skills, coursework)..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={analyzingResume || !pastedResume.trim()}
                onClick={handleAnalyzeExistingOrPastedResume}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {analyzingResume ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                <span>{analyzingResume ? "Analyzing..." : "Analyze Pasted Resume & Build Report"}</span>
              </button>
            </div>
          </div>
        )}

        {(hasResume || hasPortfolio) && (
          <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 md:grid-cols-2 dark:border-slate-800">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  Extracted Project Portfolio
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {hasPortfolio ? "Populated" : "Not extracted yet"}
                </span>
              </div>
              <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {hasPortfolio
                  ? workspace.student.portfolio_summary
                  : "Upload or re-analyze your resume above so AI can extract your built projects and measurable outcomes here."}
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  Resume On File {workspace.student.resume_filename ? `· ${workspace.student.resume_filename}` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate("settings")}
                  className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                >
                  Edit in Settings
                </button>
              </div>
              <p className="mt-2 line-clamp-5 whitespace-pre-line text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {workspace.student.resume_text}
              </p>
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleRunDiscovery}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="border-b border-slate-100 pb-4 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Interest & Signal Intake
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Fine-tune your personal interests and weekly hours alongside your resume and portfolio.
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950">
            <span className="text-slate-600 dark:text-slate-300">
              Evidence:{" "}
              <span className="font-medium text-slate-900 dark:text-white">
                {hasResume ? "Resume added" : "No resume yet"} ·{" "}
                {hasPortfolio ? "Portfolio extracted" : "No portfolio yet"}
              </span>
            </span>
            <button
              type="button"
              onClick={() => onNavigate("settings")}
              className="shrink-0 font-medium text-blue-700 hover:underline dark:text-blue-400"
            >
              Edit in Settings
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              What problems or projects genuinely excite you?
            </label>
            <textarea
              rows={2}
              required
              value={excites}
              onChange={(e) => setExcites(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              Preferred work style
            </label>
            <input
              type="text"
              required
              value={workStyle}
              onChange={(e) => setWorkStyle(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              Your strongest natural capabilities
            </label>
            <input
              type="text"
              required
              value={strengths}
              onChange={(e) => setStrengths(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                Domain curiosity
              </label>
              <input
                type="text"
                value={domainInterest}
                onChange={(e) => setDomainInterest(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                Weekly study hours
              </label>
              <input
                type="number"
                min={2}
                max={45}
                value={weeklyHours}
                onChange={(e) => setWeeklyHours(Number(e.target.value))}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              Target readiness timeline
            </label>
            <input
              type="text"
              value={goalTimeline}
              onChange={(e) => setGoalTimeline(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <button
            type="submit"
            disabled={runningAi || analyzingResume}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
          >
            {runningAi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            <span>{runningAi ? "Analyzing Signals with AI..." : "Discover Fitting Career Paths"}</span>
          </button>
        </form>

        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Recommended Career Paths
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Select one primary path (or compare two) to scope your skill gaps and roadmap.
                </p>
              </div>
              {workspace.selected_path && (
                <button
                  type="button"
                  onClick={() => onNavigate("skills")}
                  className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                >
                  Next: Skill Assessment
                </button>
              )}
            </div>

            {workspace.suggestions.length > 0 ? (
              <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
                {workspace.suggestions.map((s) => {
                  const isSelected = workspace.student.selected_path_id === s.suggested_path_id;
                  const isCompared = compareIds?.includes(s.suggested_path_id) ?? false;
                  return (
                    <div key={s.id} className="py-5 first:pt-1 last:pb-1">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            Rank #{s.rank} · <span className="font-mono font-semibold text-blue-700 tabular-nums dark:text-blue-400">{s.match_score}% Fit</span> · {s.demand_level} Demand · {s.salary_range}
                          </div>
                          <h3 className="mt-1 font-display text-lg font-semibold text-slate-900 dark:text-white">
                            {s.path_name}
                          </h3>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleCompareCandidate(s.suggested_path_id)}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                              isCompared
                                ? "border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300"
                                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            }`}
                          >
                            <GitCompare className="h-3.5 w-3.5" />
                            <span>{isCompared ? "Comparing" : "Compare"}</span>
                          </button>
                          <button
                            type="button"
                            disabled={selectingId === s.suggested_path_id || isSelected}
                            onClick={() => handleSelectPath(s.suggested_path_id)}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                              isSelected
                                ? "bg-emerald-700 text-white"
                                : "bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-60"
                            }`}
                          >
                            {isSelected && <Check className="h-3.5 w-3.5" />}
                            <span>
                              {selectingId === s.suggested_path_id
                                ? "Selecting..."
                                : isSelected
                                  ? "Selected Path"
                                  : "Select Path"}
                            </span>
                          </button>
                        </div>
                      </div>

                      <p className="mt-2.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                        {s.reasoning}
                      </p>

                      {s.fit_signals.length > 0 && (
                        <div className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
                          Signals: {s.fit_signals.join(" · ")}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="py-10 text-center">
                <Compass className="mx-auto h-8 w-8 text-slate-400" />
                <h3 className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-white">
                  No AI Career Suggestions Yet
                </h3>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Upload your resume above or submit the intake form on the left to generate tailored career paths.
                </p>
              </div>
            )}
          </div>

          {leftCompare && rightCompare && leftCompare.id !== rightCompare.id && (
            <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Side-by-Side Path Comparison
                </h3>
                <button
                  type="button"
                  onClick={() => setCompareIds(null)}
                  className="text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                >
                  Close Comparison
                </button>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-6 sm:grid-cols-2">
                {[leftCompare, rightCompare].map((pathItem) => (
                  <div key={pathItem.id} className="space-y-3">
                    <div>
                      <div className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        {pathItem.name}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {pathItem.demand_level} Demand · {pathItem.salary_range}
                      </div>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {pathItem.summary}
                    </p>
                    <div>
                      <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
                        Core Required Skills
                      </div>
                      <ul className="mt-1.5 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                        {pathItem.required_skills.map((rs) => (
                          <li key={rs.skill_name} className="flex items-center justify-between gap-2">
                            <span className="truncate">{rs.skill_name}</span>
                            <span className="shrink-0 font-mono text-slate-500 tabular-nums">
                              Lv {rs.target_level}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSelectPath(pathItem.id)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Commit to {pathItem.name}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
