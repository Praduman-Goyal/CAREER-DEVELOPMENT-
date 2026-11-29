import crypto from "node:crypto";
import { db, ensureSkillCatalogEntry } from "./db.ts";
import type {
  CareerPath,
  GapSeverity,
  ReadinessBand,
  ReadinessSnapshot,
  RequiredSkillSpec,
} from "../src/types.ts";

export function getBandForScore(score: number): ReadinessBand {
  if (score >= 80) return "Job Ready";
  if (score >= 60) return "Near Ready";
  if (score >= 40) return "Developing";
  return "Just Starting";
}

export function getLevelForScore(score: number): "Beginner" | "Explorer" | "Builder" | "Job Ready" {
  if (score >= 80) return "Job Ready";
  if (score >= 60) return "Builder";
  if (score >= 40) return "Explorer";
  return "Beginner";
}

export function getCareerPathById(pathId: string | null): CareerPath | null {
  if (!pathId) return null;
  const row = db.prepare("SELECT * FROM career_paths WHERE id = ?").get(pathId) as
    | {
        id: string;
        name: string;
        slug: string;
        summary: string;
        salary_range: string;
        demand_level: CareerPath["demand_level"];
        required_skills_json: string;
        source: "seeded" | "ai_generated";
      }
    | undefined;
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    summary: row.summary,
    salary_range: row.salary_range,
    demand_level: row.demand_level,
    required_skills: JSON.parse(row.required_skills_json) as RequiredSkillSpec[],
    source: row.source,
  };
}

