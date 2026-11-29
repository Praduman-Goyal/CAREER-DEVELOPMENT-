import React, { useState } from "react";
import { ArrowRight, Check, Compass, Eye, EyeOff, GitBranch, Layers, Target } from "lucide-react";
import { loginDemoProfile, loginStudent, registerStudent } from "../api.ts";
import type { WorkspacePayload } from "../types.ts";
import { useToast } from "./ToastContext.tsx";

interface AuthLandingProps {
  onAuthenticated: (workspace: WorkspacePayload) => void;
}

export const AuthLanding: React.FC<AuthLandingProps> = ({ onAuthenticated }) => {
  const { showToast, updateToast } = useToast();
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [college, setCollege] = useState("");
  const [degreeYear, setDegreeYear] = useState("");
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [alreadyRegisteredHint, setAlreadyRegisteredHint] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setAlreadyRegisteredHint(false);

    const trimmedEmail = email.trim().toLowerCase();
    const trimmedName = name.trim();

    if (authMode === "register" && !trimmedName) {
      setError("Please enter your full name.");
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError("Please enter a valid student email address.");
      return;
    }
    if (!password || password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    setLoading("form");
    const toastId = showToast({
      type: "loading",
      title: authMode === "register" ? "Creating your Pathcraft account..." : "Signing in to your workspace...",
    });

    try {
      if (authMode === "register") {
        const res = await registerStudent({
          name: trimmedName,
          email: trimmedEmail,
          password,
          college: college.trim(),
          degree_year: degreeYear.trim(),
        });
        updateToast(toastId, {
          type: "success",
          title: `Account created! Welcome, ${res.workspace.student.name}`,
          description: "Upload your resume in Career Discovery to build your full career report.",
        });
        onAuthenticated(res.workspace);
      } else {
        const res = await loginStudent({ email: trimmedEmail, password });
        updateToast(toastId, {
          type: "success",
          title: `Welcome back, ${res.workspace.student.name}`,
        });
        onAuthenticated(res.workspace);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Authentication failed.";
      setError(message);
      if (authMode === "register" && message.toLowerCase().includes("already exists")) {
        setAlreadyRegisteredHint(true);
      }
      updateToast(toastId, {
        type: "error",
        title: authMode === "register" ? "Could not create account" : "Sign-in failed",
        description: message,
      });
    } finally {
      setLoading(null);
    }
  };

  const handleDemo = async (profile: "aarav" | "priya") => {
    setError(null);
    setAlreadyRegisteredHint(false);
    setLoading(profile);
    const toastId = showToast({
      type: "loading",
      title: "Loading sample student profile...",
    });
    try {
      const res = await loginDemoProfile(profile);
      updateToast(toastId, {
        type: "success",
        title: `Opened ${res.workspace.student.name}'s workspace`,
      });
      onAuthenticated(res.workspace);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to load demo profile.";
      setError(message);
      updateToast(toastId, {
        type: "error",
        title: "Demo launch failed",
        description: message,
      });
    } finally {
      setLoading(null);
    }
  };

  const loopSteps = [
    {
      step: "01. Career Path Discovery",
      detail: "Combines your interest intake with your resume and project portfolio to explain 3–5 fitting roles.",
      icon: Compass,
    },
    {
      step: "02. Skill Reconciliation",
      detail: "Compares self-reported ratings against AI-inferred evidence so blind spots surface honestly.",
      icon: GitBranch,
    },
    {
      step: "03. Market Skill Gap",
      detail: "Ranks missing or weak skills against industry role requirements for your chosen career path.",
      icon: Layers,
    },
    {
      step: "04. Sequenced Roadmap & Readiness Score",
      detail: "Turns gaps into course, project, and portfolio milestones tracked by a 0–100 composite score.",
      icon: Target,
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-8 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-white">
          Pathcraft
        </span>
        <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex dark:text-slate-300">
          <a href="#loop" className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0 dark:hover:text-white">
            How It Works
          </a>
          <a href="#formula" className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0 dark:hover:text-white">
            Readiness Formula
          </a>
          <a href="#demos" className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0 dark:hover:text-white">
            Sample Profiles
          </a>
        </nav>
        <button
          type="button"
          onClick={() => handleDemo("aarav")}
          disabled={loading !== null}
          className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          {loading === "aarav" ? "Loading..." : "Launch Demo Profile"}
        </button>
      </header>

      <main className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-6 pt-10 pb-12 lg:grid-cols-12 lg:items-start lg:pt-14 lg:pb-16">
        <div className="space-y-8 lg:col-span-7">
          <div className="space-y-4">
            <h1 className="font-display max-w-2xl text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl lg:text-5xl dark:text-white" style={{ textWrap: "balance" }}>
              From uncertain interests to a verified career plan.
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-300">
              Generic course platforms recommend content, not direction. Pathcraft reconciles your resume, project portfolio, and self-assessment to identify what roles require and build a sequenced roadmap to close the gap.
            </p>
          </div>

          <div id="loop" className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {loopSteps.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.step} className="flex items-start gap-4 p-5">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-400">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      {item.step}
                    </h2>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{item.detail}</p>
                  </div>
                </div>
              );
            })}
          </div>

          <div id="formula" className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Career Readiness Score Basis
              </h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                0–100 Composite Metric
              </span>
            </div>
            <p className="mt-2 font-mono text-xs text-slate-700 tabular-nums dark:text-slate-300">
              Score = 0.35 × SkillGapClosure + 0.30 × RoadmapProgress + 0.20 × MarketFit + 0.15 × ProfileVerification
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
                <div className="font-mono font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">80–100</div>
                <div className="mt-0.5 text-slate-600 dark:text-slate-300">Job Ready</div>
              </div>
              <div className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
                <div className="font-mono font-semibold text-blue-700 tabular-nums dark:text-blue-400">60–79</div>
                <div className="mt-0.5 text-slate-600 dark:text-slate-300">Near Ready</div>
              </div>
              <div className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
                <div className="font-mono font-semibold text-amber-700 tabular-nums dark:text-amber-400">40–59</div>
                <div className="mt-0.5 text-slate-600 dark:text-slate-300">Developing</div>
              </div>
              <div className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
                <div className="font-mono font-semibold text-slate-700 tabular-nums dark:text-slate-300">&lt; 40</div>
                <div className="mt-0.5 text-slate-600 dark:text-slate-300">Just Starting</div>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setAuthMode("login");
                  setError(null);
                  setAlreadyRegisteredHint(false);
                }}
                className={`flex-1 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  authMode === "login"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                }`}
              >
                Student Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode("register");
                  setError(null);
                  setAlreadyRegisteredHint(false);
                }}
                className={`flex-1 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  authMode === "register"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                }`}
              >
                Create Account
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                <div>{error}</div>
                {alreadyRegisteredHint && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("login");
                      setError(null);
                      setAlreadyRegisteredHint(false);
                    }}
                    className="mt-1.5 text-xs font-semibold text-blue-700 underline hover:text-blue-800 dark:text-blue-400"
                  >
                    Switch to Student Sign In with this email
                  </button>
                )}
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
              {authMode === "register" && (
                <div>
                  <label htmlFor="auth-name" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                    Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Riya Deshmukh"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                  Student Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@university.edu"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                  Password
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="auth-password"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={6}
                    autoComplete={authMode === "register" ? "new-password" : "current-password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-10 pl-3.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {authMode === "register" && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="auth-college" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                      College / Institute
                    </label>
                    <input
                      id="auth-college"
                      type="text"
                      autoComplete="organization"
                      value={college}
                      onChange={(e) => setCollege(e.target.value)}
                      placeholder="e.g. NIT Surathkal"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-degree" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                      Degree & Year
                    </label>
                    <input
                      id="auth-degree"
                      type="text"
                      value={degreeYear}
                      onChange={(e) => setDegreeYear(e.target.value)}
                      placeholder="B.Tech CSE · 3rd Year"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading !== null}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
              >
                <span>
                  {loading === "form"
                    ? authMode === "register"
                      ? "Creating account..."
                      : "Signing in..."
                    : authMode === "register"
                      ? "Create Student Account"
                      : "Sign In to Workspace"}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>

          <div id="demos" className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              End-to-End Realistic Student Profiles
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Inspect the full discovery, skill reconciliation, gap, and roadmap loop immediately.
            </p>

            <div className="mt-4 space-y-3">
              <button
                type="button"
                onClick={() => handleDemo("aarav")}
                disabled={loading !== null}
                className="flex w-full items-center justify-between gap-4 rounded-lg border border-slate-200 p-3.5 text-left transition-colors hover:border-blue-400 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-800 dark:hover:border-blue-600 dark:hover:bg-slate-800/60"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    Aarav Sharma · Machine Learning Engineer
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    NIT Trichy · Modern Mode · Readiness 64 (Near Ready) · SQL discrepancy ready to reconcile
                  </div>
                </div>
                <span className="shrink-0 text-xs font-medium text-blue-700 dark:text-blue-400">
                  {loading === "aarav" ? "Loading..." : "Open"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleDemo("priya")}
                disabled={loading !== null}
                className="flex w-full items-center justify-between gap-4 rounded-lg border border-slate-200 p-3.5 text-left transition-colors hover:border-blue-400 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-800 dark:hover:border-blue-600 dark:hover:bg-slate-800/60"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    Priya Nair · Full-Stack Cloud Engineer
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    COEP Pune · Classic Mode · Readiness 52 (Developing) · ECE-to-Cloud transition
                  </div>
                </div>
                <span className="shrink-0 text-xs font-medium text-blue-700 dark:text-blue-400">
                  {loading === "priya" ? "Loading..." : "Open"}
                </span>
              </button>
            </div>

            <div className="mt-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>Zero admin layer · Single student user · DPDP Act 2023 data erasure in Settings</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
