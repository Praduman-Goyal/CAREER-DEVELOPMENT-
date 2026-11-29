import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { createServer as createViteServer } from "vite";
import { db, ensureSkillCatalogEntry, hashPassword, hashToken, initDatabase, verifyPassword } from "./server/db.ts";
import {
  analyzeResumeAndBuildReport,
  generateCareerDiscovery,
  generatePersonalizedRoadmap,
  inferSkillsFromEvidence,
  type DiscoveryRecommendation,
  type InferredSkillResult,
} from "./server/gemini.ts";
import { getMarketDemandForPath } from "./server/market.ts";
import { awardEngagementActivity, getCareerPathById, recalculateReadiness, syncSkillGapsForStudent } from "./server/scoring.ts";
import type {
  CareerPath,
  CareerSuggestion,
  EngagementLog,
  IntakeAnswers,
  MilestoneStatus,
  PeerEntry,
  ReadinessSnapshot,
  RequiredSkillSpec,
  Roadmap,
  RoadmapMilestone,
  SkillCategory,
  SkillGap,
  StudentProfile,
  StudentSkill,
  WorkspacePayload,
} from "./src/types.ts";

initDatabase();

const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "8mb" }));

const SESSION_COOKIE_NAME = "pathcraft_session";
const SESSION_TTL_DAYS = 365;

function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  const maxAge = SESSION_TTL_DAYS * 24 * 60 * 60;
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    "Path=/",
    `Max-Age=${maxAge}`,
    "HttpOnly",
  ];
  if (isHttps) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  const parts = [`${SESSION_COOKIE_NAME}=`, "Path=/", "Max-Age=0", "HttpOnly"];
  if (isHttps) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

function createSessionForStudent(req: Request, res: Response, studentId: string): string {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(
    "INSERT INTO sessions (token_hash, student_id, expires_at, created_at) VALUES (?, ?, ?, ?)"
  ).run(tokenHash, studentId, expiresAt, now.toISOString());

  setSessionCookie(req, res, rawToken);
  return rawToken;
}

function extractSessionToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[SESSION_COOKIE_NAME] || null;
}

interface AuthedRequest extends Request {
  studentId?: string;
}

function requireCsrfGuard(req: Request, res: Response, next: NextFunction): void {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    next();
    return;
  }
  const customHeader = req.headers["x-requested-with"];
  const origin = req.headers.origin;
  const host = (req.headers["x-forwarded-host"] as string) || req.headers.host;

  if (customHeader === "Pathcraft-SPA") {
    next();
    return;
  }
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
      // fall through
    }
  }
  res.status(403).json({ error: "Request origin check failed." });
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const rawToken = extractSessionToken(req);
  if (!rawToken) {
    res.status(401).json({ error: "Please sign in to continue." });
    return;
  }
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare("SELECT student_id, expires_at FROM sessions WHERE token_hash = ?")
    .get(tokenHash) as { student_id: string; expires_at: string } | undefined;

  if (!row || Date.parse(row.expires_at) < Date.now()) {
    if (row) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    res.status(401).json({ error: "Session expired. Please sign in again." });
    return;
  }

  req.studentId = row.student_id;
  next();
}

function getAllCareerPaths(): CareerPath[] {
  const rows = db.prepare("SELECT * FROM career_paths ORDER BY name ASC").all() as Array<{
    id: string;
    name: string;
    slug: string;
    summary: string;
    salary_range: string;
    demand_level: CareerPath["demand_level"];
    required_skills_json: string;
    source: "seeded" | "ai_generated";
  }>;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    summary: r.summary,
    salary_range: r.salary_range,
    demand_level: r.demand_level,
    required_skills: JSON.parse(r.required_skills_json) as RequiredSkillSpec[],
    source: r.source,
  }));
}

