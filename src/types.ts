export type DashboardMode = 'modern' | 'classic';
export type ThemeMode = 'light' | 'dark';
export type SkillCategory = 'technical' | 'domain' | 'soft';
export type SkillSource = 'self-reported' | 'inferred' | 'both';
export type ReconciliationStatus = 'aligned' | 'needs_review' | 'verified';
export type GapSeverity = 'critical' | 'moderate' | 'minor' | 'closed';
export type MilestoneType = 'course' | 'project' | 'certification' | 'portfolio';
export type MilestoneStatus = 'not_started' | 'in_progress' | 'completed' | 'skipped';
export type ReadinessBand = 'Job Ready' | 'Near Ready' | 'Developing' | 'Just Starting';

export interface RequiredSkillSpec {
  skill_name: string;
  category: SkillCategory;
  target_level: number;
  importance: number; // 1-3
  market_frequency: number; // percentage 0-100
}

export interface CareerPath {
  id: string;
  name: string;
  slug: string;
  summary: string;
  salary_range: string;
  demand_level: 'High' | 'Very High' | 'Growing';
  required_skills: RequiredSkillSpec[];
  source: 'seeded' | 'ai_generated';
}

export interface CareerSuggestion {
  id: string;
  student_id: string;
  suggested_path_id: string;
  path_name: string;
  path_summary: string;
  salary_range: string;
  demand_level: string;
  required_skills: RequiredSkillSpec[];
  reasoning: string;
  fit_signals: string[];
  match_score: number;
  rank: number;
  created_at: string;
}

export interface IntakeAnswers {
  excites: string;
  work_style: string;
  strengths: string;
  domain_interest: string;
  weekly_hours: number;
  goal_timeline: string;
}

export interface StudentProfile {
  id: string;
  name: string;
  email: string;
  college: string;
  degree_year: string;
  portfolio_summary: string;
  linkedin_url: string;
  resume_filename: string;
  resume_text: string;
  dashboard_mode: DashboardMode;
  theme: ThemeMode;
  selected_path_id: string | null;
  compare_path_id: string | null;
  leaderboard_opt_in: boolean;
  intake: IntakeAnswers | null;
  is_demo: boolean;
  created_at: string;
}

export interface StudentSkill {
  id: string;
  student_id: string;
  skill_id: string;
  skill_name: string;
  category: SkillCategory;
  self_level: number | null;
  inferred_level: number | null;
  reconciled_level: number;
  source: SkillSource;
  confidence: number;
  evidence: string;
  project_proof_url: string;
  reconciliation_status: ReconciliationStatus;
  updated_at: string;
}

export interface SkillGap {
  id: string;
  student_id: string;
  path_id: string;
  skill_name: string;
  category: SkillCategory;
  current_level: number;
  required_level: number;
  gap_severity: GapSeverity;
  market_demand_pct: number;
  confidence_note: string;
  rank_order: number;
}

export interface RoadmapMilestone {
  id: string;
  roadmap_id: string;
  sequence_no: number;
  title: string;
  type: MilestoneType;
  description: string;
  target_skill: string;
  estimated_hours: number;
  difficulty_weight: number;
  resource_hint: string;
  deliverable: string;
  status: MilestoneStatus;
  completed_at: string | null;
}

export interface Roadmap {
  id: string;
  student_id: string;
  path_id: string;
  title: string;
  estimated_weeks: number;
  adaptation_note: string;
  created_at: string;
  updated_at: string;
  milestones: RoadmapMilestone[];
}

export interface ReadinessSnapshot {
  id: string;
  student_id: string;
  path_id: string;
  score: number;
  skill_gap_closure: number;
  roadmap_progress: number;
  market_fit: number;
  profile_verification: number;
  band: ReadinessBand;
  score_date: string;
}

export interface EngagementLog {
  student_id: string;
  streak_count: number;
  streak_freezes: number;
  points: number;
  level_name: 'Beginner' | 'Explorer' | 'Builder' | 'Job Ready';
  badges: string[];
  last_active_date: string;
}

export interface PeerEntry {
  id: string;
  name: string;
  college: string;
  readiness_score: number;
  points: number;
  streak_count: number;
  level_name: string;
  is_self?: boolean;
}

export interface MarketDemandSummary {
  path_name: string;
  open_roles_estimate: number;
  source: 'market_benchmark';
  top_demanded_skills: Array<{ skill: string; demand_pct: number }>;
  coverage_confidence: 'High' | 'Medium';
}

export interface WorkspacePayload {
  student: StudentProfile;
  selected_path: CareerPath | null;
  compare_path: CareerPath | null;
  all_paths: CareerPath[];
  suggestions: CareerSuggestion[];
  skills: StudentSkill[];
  skill_gaps: SkillGap[];
  roadmap: Roadmap | null;
  readiness_latest: ReadinessSnapshot | null;
  readiness_history: ReadinessSnapshot[];
  engagement: EngagementLog;
  peer_leaderboard: PeerEntry[];
  market_demand: MarketDemandSummary | null;
}
