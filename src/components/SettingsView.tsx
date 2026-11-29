import React, { useEffect, useState } from "react";
import { Download, Loader2, Moon, Sparkles, Sun, Trash2, Upload } from "lucide-react";
import {
  analyzeResumeReport,
  deleteStudentAccount,
  exportStudentData,
  updateProfileSettings,
} from "../api.ts";
import type { DashboardMode, ThemeMode, WorkspacePayload } from "../types.ts";
import { useToast } from "./ToastContext.tsx";

interface SettingsViewProps {
  workspace: WorkspacePayload;
  onWorkspaceUpdate: (w: WorkspacePayload) => void;
  onAccountDeleted: () => void;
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

export const SettingsView: React.FC<SettingsViewProps> = ({
  workspace,
  onWorkspaceUpdate,
  onAccountDeleted,
}) => {
  const { showToast, updateToast } = useToast();
  const s = workspace.student;
  const [name, setName] = useState(s.name);
  const [college, setCollege] = useState(s.college);
  const [degreeYear, setDegreeYear] = useState(s.degree_year);
  const [portfolioSummary, setPortfolioSummary] = useState(s.portfolio_summary);
  const [linkedinUrl, setLinkedinUrl] = useState(s.linkedin_url);
  const [resumeFilename, setResumeFilename] = useState(s.resume_filename);
  const [resumeText, setResumeText] = useState(s.resume_text);
  const [dashboardMode, setDashboardMode] = useState<DashboardMode>(s.dashboard_mode);
  const [theme, setTheme] = useState<ThemeMode>(s.theme);
  const [leaderboardOptIn, setLeaderboardOptIn] = useState(s.leaderboard_opt_in);

  const [saving, setSaving] = useState(false);
  const [analyzingResume, setAnalyzingResume] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setName(s.name);
    setCollege(s.college);
    setDegreeYear(s.degree_year);
    setPortfolioSummary(s.portfolio_summary);
    setLinkedinUrl(s.linkedin_url);
    setResumeFilename(s.resume_filename);
    setResumeText(s.resume_text);
    setDashboardMode(s.dashboard_mode);
    setTheme(s.theme);
    setLeaderboardOptIn(s.leaderboard_opt_in);
  }, [s]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    const toastId = showToast({
      type: "loading",
      title: "Saving profile & settings...",
    });
    try {
      const res = await updateProfileSettings({
        name,
        college,
        degree_year: degreeYear,
        portfolio_summary: portfolioSummary,
        linkedin_url: linkedinUrl,
        resume_filename: resumeFilename,
        resume_text: resumeText,
        dashboard_mode: dashboardMode,
        theme,
        leaderboard_opt_in: leaderboardOptIn,
      });
      onWorkspaceUpdate(res.workspace);
      setNotice("Settings, resume, and project portfolio saved.");
      updateToast(toastId, {
        type: "success",
        title: "Profile & settings saved",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save settings.";
      setError(msg);
      updateToast(toastId, {
        type: "error",
        title: "Could not save settings",
        description: msg,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleQuickModeSwitch = async (nextMode: DashboardMode) => {
    setDashboardMode(nextMode);
    setError(null);
    try {
      const res = await updateProfileSettings({ dashboard_mode: nextMode });
      onWorkspaceUpdate(res.workspace);
      const msg = `Switched dashboard to ${nextMode === "modern" ? "Modern" : "Classic"} Mode.`;
      setNotice(msg);
      showToast({ type: "success", title: msg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to switch mode.";
      setError(msg);
      showToast({ type: "error", title: "Mode switch failed", description: msg });
    }
  };

  const handleQuickThemeSwitch = async (nextTheme: ThemeMode) => {
    setTheme(nextTheme);
    setError(null);
    try {
      const res = await updateProfileSettings({ theme: nextTheme });
      onWorkspaceUpdate(res.workspace);
      showToast({
        type: "success",
        title: `Switched to ${nextTheme === "dark" ? "Dark" : "Light"} theme`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to switch theme.";
      setError(msg);
      showToast({ type: "error", title: "Theme switch failed", description: msg });
    }
  };

  const handleResumeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      const msg = "Resume file must be 5 MB or smaller.";
      setError(msg);
      showToast({ type: "error", title: "File too large", description: msg });
      return;
    }

    const lower = file.name.toLowerCase();
    const isPdf = file.type === "application/pdf" || lower.endsWith(".pdf");
    const mimeType = isPdf
      ? "application/pdf"
      : file.type === "text/markdown" || lower.endsWith(".md")
        ? "text/markdown"
        : "text/plain";

    setResumeFilename(file.name);
    setAnalyzingResume(true);
    setError(null);
    setNotice(null);
    const toastId = showToast({
      type: "loading",
      title: `Uploading & analyzing ${file.name}...`,
      description: "Extracting portfolio, career paths, skills, gaps, and starter roadmap.",
    });

    try {
      if (isPdf) {
        const fileBase64 = await readFileAsBase64(file);
        const res = await analyzeResumeReport({
          filename: file.name,
          mimeType,
          fileBase64,
        });
        onWorkspaceUpdate(res.workspace);
      } else {
        const text = (await file.text()).slice(0, 12000);
        setResumeText(text);
        const res = await analyzeResumeReport({
          filename: file.name,
          mimeType,
          resumeText: text,
        });
        onWorkspaceUpdate(res.workspace);
      }
      setNotice(
        `AI extracted your resume & portfolio from ${file.name} and updated your Career Paths, Skills, Gaps, and Roadmap.`
      );
      updateToast(toastId, {
        type: "success",
        title: "Resume analyzed & saved",
        description: `Workspace updated from ${file.name}.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to read uploaded resume.";
      setError(msg);
      updateToast(toastId, {
        type: "error",
        title: "Resume upload failed",
        description: msg,
      });
    } finally {
      setAnalyzingResume(false);
    }
  };

  const handleAnalyzeResumeText = async () => {
    if (!resumeText.trim()) {
      const msg = "Paste resume text or upload a file before analyzing.";
      setError(msg);
      showToast({ type: "error", title: "No resume text", description: msg });
      return;
    }
    setAnalyzingResume(true);
    setError(null);
    setNotice(null);
    const toastId = showToast({
      type: "loading",
      title: "Analyzing resume with AI...",
      description: "Updating Portfolio, Career Paths, Skills, Gaps, and Roadmap.",
    });
    try {
      const res = await analyzeResumeReport({
        filename: resumeFilename || "resume.txt",
        mimeType: "text/plain",
        resumeText: resumeText.slice(0, 12000),
      });
      onWorkspaceUpdate(res.workspace);
      setNotice("AI analyzed your resume and updated Portfolio, Career Paths, Skills, Gaps, and Roadmap.");
      updateToast(toastId, {
        type: "success",
        title: "Resume report updated",
        description: "Portfolio, career paths, skills, and roadmap are refreshed.",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to analyze resume.";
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

  const handleExport = async () => {
    setError(null);
    const toastId = showToast({
      type: "loading",
      title: "Preparing data export...",
    });
    try {
      const payload = await exportStudentData();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "pathcraft-student-data-export.json";
      anchor.click();
      URL.revokeObjectURL(url);
      updateToast(toastId, {
        type: "success",
        title: "Data exported",
        description: "Downloaded pathcraft-student-data-export.json",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not export data.";
      setError(msg);
      updateToast(toastId, {
        type: "error",
        title: "Export failed",
        description: msg,
      });
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    setError(null);
    const toastId = showToast({
      type: "loading",
      title: s.is_demo ? "Ending demo session..." : "Deleting account and data...",
    });
    try {
      await deleteStudentAccount();
      updateToast(toastId, {
        type: "success",
        title: s.is_demo ? "Demo session ended" : "Account permanently deleted",
      });
      onAccountDeleted();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not delete account.";
      setError(msg);
      updateToast(toastId, {
        type: "error",
        title: "Could not delete account",
        description: msg,
      });
      setDeleting(false);
    }
  };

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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Dashboard Presentation Mode
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Both modes use your exact same career path, skill gaps, and readiness score.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => handleQuickModeSwitch("modern")}
              className={`rounded-lg border p-4 text-left transition-colors ${
                dashboardMode === "modern"
                  ? "border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/40"
                  : "border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60"
              }`}
            >
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Modern Mode (Default)
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Visual skill-tree roadmap, daily streaks, freezes, XP, badges, and opt-in peer cohort.
              </p>
            </button>

            <button
              type="button"
              onClick={() => handleQuickModeSwitch("classic")}
              className={`rounded-lg border p-4 text-left transition-colors ${
                dashboardMode === "classic"
                  ? "border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/40"
                  : "border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60"
              }`}
            >
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Classic Mode
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Plain progress bars and a quiet milestone checklist without points, badges, or leaderboard.
              </p>
            </button>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Appearance & Peer Privacy
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Configure Light/Dark theme and peer cohort visibility.
          </p>

          <div className="mt-4 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-white">Color Theme</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Switch between Light and Dark surfaces</div>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => handleQuickThemeSwitch("light")}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                    theme === "light"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  <span>Light</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickThemeSwitch("dark")}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                    theme === "dark"
                      ? "bg-slate-900 text-white shadow-xs"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  <span>Dark</span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-white">
                  Opt-In Peer Group Leaderboard
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Only shares your readiness rank with peers on the same career path
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={leaderboardOptIn}
                onClick={async () => {
                  const next = !leaderboardOptIn;
                  setLeaderboardOptIn(next);
                  try {
                    const res = await updateProfileSettings({ leaderboard_opt_in: next });
                    onWorkspaceUpdate(res.workspace);
                    showToast({
                      type: "success",
                      title: next ? "Peer cohort comparison enabled" : "Peer cohort comparison paused",
                    });
                  } catch (err) {
                    setLeaderboardOptIn(!next);
                    showToast({
                      type: "error",
                      title: "Could not update preference",
                      description: err instanceof Error ? err.message : "Please try again.",
                    });
                  }
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  leaderboardOptIn ? "bg-blue-700" : "bg-slate-300 dark:bg-slate-700"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    leaderboardOptIn ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>
          </div>
        </section>
      </div>

      <form
        onSubmit={handleSaveProfile}
        className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="border-b border-slate-100 pb-4 dark:border-slate-800">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Student Profile, Resume & Project Portfolio
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Your resume, project descriptions, and profile links contribute directly to Profile Verification (15%) and AI skill extraction.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Full Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">College / University</label>
            <input
              type="text"
              value={college}
              onChange={(e) => setCollege(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Degree & Year</label>
            <input
              type="text"
              value={degreeYear}
              onChange={(e) => setDegreeYear(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
            LinkedIn Profile URL (Optional)
          </label>
          <input
            type="url"
            value={linkedinUrl}
            onChange={(e) => setLinkedinUrl(e.target.value)}
            placeholder="https://linkedin.com/in/your-handle"
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
            Project Portfolio & Lab Work Summary
          </label>
          <textarea
            rows={4}
            value={portfolioSummary}
            onChange={(e) => setPortfolioSummary(e.target.value)}
            placeholder="List your built projects, tools/languages used, and measurable results (e.g. 1. Crop Leaf Classifier using PyTorch & ResNet-18...)"
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              Resume Content ({resumeFilename || "Paste or upload .txt / .md / .pdf"})
            </label>
            <label
              className={`inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400 ${
                analyzingResume ? "pointer-events-none opacity-60" : ""
              }`}
            >
              {analyzingResume ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              <span>{analyzingResume ? "Reading Resume with AI..." : "Upload Resume File (.pdf / .txt / .md)"}</span>
              <input
                type="file"
                accept=".txt,.md,.pdf"
                disabled={analyzingResume}
                onChange={handleResumeUpload}
                className="hidden"
              />
            </label>
          </div>
          <textarea
            rows={5}
            value={resumeText}
            onChange={(e) => setResumeText(e.target.value)}
            placeholder="Paste your resume projects, coursework, internships, and technical skills..."
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            disabled={analyzingResume || saving || !resumeText.trim()}
            onClick={handleAnalyzeResumeText}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            {analyzingResume ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            <span>{analyzingResume ? "Analyzing Resume..." : "Analyze Resume & Build Report"}</span>
          </button>
          <button
            type="submit"
            disabled={saving || analyzingResume}
            className="rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save Profile & Settings"}
          </button>
        </div>
      </form>

      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Data Privacy & Account Controls (DPDP Act 2023)
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Right-to-access and right-to-erasure: export a copy of your profile or permanently delete your account and linked resume/portfolio records.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export My Data (JSON)</span>
          </button>

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-red-300 bg-white px-4 py-2 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900/70 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/30"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{s.is_demo ? "End Demo Session" : "Delete Account & Data"}</span>
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 dark:border-red-900 dark:bg-red-950/30">
              <span className="text-xs font-medium text-red-900 dark:text-red-200">
                {s.is_demo ? "Sign out of this demo profile?" : "Permanently delete your account and all data?"}
              </span>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteAccount}
                className="rounded-md bg-red-700 px-3 py-1 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-60"
              >
                {deleting ? "Removing..." : "Confirm"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