export function syncSkillGapsForStudent(studentId: string, pathId: string): void {
  const pathObj = getCareerPathById(pathId);
  if (!pathObj) return;

  const studentSkills = db
    .prepare("SELECT * FROM student_skills WHERE student_id = ?")
    .all(studentId) as Array<{
    skill_name: string;
    reconciled_level: number;
    reconciliation_status: string;
    confidence: number;
  }>;

  const roadmapMilestones = db
    .prepare(
      `SELECT rm.target_skill, rm.status
       FROM roadmap_milestones rm
       JOIN roadmaps r ON r.id = rm.roadmap_id
       WHERE r.student_id = ? AND r.path_id = ?`
    )
    .all(studentId, pathId) as Array<{ target_skill: string; status: string }>;

  const completedSkills = new Set(
    roadmapMilestones
      .filter((m) => m.status === "completed")
      .map((m) => m.target_skill.toLowerCase())
  );

  db.prepare("DELETE FROM skill_gaps WHERE student_id = ? AND path_id = ?").run(studentId, pathId);

  const insertGap = db.prepare(
    `INSERT INTO skill_gaps (
      id, student_id, path_id, skill_name, category, current_level, required_level,
      gap_severity, market_demand_pct, confidence_note, rank_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const computedGaps = pathObj.required_skills.map((req) => {
    const normalizedReq = req.skill_name.toLowerCase();
    const match = studentSkills.find((s) => {
      const sn = s.skill_name.toLowerCase();
      return sn === normalizedReq || sn.includes(normalizedReq.split(" ")[0]) || normalizedReq.includes(sn.split(" ")[0]);
    });

    let currentLevel = match ? match.reconciled_level : 0;
    if (completedSkills.has(normalizedReq) && currentLevel < req.target_level) {
      currentLevel = Math.min(req.target_level, Math.max(currentLevel + 1, req.target_level));
    }

    const delta = req.target_level - currentLevel;
    let severity: GapSeverity = "closed";
    if (delta >= 2) severity = "critical";
    else if (delta === 1 && req.importance >= 3) severity = "moderate";
    else if (delta === 1) severity = "minor";

    let confidenceNote = "Assessed from reconciled profile.";
    if (!match) {
      confidenceNote = "No evidence found yet in resume, portfolio, or self-assessment.";
    } else if (match.reconciliation_status === "needs_review") {
      confidenceNote = "Self-reported only; awaiting project proof or portfolio verification.";
    } else if (completedSkills.has(normalizedReq)) {
      confidenceNote = "Updated via completed learning roadmap milestone.";
    } else if (match.reconciliation_status === "verified") {
      confidenceNote = "Verified by project portfolio / resume evidence.";
    }

    return {
      skill_name: req.skill_name,
      category: req.category,
      current_level: currentLevel,
      required_level: req.target_level,
      gap_severity: severity,
      market_demand_pct: req.market_frequency,
      confidence_note: confidenceNote,
      priorityScore: delta * 100 + req.importance * 20 + req.market_frequency,
    };
  });

  computedGaps.sort((a, b) => b.priorityScore - a.priorityScore);
  computedGaps.forEach((g, idx) => {
    ensureSkillCatalogEntry(g.skill_name, g.category);
    insertGap.run(
      `gap_${crypto.randomUUID().slice(0, 8)}`,
      studentId,
      pathId,
      g.skill_name,
      g.category,
      g.current_level,
      g.required_level,
      g.gap_severity,
      g.market_demand_pct,
      g.confidence_note,
      idx + 1
    );
  });
}

export function recalculateReadiness(studentId: string): ReadinessSnapshot | null {
  const student = db
    .prepare(
      `SELECT id, selected_path_id, portfolio_summary, linkedin_url, resume_text
       FROM students WHERE id = ?`
    )
    .get(studentId) as
    | {
        id: string;
        selected_path_id: string | null;
        portfolio_summary: string;
        linkedin_url: string;
        resume_text: string;
      }
    | undefined;

  if (!student || !student.selected_path_id) return null;
  const pathId = student.selected_path_id;
  const pathObj = getCareerPathById(pathId);
  if (!pathObj) return null;

  syncSkillGapsForStudent(studentId, pathId);

  const gaps = db
    .prepare("SELECT * FROM skill_gaps WHERE student_id = ? AND path_id = ?")
    .all(studentId, pathId) as Array<{
    current_level: number;
    required_level: number;
    gap_severity: string;
    market_demand_pct: number;
  }>;

  // Factor 1: Skill Gap Closure (35%)
  let skillGapClosure = 0;
  if (gaps.length > 0) {
    const ratios = gaps.map((g) => Math.min(1, g.current_level / Math.max(1, g.required_level)));
    skillGapClosure = Math.round((ratios.reduce((a, b) => a + b, 0) / ratios.length) * 100);
  }

  // Factor 2: Roadmap Progress (30%) weighted by milestone difficulty_weight
  const milestones = db
    .prepare(
      `SELECT rm.status, rm.difficulty_weight
       FROM roadmap_milestones rm
       JOIN roadmaps r ON r.id = rm.roadmap_id
       WHERE r.student_id = ? AND r.path_id = ?`
    )
    .all(studentId, pathId) as Array<{ status: string; difficulty_weight: number }>;

  let roadmapProgress = 0;
  const activeMilestones = milestones.filter((m) => m.status !== "skipped");
  if (activeMilestones.length > 0) {
    const totalWeight = activeMilestones.reduce((acc, m) => acc + (m.difficulty_weight || 1), 0);
    const completedWeight = activeMilestones.reduce((acc, m) => {
      if (m.status === "completed") return acc + (m.difficulty_weight || 1);
      if (m.status === "in_progress") return acc + (m.difficulty_weight || 1) * 0.35;
      return acc;
    }, 0);
    roadmapProgress = Math.round((completedWeight / Math.max(1, totalWeight)) * 100);
  }

  // Factor 3: Market Fit (20%) weighted by market_demand_pct
  let marketFit = 0;
  if (gaps.length > 0) {
    const totalDemand = gaps.reduce((acc, g) => acc + g.market_demand_pct, 0);
    const matchedDemand = gaps.reduce((acc, g) => {
      const ratio = Math.min(1, g.current_level / Math.max(1, g.required_level));
      return acc + g.market_demand_pct * ratio;
    }, 0);
    marketFit = Math.round((matchedDemand / Math.max(1, totalDemand)) * 100);
  }

  // Factor 4: Profile Verification (15%)
  let profileVerification = 10; // base account
  if (student.resume_text && student.resume_text.trim().length > 40) profileVerification += 40;
  if (student.portfolio_summary && student.portfolio_summary.trim().length > 30) profileVerification += 30;
  if (student.linkedin_url && student.linkedin_url.trim().length > 10) profileVerification += 15;

  const verifiedSkillsCount = (
    db
      .prepare(
        "SELECT COUNT(*) as cnt FROM student_skills WHERE student_id = ? AND reconciliation_status = 'verified'"
      )
      .get(studentId) as { cnt: number }
  ).cnt;
  if (verifiedSkillsCount >= 2) profileVerification += 5;
  profileVerification = Math.min(100, profileVerification);

  // Formula: Score = 0.35*SkillGapClosure + 0.30*RoadmapProgress + 0.20*MarketFit + 0.15*ProfileVerification
  const score = Math.round(
    0.35 * skillGapClosure +
      0.3 * roadmapProgress +
      0.2 * marketFit +
      0.15 * profileVerification
  );
  const band = getBandForScore(score);
  const today = new Date().toISOString().slice(0, 10);

  const existingToday = db
    .prepare("SELECT id FROM readiness_scores WHERE student_id = ? AND path_id = ? AND score_date = ?")
    .get(studentId, pathId, today) as { id: string } | undefined;

  let snapId: string;
  if (existingToday) {
    snapId = existingToday.id;
    db.prepare(
      `UPDATE readiness_scores
       SET score = ?, skill_gap_closure = ?, roadmap_progress = ?, market_fit = ?, profile_verification = ?, band = ?
       WHERE id = ?`
    ).run(score, skillGapClosure, roadmapProgress, marketFit, profileVerification, band, snapId);
  } else {
    snapId = `rs_${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(
      `INSERT INTO readiness_scores (
        id, student_id, path_id, score, skill_gap_closure, roadmap_progress, market_fit, profile_verification, band, score_date
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      snapId,
      studentId,
      pathId,
      score,
      skillGapClosure,
      roadmapProgress,
      marketFit,
      profileVerification,
      band,
      today
    );
  }

  updateEngagementBadgesAndLevel(studentId, score, milestones, gaps, profileVerification);

  return {
    id: snapId,
    student_id: studentId,
    path_id: pathId,
    score,
    skill_gap_closure: skillGapClosure,
    roadmap_progress: roadmapProgress,
    market_fit: marketFit,
    profile_verification: profileVerification,
    band,
    score_date: today,
  };
}

function updateEngagementBadgesAndLevel(
  studentId: string,
  score: number,
  milestones: Array<{ status: string }>,
  gaps: Array<{ gap_severity: string }>,
  profileVerification: number
): void {
  const row = db
    .prepare("SELECT * FROM engagement_log WHERE student_id = ?")
    .get(studentId) as
    | {
        streak_count: number;
        streak_freezes: number;
        points: number;
        badges_json: string;
        last_active_date: string;
      }
    | undefined;

  const today = new Date().toISOString().slice(0, 10);
  const levelName = getLevelForScore(score);

  if (!row) {
    db.prepare(
      `INSERT INTO engagement_log (student_id, streak_count, streak_freezes, points, level_name, badges_json, last_active_date)
       VALUES (?, 1, 1, 50, ?, '[]', ?)`
    ).run(studentId, levelName, today);
    return;
  }

  const badges = new Set<string>(JSON.parse(row.badges_json || "[]") as string[]);
  const completedCount = milestones.filter((m) => m.status === "completed").length;
  const closedGapsCount = gaps.filter((g) => g.gap_severity === "closed").length;

  if (profileVerification >= 80) badges.add("Verified Profile");
  if (closedGapsCount >= 1) badges.add("First Gap Closed");
  if (completedCount >= 5) badges.add("Roadmap Milestone 5");
  if (row.streak_count >= 7) badges.add("7-Day Streak");
  if (score >= 80) badges.add("Job Ready Benchmark");

  db.prepare(
    `UPDATE engagement_log SET level_name = ?, badges_json = ? WHERE student_id = ?`
  ).run(levelName, JSON.stringify(Array.from(badges)), studentId);
}

export function awardEngagementActivity(studentId: string, xpDelta: number): void {
  const today = new Date().toISOString().slice(0, 10);
  const row = db
    .prepare("SELECT * FROM engagement_log WHERE student_id = ?")
    .get(studentId) as
    | {
        streak_count: number;
        streak_freezes: number;
        points: number;
        last_active_date: string;
        badges_json: string;
      }
    | undefined;

  if (!row) {
    db.prepare(
      `INSERT INTO engagement_log (student_id, streak_count, streak_freezes, points, level_name, badges_json, last_active_date)
       VALUES (?, 1, 1, ?, 'Beginner', '[]', ?)`
    ).run(studentId, Math.max(0, 50 + xpDelta), today);
    return;
  }

  let newStreak = row.streak_count;
  if (row.last_active_date !== today) {
    const lastMs = Date.parse(row.last_active_date);
    const todayMs = Date.parse(today);
    const diffDays = Math.round((todayMs - lastMs) / (1000 * 60 * 60 * 24));
    if (diffDays === 1) {
      newStreak += 1;
    } else if (diffDays > 1 && row.streak_freezes > 0) {
      newStreak = diffDays <= 2 ? row.streak_count + 1 : 1;
    } else if (diffDays > 1) {
      newStreak = 1;
    }
  }

  const newPoints = Math.max(0, row.points + xpDelta);
  const badges = new Set<string>(JSON.parse(row.badges_json || "[]") as string[]);
  if (newStreak >= 7) badges.add("7-Day Streak");

  db.prepare(
    `UPDATE engagement_log SET streak_count = ?, points = ?, badges_json = ?, last_active_date = ? WHERE student_id = ?`
  ).run(newStreak, newPoints, JSON.stringify(Array.from(badges)), today, studentId);
}
