import { useEffect, useState } from "react";
import {
  CheckSquare,
  Compass,
  LayoutDashboard,
  Layers,
  LogOut,
  Map as MapIcon,
  Menu,
  Settings,
  X,
} from "lucide-react";
import { checkSession, logoutStudent, updateProfileSettings } from "./api.ts";
import { AuthLanding } from "./components/AuthLanding.tsx";
import { DiscoveryView } from "./components/DiscoveryView.tsx";
import { OverviewView, type NavTab } from "./components/OverviewView.tsx";
import { RoadmapView } from "./components/RoadmapView.tsx";
import { SettingsView } from "./components/SettingsView.tsx";
import { SkillGapsView } from "./components/SkillGapsView.tsx";
import { SkillsView } from "./components/SkillsView.tsx";
import { ToastProvider, useToast } from "./components/ToastContext.tsx";
import type { WorkspacePayload } from "./types.ts";

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "discovery", label: "Career Discovery", icon: Compass },
  { id: "skills", label: "Skill Assessment", icon: CheckSquare },
  { id: "gaps", label: "Skill Gaps", icon: Layers },
  { id: "roadmap", label: "Learning Roadmap", icon: MapIcon },
  { id: "settings", label: "Settings", icon: Settings },
];

function AppContent() {
  const { showToast } = useToast();
  const [booting, setBooting] = useState(true);
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    try {
      const saved = window.localStorage.getItem("pathcraft_active_tab") as NavTab | null;
      return saved && ["overview", "discovery", "skills", "gaps", "roadmap", "settings"].includes(saved)
        ? saved
        : "overview";
    } catch {
      return "overview";
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem("pathcraft_active_tab", activeTab);
    } catch {
      // Ignore storage errors
    }
  }, [activeTab]);

  useEffect(() => {
    let cancelled = false;
    checkSession()
      .then((res) => {
        if (!cancelled && res.authenticated && res.workspace) {
          setWorkspace(res.workspace);
        }
      })
      .catch(() => {
        // Unauthenticated
      })
      .finally(() => {
        if (!cancelled) setBooting(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const isDark = workspace?.student.theme === "dark";
    document.documentElement.classList.toggle("dark", Boolean(isDark));
  }, [workspace?.student.theme]);

  const handleLogout = async () => {
    await logoutStudent();
    try {
      window.localStorage.removeItem("pathcraft_active_tab");
    } catch {
      // Ignore
    }
    setWorkspace(null);
    setActiveTab("overview");
    document.documentElement.classList.remove("dark");
    showToast({ type: "info", title: "Signed out", description: "Your workspace data remains saved for next sign-in." });
  };

  const handleToggleMode = async () => {
    if (!workspace) return;
    const nextMode = workspace.student.dashboard_mode === "modern" ? "classic" : "modern";
    try {
      const res = await updateProfileSettings({ dashboard_mode: nextMode });
      setWorkspace(res.workspace);
      showToast({
        type: "success",
        title: `Switched to ${nextMode === "modern" ? "Modern" : "Classic"} Mode`,
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Could not switch mode",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    }
  };

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500 dark:bg-slate-950 dark:text-slate-400">
        Loading Pathcraft workspace...
      </div>
    );
  }

  if (!workspace) {
    return (
      <AuthLanding
        onAuthenticated={(w) => {
          setWorkspace(w);
          setActiveTab(w.selected_path ? "overview" : "discovery");
        }}
      />
    );
  }

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];
  const reviewCount = workspace.skills.filter((s) => s.reconciliation_status === "needs_review").length;
  const openGapCount = workspace.skill_gaps.filter((g) => g.gap_severity !== "closed").length;

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap dark:text-white">
            Pathcraft
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-md p-1 text-slate-500 hover:text-slate-900 lg:hidden dark:text-slate-400 dark:hover:text-white"
            aria-label="Close navigation menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">Active Target Path</div>
          <div className="mt-1 truncate font-display text-sm font-semibold text-slate-900 dark:text-white">
            {workspace.selected_path?.name ?? "No path selected"}
          </div>
          {workspace.readiness_latest && (
            <div className="mt-1.5 flex items-center justify-between text-xs">
              <span className="text-slate-600 dark:text-slate-300">{workspace.readiness_latest.band}</span>
              <span className="font-mono font-semibold text-blue-700 tabular-nums dark:text-blue-400">
                {workspace.readiness_latest.score}/100
              </span>
            </div>
          )}
        </div>

        <nav className="space-y-1 px-3 py-4" aria-label="Workspace sections">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const countHint =
              item.id === "skills" && reviewCount > 0
                ? reviewCount
                : item.id === "gaps" && openGapCount > 0
                  ? openGapCount
                  : null;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? "bg-blue-50 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white"
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {countHint !== null && (
                  <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    {countHint}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-slate-200 p-4 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
              {workspace.student.name}
            </div>
            <div className="truncate text-xs text-slate-500 dark:text-slate-400">
              {workspace.student.college || workspace.student.email}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="flex min-h-screen">
        <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block dark:border-slate-800 dark:bg-slate-900">
          <div className="sticky top-0 h-screen">{renderSidebarContent()}</div>
        </aside>

        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-slate-950/50"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 w-72 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              {renderSidebarContent()}
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-6 py-3.5 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="truncate text-sm">
                <span className="text-slate-400 dark:text-slate-500">Pathcraft</span>
                <span className="mx-2 text-slate-300 dark:text-slate-600">/</span>
                <span className="font-display font-semibold text-slate-900 dark:text-white">
                  {activeNavMeta.label}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={handleToggleMode}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {workspace.student.dashboard_mode === "modern" ? "Modern Mode" : "Classic Mode"}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("roadmap")}
                className="rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
              >
                View Roadmap
              </button>
            </div>
          </header>

          <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
            {activeTab === "overview" && (
              <OverviewView
                workspace={workspace}
                onNavigate={setActiveTab}
                onWorkspaceUpdate={setWorkspace}
              />
            )}
            {activeTab === "discovery" && (
              <DiscoveryView
                workspace={workspace}
                onWorkspaceUpdate={setWorkspace}
                onNavigate={setActiveTab}
              />
            )}
            {activeTab === "skills" && (
              <SkillsView
                workspace={workspace}
                onWorkspaceUpdate={setWorkspace}
                onNavigate={setActiveTab}
              />
            )}
            {activeTab === "gaps" && (
              <SkillGapsView workspace={workspace} onNavigate={setActiveTab} />
            )}
            {activeTab === "roadmap" && (
              <RoadmapView
                workspace={workspace}
                onWorkspaceUpdate={setWorkspace}
                onNavigate={setActiveTab}
              />
            )}
            {activeTab === "settings" && (
              <SettingsView
                workspace={workspace}
                onWorkspaceUpdate={setWorkspace}
                onAccountDeleted={() => {
                  try {
                    window.localStorage.removeItem("pathcraft_active_tab");
                  } catch {
                    // Ignore
                  }
                  setWorkspace(null);
                  setActiveTab("overview");
                  document.documentElement.classList.remove("dark");
                  showToast({
                    type: "info",
                    title: "Account deleted",
                    description: "Your Pathcraft profile and workspace records have been removed.",
                  });
                }}
              />
            )}
          </main>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppContent />
    </ToastProvider>
  );
}