function buildWorkspacePayload(studentId: string): WorkspacePayload | null {
  const row = db.prepare("SELECT * FROM students WHERE id = ?").get(studentId) as
    | {
        id: string;
        name: string;
        email: string;
        college: string;
        degree_year: string;
        portfolio_summary: string;
        linkedin_url: string;
        resume_filename: string;
        resume_text: string;
        dashboard_mode: "modern" | "classic";
        theme: "light" | "dark";
        selected_path_id: string | null;
        compare_path_id: string | null;
        leaderboard_opt_in: number;
        intake_json: string;
        is_demo: number;
        created_at: string;
      }
    | undefined;

  if (!row) return null;

  const student: StudentProfile = {
    id: row.id,
    name: row.name,
    email: row.email,
    college: row.college || "",
    degree_year: row.degree_year || "",
    portfolio_summary: row.portfolio_summary || "",
    linkedin_url: row.linkedin_url || "",
    resume_filename: row.resume_filename || "",
    resume_text: row.resume_text || "",
    dashboard_mode: row.dashboard_mode === "classic" ? "classic" : "modern",
    theme: row.theme === "dark" ? "dark" : "light",
    selected_path_id: row.selected_path_id,
    compare_path_id: row.compare_path_id,
    leaderboard_opt_in: Boolean(row.leaderboard_opt_in),
    intake: row.intake_json ? (JSON.parse(row.intake_json) as IntakeAnswers) : null,
    is_demo: Boolean(row.is_demo),
    created_at: row.created_at,
  };

  const allPaths = getAllCareerPaths();
  const selectedPath = getCareerPathById(student.selected_path_id);
  const comparePath = getCareerPathById(student.compare_path_id);

  const suggRows = db
    .prepare(
      `SELECT cs.*, cp.name as path_name, cp.summary as path_summary, cp.salary_range, cp.demand_level, cp.required_skills_json
       FROM career_suggestions cs
       JOIN career_paths cp ON cp.id = cs.suggested_path_id
       WHERE cs.student_id = ?
       ORDER BY cs.rank ASC`
    )
    .all(studentId) as Array<{
    id: string;
    student_id: string;
    suggested_path_id: string;
    path_name: string;
    path_summary: string;
    salary_range: string;
    demand_level: string;
    required_skills_json: string;
    reasoning: string;
    fit_signals_json: string;
    match_score: number;
    rank: number;
    created_at: string;
  }>;

  const suggestions: CareerSuggestion[] = suggRows.map((s) => ({
    id: s.id,
    student_id: s.student_id,
    suggested_path_id: s.suggested_path_id,
    path_name: s.path_name,
    path_summary: s.path_summary,
    salary_range: s.salary_range,
    demand_level: s.demand_level,
    required_skills: JSON.parse(s.required_skills_json) as RequiredSkillSpec[],
    reasoning: s.reasoning,
    fit_signals: JSON.parse(s.fit_signals_json) as string[],
    match_score: s.match_score,
    rank: s.rank,
    created_at: s.created_at,
  }));

  const skills = db
    .prepare("SELECT * FROM student_skills WHERE student_id = ? ORDER BY updated_at DESC")
    .all(studentId) as unknown as StudentSkill[];

  const skillGaps = student.selected_path_id
    ? (db
        .prepare(
          "SELECT * FROM skill_gaps WHERE student_id = ? AND path_id = ? ORDER BY rank_order ASC"
        )
        .all(studentId, student.selected_path_id) as unknown as SkillGap[])
    : [];

  let roadmap: Roadmap | null = null;
  if (student.selected_path_id) {
    const rRow = db
      .prepare(
        "SELECT * FROM roadmaps WHERE student_id = ? AND path_id = ? ORDER BY created_at DESC LIMIT 1"
      )
      .get(studentId, student.selected_path_id) as
      | {
          id: string;
          student_id: string;
          path_id: string;
          title: string;
          estimated_weeks: number;
          adaptation_note: string;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    if (rRow) {
      const msRows = db
        .prepare("SELECT * FROM roadmap_milestones WHERE roadmap_id = ? ORDER BY sequence_no ASC")
        .all(rRow.id) as unknown as RoadmapMilestone[];
      roadmap = { ...rRow, milestones: msRows };
    }
  }

  const readinessHistory = student.selected_path_id
    ? (db
        .prepare(
          "SELECT * FROM readiness_scores WHERE student_id = ? AND path_id = ? ORDER BY score_date ASC"
        )
        .all(studentId, student.selected_path_id) as unknown as ReadinessSnapshot[])
    : [];

  let readinessLatest =
    readinessHistory.length > 0 ? readinessHistory[readinessHistory.length - 1] : null;
  if (student.selected_path_id && !readinessLatest) {
    readinessLatest = recalculateReadiness(studentId);
    if (readinessLatest) readinessHistory.push(readinessLatest);
  }

  const engRow = db
    .prepare("SELECT * FROM engagement_log WHERE student_id = ?")
    .get(studentId) as
    | {
        student_id: string;
        streak_count: number;
        streak_freezes: number;
        points: number;
        level_name: EngagementLog["level_name"];
        badges_json: string;
        last_active_date: string;
      }
    | undefined;

  const engagement: EngagementLog = engRow
    ? {
        student_id: engRow.student_id,
        streak_count: engRow.streak_count,
        streak_freezes: engRow.streak_freezes,
        points: engRow.points,
        level_name: engRow.level_name,
        badges: JSON.parse(engRow.badges_json || "[]") as string[],
        last_active_date: engRow.last_active_date,
      }
    : {
        student_id: studentId,
        streak_count: 1,
        streak_freezes: 1,
        points: 50,
        level_name: "Beginner",
        badges: [],
        last_active_date: new Date().toISOString().slice(0, 10),
      };

  let peerLeaderboard: PeerEntry[] = [];
  if (student.selected_path_id && student.leaderboard_opt_in) {
    const peers = db
      .prepare(
        "SELECT id, name, college, readiness_score, points, streak_count, level_name FROM peer_cohort WHERE path_id = ?"
      )
      .all(student.selected_path_id) as unknown as PeerEntry[];

    peerLeaderboard = [
      ...peers,
      {
        id: student.id,
        name: student.name,
        college: student.college || "Your Profile",
        readiness_score: readinessLatest?.score ?? 0,
        points: engagement.points,
        streak_count: engagement.streak_count,
        level_name: engagement.level_name,
        is_self: true,
      },
    ].sort((a, b) => b.readiness_score - a.readiness_score || b.points - a.points);
  }

  const marketDemand = selectedPath ? getMarketDemandForPath(selectedPath) : null;

  return {
    student,
    selected_path: selectedPath,
    compare_path: comparePath,
    all_paths: allPaths,
    suggestions,
    skills,
    skill_gaps: skillGaps,
    roadmap,
    readiness_latest: readinessLatest,
    readiness_history: readinessHistory,
    engagement,
    peer_leaderboard: peerLeaderboard,
    market_demand: marketDemand,
  };
}

app.use("/api", requireCsrfGuard);

app.get("/api/auth/me", (req: Request, res: Response) => {
  const rawToken = extractSessionToken(req);
  if (!rawToken) {
    res.json({ authenticated: false });
    return;
  }
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare("SELECT student_id, expires_at FROM sessions WHERE token_hash = ?")
    .get(tokenHash) as { student_id: string; expires_at: string } | undefined;
  if (!row || Date.parse(row.expires_at) < Date.now()) {
    res.json({ authenticated: false });
    return;
  }
  const workspace = buildWorkspacePayload(row.student_id);
  if (!workspace) {
    res.json({ authenticated: false });
    return;
  }
  const renewedExpiry = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").run(renewedExpiry, tokenHash);
  setSessionCookie(req, res, rawToken);
  res.json({ authenticated: true, token: rawToken, workspace });
});

app.post("/api/auth/register", (req: Request, res: Response) => {
  try {
    const { name, email, password, college, degree_year } = req.body as {
      name?: string;
      email?: string;
      password?: string;
      college?: string;
      degree_year?: string;
    };

    if (!name?.trim() || !email?.trim() || !password || password.length < 6) {
      res.status(400).json({ error: "Name, valid email, and a password of at least 6 characters are required." });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const exists = db.prepare("SELECT id FROM students WHERE LOWER(email) = ?").get(normalizedEmail);
    if (exists) {
      res.status(409).json({ error: "An account with this email already exists. Please sign in." });
      return;
    }

    const studentId = `stu_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const today = now.slice(0, 10);

    db.prepare(
      `INSERT INTO students (
        id, name, email, password_hash, college, degree_year,
        dashboard_mode, theme, leaderboard_opt_in, is_demo, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'modern', 'light', 1, 0, ?, ?)`
    ).run(
      studentId,
      name.trim().slice(0, 80),
      normalizedEmail,
      hashPassword(password),
      (college || "").trim().slice(0, 100),
      (degree_year || "").trim().slice(0, 60),
      now,
      now
    );

    db.prepare(
      `INSERT INTO engagement_log (student_id, streak_count, streak_freezes, points, level_name, badges_json, last_active_date)
       VALUES (?, 1, 1, 50, 'Beginner', '[]', ?)`
    ).run(studentId, today);

    const token = createSessionForStudent(req, res, studentId);
    const workspace = buildWorkspacePayload(studentId);
    res.status(201).json({ token, workspace });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Registration failed." });
  }
});

app.post("/api/auth/login", (req: Request, res: Response) => {
  try {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email?.trim() || !password) {
      res.status(400).json({ error: "Email and password are required." });
      return;
    }

    const row = db
      .prepare("SELECT id, password_hash FROM students WHERE LOWER(email) = ?")
      .get(email.trim().toLowerCase()) as { id: string; password_hash: string } | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }

    const token = createSessionForStudent(req, res, row.id);
    const workspace = buildWorkspacePayload(row.id);
    res.json({ token, workspace });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Sign-in failed." });
  }
});

app.post("/api/auth/demo", (req: Request, res: Response) => {
  try {
    const { profile } = req.body as { profile?: "aarav" | "priya" };
    const targetId = profile === "priya" ? "student_demo_priya" : "student_demo_aarav";
    const row = db.prepare("SELECT id FROM students WHERE id = ?").get(targetId) as { id: string } | undefined;
    if (!row) {
      res.status(404).json({ error: "Demo profile not found." });
      return;
    }

    const token = createSessionForStudent(req, res, row.id);
    const workspace = buildWorkspacePayload(row.id);
    res.json({ token, workspace });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to load demo profile." });
  }
});

app.post("/api/auth/logout", (req: Request, res: Response) => {
  const rawToken = extractSessionToken(req);
  if (rawToken) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(rawToken));
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get("/api/workspace", requireAuth, (req: AuthedRequest, res: Response) => {
  const workspace = buildWorkspacePayload(req.studentId!);
  if (!workspace) {
    res.status(404).json({ error: "Student profile not found." });
    return;
  }
  res.json({ workspace });
});

app.patch("/api/profile/settings", requireAuth, (req: AuthedRequest, res: Response) => {
  try {
    const studentId = req.studentId!;
    const body = req.body as Partial<{
      name: string;
      college: string;
      degree_year: string;
      portfolio_summary: string;
      linkedin_url: string;
      resume_filename: string;
      resume_text: string;
      dashboard_mode: "modern" | "classic";
      theme: "light" | "dark";
      leaderboard_opt_in: boolean;
    }>;

    if (body.linkedin_url !== undefined && !isSafeHttpUrl(body.linkedin_url)) {
      res.status(400).json({ error: "LinkedIn URL must start with https:// or http://." });
      return;
    }

    const existing = db
      .prepare(
        `SELECT name, college, degree_year, portfolio_summary, linkedin_url, resume_filename, resume_text, dashboard_mode, theme, leaderboard_opt_in
         FROM students WHERE id = ?`
      )
      .get(studentId) as
      | {
          name: string;
          college: string;
          degree_year: string;
          portfolio_summary: string;
          linkedin_url: string;
          resume_filename: string;
          resume_text: string;
          dashboard_mode: string;
          theme: string;
          leaderboard_opt_in: number;
        }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: "Student not found." });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE students SET
        name = ?, college = ?, degree_year = ?, portfolio_summary = ?, linkedin_url = ?,
        resume_filename = ?, resume_text = ?, dashboard_mode = ?,
        theme = ?, leaderboard_opt_in = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      body.name !== undefined ? body.name.trim().slice(0, 80) : existing.name,
      body.college !== undefined ? body.college.trim().slice(0, 120) : existing.college,
      body.degree_year !== undefined ? body.degree_year.trim().slice(0, 80) : existing.degree_year,
      body.portfolio_summary !== undefined ? body.portfolio_summary.slice(0, 6000) : existing.portfolio_summary,
      body.linkedin_url !== undefined ? body.linkedin_url.trim().slice(0, 240) : existing.linkedin_url,
      body.resume_filename !== undefined ? body.resume_filename.trim().slice(0, 120) : existing.resume_filename,
      body.resume_text !== undefined ? body.resume_text.slice(0, 12000) : existing.resume_text,
      body.dashboard_mode === "classic" ? "classic" : body.dashboard_mode === "modern" ? "modern" : existing.dashboard_mode,
      body.theme === "dark" ? "dark" : body.theme === "light" ? "light" : existing.theme,
      body.leaderboard_opt_in !== undefined ? (body.leaderboard_opt_in ? 1 : 0) : existing.leaderboard_opt_in,
      now,
      studentId
    );

    recalculateReadiness(studentId);
    const workspace = buildWorkspacePayload(studentId);
    res.json({ workspace });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to update settings." });
  }
});

function ensureCareerPathRecord(rec: DiscoveryRecommendation, existingPaths: CareerPath[]): CareerPath {
  const bySlug = existingPaths.find((p) => p.slug.toLowerCase() === rec.path_slug.toLowerCase());
  if (bySlug) return bySlug;

  const byName = existingPaths.find((p) => p.name.toLowerCase() === rec.path_name.toLowerCase());
  if (byName) return byName;

  const cleanSlug =
    rec.path_slug
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/(^-|-$)/g, "") || `path-${crypto.randomUUID().slice(0, 6)}`;

  const dbExisting = db.prepare("SELECT id FROM career_paths WHERE slug = ?").get(cleanSlug) as
    | { id: string }
    | undefined;
  if (dbExisting) {
    return getCareerPathById(dbExisting.id)!;
  }

  const newId = `path_${crypto.randomUUID().slice(0, 8)}`;
  const reqSkills: RequiredSkillSpec[] =
    rec.required_skills && rec.required_skills.length > 0
      ? rec.required_skills
      : [
          { skill_name: "Core Technical Problem Solving", category: "technical", target_level: 4, importance: 3, market_frequency: 90 },
          { skill_name: "Applied Project Implementation", category: "domain", target_level: 4, importance: 3, market_frequency: 85 },
          { skill_name: "Technical Communication", category: "soft", target_level: 3, importance: 2, market_frequency: 75 },
        ];

  db.prepare(
    `INSERT INTO career_paths (id, name, slug, summary, salary_range, demand_level, required_skills_json, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'ai_generated')`
  ).run(
    newId,
    rec.path_name || rec.path_slug,
    cleanSlug,
    rec.summary || rec.reasoning,
    rec.salary_range || "₹7L – ₹18L / yr",
    rec.demand_level || "High",
    JSON.stringify(reqSkills)
  );

  for (const s of reqSkills) {
    ensureSkillCatalogEntry(s.skill_name, s.category);
  }

  return getCareerPathById(newId)!;
}

function upsertInferredSkills(studentId: string, inferredList: InferredSkillResult[]): void {
  const now = new Date().toISOString();
  const existingRows = db
    .prepare("SELECT * FROM student_skills WHERE student_id = ?")
    .all(studentId) as Array<{
    id: string;
    skill_name: string;
    self_level: number | null;
    project_proof_url: string;
  }>;

  for (const inf of inferredList) {
    const skillId = ensureSkillCatalogEntry(inf.skill_name, inf.category);
    const match = existingRows.find(
      (r) =>
        r.skill_name.toLowerCase() === inf.skill_name.toLowerCase() ||
        r.skill_name.toLowerCase().includes(inf.skill_name.toLowerCase().split(" ")[0])
    );

    if (match) {
      const selfLvl = match.self_level;
      const diff = selfLvl !== null ? Math.abs(selfLvl - inf.inferred_level) : 0;
      const reconciled = selfLvl !== null ? Math.round((selfLvl + inf.inferred_level) / 2) : inf.inferred_level;
      const status =
        selfLvl !== null && selfLvl >= 3 && inf.inferred_level <= 1 && !match.project_proof_url
          ? "needs_review"
          : diff <= 1 && inf.inferred_level >= 3
            ? "verified"
            : "aligned";

      db.prepare(
        `UPDATE student_skills SET
          inferred_level = ?, reconciled_level = ?, source = ?, confidence = ?,
          evidence = ?, project_proof_url = COALESCE(NULLIF(project_proof_url, ''), ?),
          reconciliation_status = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        inf.inferred_level,
        reconciled,
        selfLvl !== null ? "both" : "inferred",
        inf.confidence,
        inf.evidence,
        isSafeHttpUrl(inf.project_proof_url) ? inf.project_proof_url : "",
        status,
        now,
        match.id
      );
    } else {
      db.prepare(
        `INSERT INTO student_skills (
          id, student_id, skill_id, skill_name, category, self_level, inferred_level,
          reconciled_level, source, confidence, evidence, project_proof_url, reconciliation_status, updated_at
        ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'inferred', ?, ?, ?, ?, ?)`
      ).run(
        `ss_${crypto.randomUUID().slice(0, 8)}`,
        studentId,
        skillId,
        inf.skill_name,
        inf.category,
        inf.inferred_level,
        inf.inferred_level,
        inf.confidence,
        inf.evidence,
        isSafeHttpUrl(inf.project_proof_url) ? inf.project_proof_url : "",
        inf.inferred_level >= 3 ? "verified" : "aligned",
        now
      );
    }
  }

  const inferredNames = new Set(inferredList.map((i) => i.skill_name.toLowerCase()));
  for (const ex of existingRows) {
    if (
      ex.self_level !== null &&
      ex.self_level >= 3 &&
      !ex.project_proof_url &&
      !inferredNames.has(ex.skill_name.toLowerCase())
    ) {
      db.prepare(
        `UPDATE student_skills
         SET inferred_level = 0, reconciled_level = 1, reconciliation_status = 'needs_review',
             evidence = 'Self-reported at intermediate+ level, but no supporting evidence found in resume or portfolio.',
             updated_at = ?
         WHERE id = ?`
      ).run(now, ex.id);
    }
  }
}

app.post("/api/ai/analyze-resume", requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const studentId = req.studentId!;
    const { filename, mimeType, fileBase64, resumeText } = req.body as {
      filename?: string;
      mimeType?: string;
      fileBase64?: string;
      resumeText?: string;
    };

    if (!fileBase64 && !resumeText?.trim()) {
      res.status(400).json({ error: "Please upload a PDF/TXT resume or paste your resume text." });
      return;
    }

    if (fileBase64) {
      const approxBytes = Math.ceil((fileBase64.length * 3) / 4);
      if (approxBytes > 5 * 1024 * 1024) {
        res.status(400).json({ error: "Resume file must be 5 MB or smaller." });
        return;
      }
      const allowedMimes = ["application/pdf", "text/plain", "text/markdown"];
      if (!mimeType || !allowedMimes.includes(mimeType)) {
        res.status(400).json({ error: "Supported file formats are PDF, TXT, and Markdown (.md)." });
        return;
      }
    }

    const studentRow = db.prepare("SELECT * FROM students WHERE id = ?").get(studentId) as {
      name: string;
      college: string;
      degree_year: string;
      intake_json: string;
    };
    const intake = studentRow.intake_json ? (JSON.parse(studentRow.intake_json) as IntakeAnswers) : null;
    const availablePaths = getAllCareerPaths();

    const report = await analyzeResumeAndBuildReport({
      studentName: studentRow.name,
      college: studentRow.college,
      degreeYear: studentRow.degree_year,
      intake,
      availablePaths,
      fileBase64,
      mimeType,
      resumeText,
    });

    const now = new Date().toISOString();
    const cleanResumeText = (report.extracted_resume_text || resumeText || "").slice(0, 12000);
    const cleanPortfolio = (report.portfolio_summary || "").slice(0, 6000);

    db.prepare(
      `UPDATE students SET
        resume_filename = COALESCE(NULLIF(?, ''), resume_filename),
        resume_text = ?,
        portfolio_summary = COALESCE(NULLIF(?, ''), portfolio_summary),
        college = COALESCE(NULLIF(college, ''), ?),
        degree_year = COALESCE(NULLIF(degree_year, ''), ?),
        updated_at = ?
       WHERE id = ?`
    ).run(
      (filename || "").trim().slice(0, 120),
      cleanResumeText,
      cleanPortfolio,
      (report.inferred_college || "").trim().slice(0, 120),
      (report.inferred_degree_year || "").trim().slice(0, 80),
      now,
      studentId
    );

    // Save Career Suggestions & dynamically create tailored paths if needed
    db.prepare("DELETE FROM career_suggestions WHERE student_id = ?").run(studentId);
    const insertSugg = db.prepare(
      `INSERT INTO career_suggestions (id, student_id, suggested_path_id, reasoning, fit_signals_json, match_score, rank, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );

    let topPathId: string | null = null;
    let rankCounter = 1;
    const seen = new Set<string>();

    for (const rec of report.recommended_paths) {
      const pathRecord = ensureCareerPathRecord(rec, getAllCareerPaths());
      if (seen.has(pathRecord.id)) continue;
      seen.add(pathRecord.id);
      if (!topPathId) topPathId = pathRecord.id;

      insertSugg.run(
        `sugg_${crypto.randomUUID().slice(0, 8)}`,
        studentId,
        pathRecord.id,
        rec.reasoning,
        JSON.stringify(rec.fit_signals || []),
        Math.max(40, Math.min(99, Math.round(rec.match_score || 75))),
        rankCounter++,
        now
      );
    }

    if (topPathId) {
      db.prepare("UPDATE students SET selected_path_id = ? WHERE id = ?").run(topPathId, studentId);
    }

    // Populate skills & reconcile
    upsertInferredSkills(studentId, report.inferred_skills);

    // Populate initial roadmap for the top matched path
    if (topPathId && report.initial_roadmap?.milestones?.length > 0) {
      db.prepare("DELETE FROM roadmaps WHERE student_id = ? AND path_id = ?").run(studentId, topPathId);
      const roadmapId = `rm_${crypto.randomUUID().slice(0, 10)}`;
      db.prepare(
        `INSERT INTO roadmaps (id, student_id, path_id, title, estimated_weeks, adaptation_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        roadmapId,
        studentId,
        topPathId,
        report.initial_roadmap.title,
        report.initial_roadmap.estimated_weeks,
        report.initial_roadmap.adaptation_note,
        now,
        now
      );

      const insertMs = db.prepare(
        `INSERT INTO roadmap_milestones (
          id, roadmap_id, sequence_no, title, type, description, target_skill,
          estimated_hours, difficulty_weight, resource_hint, deliverable, status, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'not_started', NULL)`
      );
      report.initial_roadmap.milestones.forEach((m, idx) => {
        insertMs.run(
          `ms_${crypto.randomUUID().slice(0, 10)}`,
          roadmapId,
          idx + 1,
          m.title,
          m.type,
          m.description,
          m.target_skill,
          m.estimated_hours,
          m.difficulty_weight,
          m.resource_hint,
          m.deliverable
        );
      });
    }

    awardEngagementActivity(studentId, 60);
    recalculateReadiness(studentId);
    const workspace = buildWorkspacePayload(studentId);
    res.json({ workspace });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : "Resume analysis failed. Please try again.",
    });
  }
});

