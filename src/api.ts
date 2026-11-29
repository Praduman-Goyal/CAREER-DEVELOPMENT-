import type {
  DashboardMode,
  IntakeAnswers,
  MilestoneStatus,
  SkillCategory,
  ThemeMode,
  WorkspacePayload,
} from "./types.ts";

const TOKEN_STORAGE_KEY = "pathcraft_session_token";

function readStoredToken(): string | null {
  try {
    if (typeof window === "undefined") return null;
    return (
      window.localStorage.getItem(TOKEN_STORAGE_KEY) ||
      window.sessionStorage.getItem(TOKEN_STORAGE_KEY)
    );
  } catch {
    return null;
  }
}

let memoryToken: string | null = readStoredToken();

export function setMemoryToken(token: string | null): void {
  memoryToken = token;
  try {
    if (typeof window !== "undefined") {
      if (token) {
        window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
        window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      } else {
        window.localStorage.removeItem(TOKEN_STORAGE_KEY);
        window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      }
    }
  } catch {
    // Ignore storage access errors
  }
}

async function apiRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Content-Type", "application/json");
  headers.set("X-Requested-With", "Pathcraft-SPA");
  if (memoryToken) {
    headers.set("Authorization", `Bearer ${memoryToken}`);
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: "include",
  });

  const rawText = await res.text();
  let data = {} as T & { error?: string };
  if (rawText) {
    try {
      data = JSON.parse(rawText) as T & { error?: string };
    } catch {
      if (!res.ok) {
        throw new Error(`Server returned ${res.status}. Please try again.`);
      }
    }
  }
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export async function checkSession(): Promise<{
  authenticated: boolean;
  token?: string;
  workspace?: WorkspacePayload;
}> {
  const runCheck = () =>
    apiRequest<{
      authenticated: boolean;
      token?: string;
      workspace?: WorkspacePayload;
    }>("/api/auth/me", { method: "GET" });

  try {
    const res = await runCheck();
    if (!res.authenticated) {
      setMemoryToken(null);
    } else if (res.token) {
      setMemoryToken(res.token);
    }
    return res;
  } catch {
    await new Promise((r) => setTimeout(r, 400));
    const retryRes = await runCheck();
    if (!retryRes.authenticated) {
      setMemoryToken(null);
    } else if (retryRes.token) {
      setMemoryToken(retryRes.token);
    }
    return retryRes;
  }
}

export async function registerStudent(payload: {
  name: string;
  email: string;
  password: string;
  college?: string;
  degree_year?: string;
}): Promise<{ token: string; workspace: WorkspacePayload }> {
  const res = await apiRequest<{ token: string; workspace: WorkspacePayload }>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setMemoryToken(res.token);
  return res;
}

export async function loginStudent(payload: {
  email: string;
  password: string;
}): Promise<{ token: string; workspace: WorkspacePayload }> {
  const res = await apiRequest<{ token: string; workspace: WorkspacePayload }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setMemoryToken(res.token);
  return res;
}

export async function loginDemoProfile(
  profile: "aarav" | "priya"
): Promise<{ token: string; workspace: WorkspacePayload }> {
  const res = await apiRequest<{ token: string; workspace: WorkspacePayload }>("/api/auth/demo", {
    method: "POST",
    body: JSON.stringify({ profile }),
  });
  setMemoryToken(res.token);
  return res;
}

export async function logoutStudent(): Promise<void> {
  try {
    await apiRequest("/api/auth/logout", { method: "POST" });
  } finally {
    setMemoryToken(null);
  }
}

export async function updateProfileSettings(payload: Partial<{
  name: string;
  college: string;
  degree_year: string;
  portfolio_summary: string;
  linkedin_url: string;
  resume_filename: string;
  resume_text: string;
  dashboard_mode: DashboardMode;
  theme: ThemeMode;
  leaderboard_opt_in: boolean;
}>): Promise<{ workspace: WorkspacePayload }> {
  return apiRequest("/api/profile/settings", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function runCareerDiscovery(intake: IntakeAnswers): Promise<{ workspace: WorkspacePayload }> {
  return apiRequest("/api/ai/career-discovery", {
    method: "POST",
    body: JSON.stringify(intake),
  });
}

export async function analyzeResumeReport(payload: {
  filename?: string;
  mimeType?: string;
  fileBase64?: string;
  resumeText?: string;
}): Promise<{ workspace: WorkspacePayload }> {
  return apiRequest("/api/ai/analyze-resume", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function selectCareerPath(
  selected_path_id: string,
  compare_path_id?: string | null
): Promise<{ workspace: WorkspacePayload }> {
  return apiRequest("/api/career/select", {
    method: "POST",
    body: JSON.stringify({ selected_path_id, compare_path_id }),
  });
}

export async function inferSkillsFromProfile(): Promise<{ workspace: WorkspacePayload }> {
  return apiRequest("/api/ai/infer-skills", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function saveSelfAssessment(
  ratings: Array<{ skill_name: string; category: SkillCategory; self_level: number }>
): Promise<{ workspace: WorkspacePayload }> {
  return apiRequest("/api/skills/self-assess", {
    method: "POST",
    body: JSON.stringify({ ratings }),
  });
}

export async function reconcileSkill(payload: {
  skill_id: string;
  action: "attach_proof" | "accept_inferred" | "confirm_level";
  project_proof_url?: string;
  adjusted_level?: number;
}): Promise<{ workspace: WorkspacePayload }> {
  return apiRequest("/api/skills/reconcile", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function generateRoadmap(): Promise<{ workspace: WorkspacePayload }> {
  return apiRequest("/api/ai/generate-roadmap", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function adaptRoadmap(reason: string): Promise<{ workspace: WorkspacePayload }> {
  return apiRequest("/api/ai/adapt-roadmap", {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export async function updateMilestoneStatus(
  milestoneId: string,
  status: MilestoneStatus
): Promise<{ workspace: WorkspacePayload }> {
  return apiRequest(`/api/roadmap/milestones/${encodeURIComponent(milestoneId)}`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export async function useStreakFreeze(): Promise<{ workspace: WorkspacePayload }> {
  return apiRequest("/api/engagement/use-freeze", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function exportStudentData(): Promise<WorkspacePayload> {
  return apiRequest("/api/account/export", { method: "GET" });
}

export async function deleteStudentAccount(): Promise<{ ok: boolean; message: string }> {
  const res = await apiRequest<{ ok: boolean; message: string }>("/api/account", {
    method: "DELETE",
  });
  setMemoryToken(null);
  return res;
}