app.post("/api/ai/career-discovery", requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const studentId = req.studentId!;
    const intake = req.body as IntakeAnswers;
    if (!intake?.excites?.trim() || !intake?.work_style?.trim()) {
      res.status(400).json({ error: "Please complete the interest and work-style prompts before running discovery." });
      return;
    }

    const studentRow = db.prepare("SELECT * FROM students WHERE id = ?").get(studentId) as {
      name: string;
      degree_year: string;
      resume_text: string;
      portfolio_summary: string;
      selected_path_id: string | null;
    };

    const now = new Date().toISOString();
    db.prepare("UPDATE students SET intake_json = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(intake),
      now,
      studentId
    );

    const availablePaths = getAllCareerPaths();
    const recs = await generateCareerDiscovery({
      studentName: studentRow.name,
      degreeYear: studentRow.degree_year,
      intake,
      resumeText: studentRow.resume_text || "",
      portfolioSummary: studentRow.portfolio_summary || "",
      availablePaths,
    });

    db.prepare("DELETE FROM career_suggestions WHERE student_id = ?").run(studentId);
    const insertSugg = db.prepare(
      `INSERT INTO career_suggestions (id, student_id, suggested_path_id, reasoning, fit_signals_json, match_score, rank, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );

    let firstMatchedPathId: string | null = null;
    let rankCounter = 1;
    const seen = new Set<string>();

    for (const rec of recs) {
      const matched = ensureCareerPathRecord(rec, getAllCareerPaths());
      if (seen.has(matched.id)) continue;
      seen.add(matched.id);
      if (!firstMatchedPathId) firstMatchedPathId = matched.id;

      insertSugg.run(
        `sugg_${crypto.randomUUID().slice(0, 8)}`,
        studentId,
        matched.id,
        rec.reasoning,
        JSON.stringify(rec.fit_signals || []),
        Math.max(40, Math.min(99, Math.round(rec.match_score || 75))),
        rankCounter++,
        now
      );
    }

    if (firstMatchedPathId && !studentRow.selected_path_id) {
      db.prepare("UPDATE students SET selected_path_id = ? WHERE id = ?").run(firstMatchedPathId, studentId);
    }

    awardEngagementActivity(studentId, 40);
    recalculateReadiness(studentId);
    const workspace = buildWorkspacePayload(studentId);
    res.json({ workspace });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : "AI Career Discovery failed. Please try again.",
    });
  }
});

app.post("/api/career/select", requireAuth, (req: AuthedRequest, res: Response) => {
  try {
    const studentId = req.studentId!;
    const { selected_path_id, compare_path_id } = req.body as {
      selected_path_id?: string;
      compare_path_id?: string | null;
    };

    if (!selected_path_id) {
      res.status(400).json({ error: "selected_path_id is required." });
      return;
    }

    const pathObj = getCareerPathById(selected_path_id);
    if (!pathObj) {
      res.status(404).json({ error: "Career path not found." });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(
      "UPDATE students SET selected_path_id = ?, compare_path_id = ?, updated_at = ? WHERE id = ?"
    ).run(selected_path_id, compare_path_id ?? null, now, studentId);

    syncSkillGapsForStudent(studentId, selected_path_id);
    recalculateReadiness(studentId);
    const workspace = buildWorkspacePayload(studentId);
    res.json({ workspace });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to select career path." });
  }
});

app.post("/api/ai/infer-skills", requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const studentId = req.studentId!;
    const studentRow = db
      .prepare("SELECT resume_text, portfolio_summary, selected_path_id FROM students WHERE id = ?")
      .get(studentId) as {
      resume_text: string;
      portfolio_summary: string;
      selected_path_id: string | null;
    };

    if (!studentRow.resume_text?.trim() && !studentRow.portfolio_summary?.trim()) {
      res.status(400).json({
        error: "Add resume text or project portfolio details in Settings first so AI can infer demonstrated skills.",
      });
      return;
    }

    const targetPath = getCareerPathById(studentRow.selected_path_id);
    const inferredList = await inferSkillsFromEvidence({
      resumeText: studentRow.resume_text || "",
      portfolioSummary: studentRow.portfolio_summary || "",
      targetPath,
    });

    const now = new Date().toISOString();
    const existingRows = db
      .prepare("SELECT * FROM student_skills WHERE student_id = ?")
      .all(studentId) as Array<{
      id: string;
      skill_name: string;
      self_level: number | null;
      project_proof_url: string;
    }>;

    for (const inf of inferredList) {
      const skillId = ensureSkillCatalogEntry(inf.skill_name, inf.category);
      const match = existingRows.find(
        (r) =>
          r.skill_name.toLowerCase() === inf.skill_name.toLowerCase() ||
          r.skill_name.toLowerCase().includes(inf.skill_name.toLowerCase().split(" ")[0])
      );

      if (match) {
        const selfLvl = match.self_level;
        const diff = selfLvl !== null ? Math.abs(selfLvl - inf.inferred_level) : 0;
        const reconciled = selfLvl !== null ? Math.round((selfLvl + inf.inferred_level) / 2) : inf.inferred_level;
        const status =
          selfLvl !== null && selfLvl >= 3 && inf.inferred_level <= 1 && !match.project_proof_url
            ? "needs_review"
            : diff <= 1 && inf.inferred_level >= 3
              ? "verified"
              : "aligned";

        db.prepare(
          `UPDATE student_skills SET
            inferred_level = ?, reconciled_level = ?, source = ?, confidence = ?,
            evidence = ?, project_proof_url = COALESCE(NULLIF(project_proof_url, ''), ?),
            reconciliation_status = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          inf.inferred_level,
          reconciled,
          selfLvl !== null ? "both" : "inferred",
          inf.confidence,
          inf.evidence,
          isSafeHttpUrl(inf.project_proof_url) ? inf.project_proof_url : "",
          status,
          now,
          match.id
        );
      } else {
        db.prepare(
          `INSERT INTO student_skills (
            id, student_id, skill_id, skill_name, category, self_level, inferred_level,
            reconciled_level, source, confidence, evidence, project_proof_url, reconciliation_status, updated_at
          ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'inferred', ?, ?, ?, ?, ?)`
        ).run(
          `ss_${crypto.randomUUID().slice(0, 8)}`,
          studentId,
          skillId,
          inf.skill_name,
          inf.category,
          inf.inferred_level,
          inf.inferred_level,
          inf.confidence,
          inf.evidence,
          isSafeHttpUrl(inf.project_proof_url) ? inf.project_proof_url : "",
          inf.inferred_level >= 3 ? "verified" : "aligned",
          now
        );
      }
    }

    const inferredNames = new Set(inferredList.map((i) => i.skill_name.toLowerCase()));
    for (const ex of existingRows) {
      if (
        ex.self_level !== null &&
        ex.self_level >= 3 &&
        !ex.project_proof_url &&
        !inferredNames.has(ex.skill_name.toLowerCase())
      ) {
        db.prepare(
          `UPDATE student_skills
           SET inferred_level = 0, reconciled_level = 1, reconciliation_status = 'needs_review',
               evidence = 'Self-reported at intermediate+ level, but no supporting evidence found in resume or portfolio.',
               updated_at = ?
           WHERE id = ?`
        ).run(now, ex.id);
      }
    }

    awardEngagementActivity(studentId, 30);
    recalculateReadiness(studentId);
    const workspace = buildWorkspacePayload(studentId);
    res.json({ workspace });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Skill inference failed." });
  }
});

app.post("/api/skills/self-assess", requireAuth, (req: AuthedRequest, res: Response) => {
  try {
    const studentId = req.studentId!;
    const { ratings } = req.body as {
      ratings?: Array<{ skill_name: string; category: SkillCategory; self_level: number }>;
    };
    if (!Array.isArray(ratings) || ratings.length === 0) {
      res.status(400).json({ error: "Provide at least one skill rating." });
      return;
    }

    const now = new Date().toISOString();
    for (const r of ratings) {
      const level = Math.max(0, Math.min(5, Math.round(r.self_level)));
      const skillId = ensureSkillCatalogEntry(r.skill_name, r.category || "technical");
      const existing = db
        .prepare("SELECT * FROM student_skills WHERE student_id = ? AND LOWER(skill_name) = LOWER(?)")
        .get(studentId, r.skill_name.trim()) as
        | {
            id: string;
            inferred_level: number | null;
            project_proof_url: string;
            evidence: string;
          }
        | undefined;

      if (existing) {
        const inf = existing.inferred_level;
        let reconciled = level;
        let status = "aligned";
        let evidence = existing.evidence;

        if (inf !== null) {
          if (level >= 3 && inf <= 1 && !existing.project_proof_url) {
            reconciled = Math.max(1, Math.min(level, inf + 1));
            status = "needs_review";
            evidence = `You rated ${r.skill_name} at ${level}/5; AI inferred ${inf}/5 from your resume/portfolio. Link a sample project or adjust your rating.`;
          } else {
            reconciled = Math.round((level + inf) / 2);
            status = inf >= 3 ? "verified" : "aligned";
          }
        }

        db.prepare(
          `UPDATE student_skills SET
            self_level = ?, reconciled_level = ?, source = ?, reconciliation_status = ?, evidence = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          level,
          reconciled,
          inf !== null ? "both" : "self-reported",
          status,
          evidence,
          now,
          existing.id
        );
      } else {
        const needsReview = level >= 3;
        db.prepare(
          `INSERT INTO student_skills (
            id, student_id, skill_id, skill_name, category, self_level, inferred_level,
            reconciled_level, source, confidence, evidence, project_proof_url, reconciliation_status, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 'self-reported', ?, ?, '', ?, ?)`
        ).run(
          `ss_${crypto.randomUUID().slice(0, 8)}`,
          studentId,
          skillId,
          r.skill_name.trim(),
          r.category || "technical",
          level,
          needsReview ? Math.max(1, level - 1) : level,
          needsReview ? 45 : 70,
          needsReview
            ? `Self-reported at ${level}/5 without resume or project evidence yet.`
            : "Self-reported baseline skill.",
          needsReview ? "needs_review" : "aligned",
          now
        );
      }
    }

    awardEngagementActivity(studentId, 20);
    recalculateReadiness(studentId);
    const workspace = buildWorkspacePayload(studentId);
    res.json({ workspace });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to save self-assessment." });
  }
});

app.post("/api/skills/reconcile", requireAuth, (req: AuthedRequest, res: Response) => {
  try {
    const studentId = req.studentId!;
    const { skill_id, action, project_proof_url, adjusted_level } = req.body as {
      skill_id?: string;
      action?: "attach_proof" | "accept_inferred" | "confirm_level";
      project_proof_url?: string;
      adjusted_level?: number;
    };

    if (!skill_id) {
      res.status(400).json({ error: "skill_id is required." });
      return;
    }

    const row = db
      .prepare("SELECT * FROM student_skills WHERE id = ? AND student_id = ?")
      .get(skill_id, studentId) as
      | {
          id: string;
          skill_name: string;
          self_level: number | null;
          inferred_level: number | null;
        }
      | undefined;

    if (!row) {
      res.status(404).json({ error: "Skill record not found." });
      return;
    }

    if (project_proof_url && !isSafeHttpUrl(project_proof_url)) {
      res.status(400).json({ error: "Project proof URL must start with https:// or http://." });
      return;
    }

    const now = new Date().toISOString();
    if (action === "attach_proof" && project_proof_url?.trim()) {
      const targetLvl = Math.max(1, Math.min(5, adjusted_level ?? row.self_level ?? 3));
      db.prepare(
        `UPDATE student_skills
         SET reconciled_level = ?, project_proof_url = ?, reconciliation_status = 'verified',
             confidence = 90, evidence = ?, updated_at = ?
         WHERE id = ? AND student_id = ?`
      ).run(
        targetLvl,
        project_proof_url.trim(),
        `Verified via linked project proof (${project_proof_url.trim()}).`,
        now,
        skill_id,
        studentId
      );
      awardEngagementActivity(studentId, 25);
    } else if (action === "accept_inferred") {
      const lvl = Math.max(0, Math.min(5, adjusted_level ?? row.inferred_level ?? 1));
      db.prepare(
        `UPDATE student_skills
         SET self_level = ?, reconciled_level = ?, reconciliation_status = 'aligned',
             confidence = 85, evidence = 'Reconciled to match demonstrated project evidence.', updated_at = ?
         WHERE id = ? AND student_id = ?`
      ).run(lvl, lvl, now, skill_id, studentId);
      awardEngagementActivity(studentId, 15);
    } else {
      const lvl = Math.max(0, Math.min(5, adjusted_level ?? row.self_level ?? 2));
      db.prepare(
        `UPDATE student_skills
         SET reconciled_level = ?, reconciliation_status = 'aligned', updated_at = ?
         WHERE id = ? AND student_id = ?`
      ).run(lvl, now, skill_id, studentId);
    }

    recalculateReadiness(studentId);
    const workspace = buildWorkspacePayload(studentId);
    res.json({ workspace });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Reconciliation update failed." });
  }
});

app.post("/api/ai/generate-roadmap", requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const studentId = req.studentId!;
    const student = db
      .prepare("SELECT name, selected_path_id, intake_json FROM students WHERE id = ?")
      .get(studentId) as { name: string; selected_path_id: string | null; intake_json: string };

    if (!student?.selected_path_id) {
      res.status(400).json({ error: "Select a target career path before generating a roadmap." });
      return;
    }

    const targetPath = getCareerPathById(student.selected_path_id);
    if (!targetPath) {
      res.status(404).json({ error: "Selected career path not found." });
      return;
    }

    syncSkillGapsForStudent(studentId, targetPath.id);
    const gaps = db
      .prepare("SELECT * FROM skill_gaps WHERE student_id = ? AND path_id = ? ORDER BY rank_order ASC")
      .all(studentId, targetPath.id) as unknown as SkillGap[];
    const skills = db
      .prepare("SELECT * FROM student_skills WHERE student_id = ?")
      .all(studentId) as unknown as StudentSkill[];
    const intake = student.intake_json ? (JSON.parse(student.intake_json) as IntakeAnswers) : null;

    const generated = await generatePersonalizedRoadmap({
      studentName: student.name,
      weeklyHours: intake?.weekly_hours ?? 10,
      targetPath,
      gaps,
      existingSkills: skills,
    });

    const now = new Date().toISOString();
    db.prepare("DELETE FROM roadmaps WHERE student_id = ? AND path_id = ?").run(studentId, targetPath.id);

    const roadmapId = `rm_${crypto.randomUUID().slice(0, 10)}`;
    db.prepare(
      `INSERT INTO roadmaps (id, student_id, path_id, title, estimated_weeks, adaptation_note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      roadmapId,
      studentId,
      targetPath.id,
      generated.title,
      generated.estimated_weeks,
      generated.adaptation_note,
      now,
      now
    );

    const insertMs = db.prepare(
      `INSERT INTO roadmap_milestones (
        id, roadmap_id, sequence_no, title, type, description, target_skill,
        estimated_hours, difficulty_weight, resource_hint, deliverable, status, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'not_started', NULL)`
    );

    generated.milestones.forEach((m, idx) => {
      insertMs.run(
        `ms_${crypto.randomUUID().slice(0, 10)}`,
        roadmapId,
        idx + 1,
        m.title,
        m.type,
        m.description,
        m.target_skill,
        m.estimated_hours,
        m.difficulty_weight,
        m.resource_hint,
        m.deliverable
      );
    });

    awardEngagementActivity(studentId, 35);
    recalculateReadiness(studentId);
    const workspace = buildWorkspacePayload(studentId);
    res.json({ workspace });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Roadmap generation failed." });
  }
});

app.post("/api/ai/adapt-roadmap", requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const studentId = req.studentId!;
    const { reason } = req.body as { reason?: string };

    const student = db
      .prepare("SELECT name, selected_path_id, intake_json FROM students WHERE id = ?")
      .get(studentId) as { name: string; selected_path_id: string | null; intake_json: string };

    if (!student?.selected_path_id) {
      res.status(400).json({ error: "Select a career path first." });
      return;
    }

    const targetPath = getCareerPathById(student.selected_path_id);
    if (!targetPath) {
      res.status(404).json({ error: "Career path not found." });
      return;
    }

    const existingRoadmap = db
      .prepare("SELECT id FROM roadmaps WHERE student_id = ? AND path_id = ? ORDER BY created_at DESC LIMIT 1")
      .get(studentId, targetPath.id) as { id: string } | undefined;

    const previousMilestones = existingRoadmap
      ? (db
          .prepare("SELECT * FROM roadmap_milestones WHERE roadmap_id = ? ORDER BY sequence_no ASC")
          .all(existingRoadmap.id) as unknown as RoadmapMilestone[])
      : [];

    syncSkillGapsForStudent(studentId, targetPath.id);
    const gaps = db
      .prepare("SELECT * FROM skill_gaps WHERE student_id = ? AND path_id = ? ORDER BY rank_order ASC")
      .all(studentId, targetPath.id) as unknown as SkillGap[];
    const skills = db
      .prepare("SELECT * FROM student_skills WHERE student_id = ?")
      .all(studentId) as unknown as StudentSkill[];
    const intake = student.intake_json ? (JSON.parse(student.intake_json) as IntakeAnswers) : null;

    const adapted = await generatePersonalizedRoadmap({
      studentName: student.name,
      weeklyHours: intake?.weekly_hours ?? 10,
      targetPath,
      gaps,
      existingSkills: skills,
      previousMilestones,
      adaptationReason: reason || "Student requested roadmap re-sequencing based on current pace and skipped steps.",
    });

    const now = new Date().toISOString();
    const completedHistory = previousMilestones.filter((m) => m.status === "completed");
    db.prepare("DELETE FROM roadmaps WHERE student_id = ? AND path_id = ?").run(studentId, targetPath.id);

    const roadmapId = `rm_${crypto.randomUUID().slice(0, 10)}`;
    db.prepare(
      `INSERT INTO roadmaps (id, student_id, path_id, title, estimated_weeks, adaptation_note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      roadmapId,
      studentId,
      targetPath.id,
      adapted.title,
      adapted.estimated_weeks,
      adapted.adaptation_note,
      now,
      now
    );

    const insertMs = db.prepare(
      `INSERT INTO roadmap_milestones (
        id, roadmap_id, sequence_no, title, type, description, target_skill,
        estimated_hours, difficulty_weight, resource_hint, deliverable, status, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    let seq = 1;
    for (const done of completedHistory) {
      insertMs.run(
        `ms_${crypto.randomUUID().slice(0, 10)}`,
        roadmapId,
        seq++,
        done.title,
        done.type,
        done.description,
        done.target_skill,
        done.estimated_hours,
        done.difficulty_weight,
        done.resource_hint,
        done.deliverable,
        "completed",
        done.completed_at || now
      );
    }
    for (const m of adapted.milestones) {
      insertMs.run(
        `ms_${crypto.randomUUID().slice(0, 10)}`,
        roadmapId,
        seq++,
        m.title,
        m.type,
        m.description,
        m.target_skill,
        m.estimated_hours,
        m.difficulty_weight,
        m.resource_hint,
        m.deliverable,
        "not_started",
        null
      );
    }

    recalculateReadiness(studentId);
    const workspace = buildWorkspacePayload(studentId);
    res.json({ workspace });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Failed to adapt roadmap." });
  }
});

app.patch("/api/roadmap/milestones/:id", requireAuth, (req: AuthedRequest, res: Response) => {
  try {
    const studentId = req.studentId!;
    const milestoneId = String(req.params.id);
    const { status } = req.body as { status?: MilestoneStatus };
    const validStatuses: MilestoneStatus[] = ["not_started", "in_progress", "completed", "skipped"];
    if (!status || !validStatuses.includes(status)) {
      res.status(400).json({ error: "Invalid milestone status." });
      return;
    }

    const row = db
      .prepare(
        `SELECT rm.* FROM roadmap_milestones rm
         JOIN roadmaps r ON r.id = rm.roadmap_id
         WHERE rm.id = ? AND r.student_id = ?`
      )
      .get(milestoneId, studentId) as RoadmapMilestone | undefined;

    if (!row) {
      res.status(404).json({ error: "Milestone not found." });
      return;
    }

    const now = new Date().toISOString();
    const completedAt = status === "completed" ? now : null;
    db.prepare("UPDATE roadmap_milestones SET status = ?, completed_at = ? WHERE id = ?").run(
      status,
      completedAt,
      milestoneId
    );

    if (status === "completed" && row.status !== "completed") {
      awardEngagementActivity(studentId, 50 * (row.difficulty_weight || 1));
    } else if (status === "in_progress" && row.status === "not_started") {
      awardEngagementActivity(studentId, 10);
    }

    recalculateReadiness(studentId);
    const workspace = buildWorkspacePayload(studentId);
    res.json({ workspace });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to update milestone." });
  }
});

app.post("/api/engagement/use-freeze", requireAuth, (req: AuthedRequest, res: Response) => {
  try {
    const studentId = req.studentId!;
    const eng = db
      .prepare("SELECT streak_freezes FROM engagement_log WHERE student_id = ?")
      .get(studentId) as { streak_freezes: number } | undefined;

    if (!eng || eng.streak_freezes <= 0) {
      res.status(400).json({ error: "No streak freezes available." });
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    db.prepare(
      "UPDATE engagement_log SET streak_freezes = streak_freezes - 1, last_active_date = ? WHERE student_id = ?"
    ).run(today, studentId);

    const workspace = buildWorkspacePayload(studentId);
    res.json({ workspace });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to apply streak freeze." });
  }
});

app.get("/api/account/export", requireAuth, (req: AuthedRequest, res: Response) => {
  const workspace = buildWorkspacePayload(req.studentId!);
  if (!workspace) {
    res.status(404).json({ error: "Account not found." });
    return;
  }
  res.setHeader("Content-Disposition", 'attachment; filename="pathcraft-student-data-export.json"');
  res.json(workspace);
});

app.delete("/api/account", requireAuth, (req: AuthedRequest, res: Response) => {
  const studentId = req.studentId!;
  const row = db.prepare("SELECT is_demo FROM students WHERE id = ?").get(studentId) as
    | { is_demo: number }
    | undefined;

  if (!row) {
    res.status(404).json({ error: "Account not found." });
    return;
  }

  if (row.is_demo) {
    const rawToken = extractSessionToken(req);
    if (rawToken) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(rawToken));
    clearSessionCookie(req, res);
    res.json({ ok: true, message: "Demo session ended." });
    return;
  }

  db.prepare("DELETE FROM students WHERE id = ?").run(studentId);
  clearSessionCookie(req, res);
  res.json({ ok: true, message: "Your account and all linked data have been permanently erased." });
});

async function startServer(): Promise<void> {
  const port = 3000;
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(port, "0.0.0.0", () => {
    console.log(`Pathcraft server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
