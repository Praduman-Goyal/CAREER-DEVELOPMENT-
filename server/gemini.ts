import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import type {
  CareerPath,
  IntakeAnswers,
  MilestoneType,
  RequiredSkillSpec,
  RoadmapMilestone,
  SkillCategory,
  SkillGap,
  StudentSkill,
} from "../src/types.ts";

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server. Please set it in Settings > Secrets.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

const PRIMARY_MODEL = "gemini-4-hydrogen";
const FALLBACK_MODEL = "gemini-3.1-flash-lite";

function isTransientHighDemandError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("503") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("high demand") ||
    msg.includes("429") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("DEADLINE_EXCEEDED")
  );
}

async function generateWithFastFallback(params: {
  ai: GoogleGenAI;
  contents: unknown;
  systemInstruction: string;
  responseSchema: unknown;
}): Promise<string | undefined> {
  try {
    const response = await params.ai.models.generateContent({
      model: PRIMARY_MODEL,
      contents: params.contents as never,
      config: {
        systemInstruction: params.systemInstruction,
        responseMimeType: "application/json",
        responseSchema: params.responseSchema as never,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });
    return response.text;
  } catch (err) {
    if (!isTransientHighDemandError(err)) {
      throw err;
    }
    await new Promise((r) => setTimeout(r, 600));
    const fallbackResponse = await params.ai.models.generateContent({
      model: FALLBACK_MODEL,
      contents: params.contents as never,
      config: {
        systemInstruction: params.systemInstruction,
        responseMimeType: "application/json",
        responseSchema: params.responseSchema as never,
      },
    });
    return fallbackResponse.text;
  }
}

function safeParseJson<T>(rawText: string | undefined, fallback: T): T {
  const cleaned = (rawText ?? "")
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "");
  if (!cleaned) return fallback;
  return JSON.parse(cleaned) as T;
}

export interface DiscoveryRecommendation {
  path_slug: string;
  path_name: string;
  summary: string;
  salary_range: string;
  demand_level: "High" | "Very High" | "Growing";
  match_score: number;
  reasoning: string;
  fit_signals: string[];
  required_skills: RequiredSkillSpec[];
}

export interface InferredSkillResult {
  skill_name: string;
  category: SkillCategory;
  inferred_level: number;
  confidence: number;
  evidence: string;
  project_proof_url: string;
}

export interface GeneratedMilestoneSpec {
  title: string;
  type: MilestoneType;
  description: string;
  target_skill: string;
  estimated_hours: number;
  difficulty_weight: number;
  resource_hint: string;
  deliverable: string;
}

export interface GeneratedRoadmapPayload {
  title: string;
  estimated_weeks: number;
  adaptation_note: string;
  milestones: GeneratedMilestoneSpec[];
}

export interface FullResumeReportResult {
  extracted_resume_text: string;
  portfolio_summary: string;
  inferred_college: string;
  inferred_degree_year: string;
  recommended_paths: DiscoveryRecommendation[];
  inferred_skills: InferredSkillResult[];
  initial_roadmap: GeneratedRoadmapPayload;
}

export async function analyzeResumeAndBuildReport(params: {
  studentName: string;
  college: string;
  degreeYear: string;
  intake: IntakeAnswers | null;
  availablePaths: CareerPath[];
  fileBase64?: string;
  mimeType?: string;
  resumeText?: string;
}): Promise<FullResumeReportResult> {
  const ai = getClient();

  const catalogHint = params.availablePaths.map((p) => ({
    slug: p.slug,
    name: p.name,
  }));

  const textPrompt = `Read this student's resume carefully and produce a complete, honest career development report tailored strictly to what is actually in their resume (plus any interest intake if provided).

Student Context:
- Name: ${params.studentName}
- College: ${params.college || "Extract from resume if present"}
- Degree & Year: ${params.degreeYear || "Extract from resume if present"}
- Interest Intake: ${params.intake ? JSON.stringify(params.intake) : "Not filled yet — infer career fit directly from resume projects, coursework, and experience"}

Existing Career Path Catalog (use matching slug/name when one fits closely, OR create a well-named new career path with accurate required_skills if the student's resume fits a different role such as Mobile App Developer, UI/UX Designer, Cloud Architect, Quantitative Analyst, Business Analyst, Product Manager, Game Developer, etc.):
${JSON.stringify(catalogHint)}

Instructions:
1. extracted_resume_text: Extract a clean, concise structured summary/transcript (under 2500 characters) of the resume's education, skills, projects, internships, and certifications.
2. portfolio_summary: Extract a clear numbered list of the student's built projects, internships, or lab work from the resume (1-2 lines each with tech stack and outcome). If none are listed, summarize their relevant coursework/labs clearly.
3. recommended_paths: Return 4 ranked career paths suited to this student's actual resume. For each path provide path_slug (kebab-case), path_name, summary, salary_range (e.g. "₹8L – ₹18L / yr"), demand_level ("Very High", "High", or "Growing"), match_score (0-100), plain-language reasoning citing specific resume evidence, 2-4 short fit_signals, and 6 required_skills (technical/domain/soft, target_level 3 or 4, importance 2 or 3, market_frequency 65-96).
4. inferred_skills: Extract 6-12 concrete skills evidenced in the resume with category ("technical" | "domain" | "soft"), inferred_level (1-5), confidence (0-99), specific evidence quote/project, and project_proof_url (if a URL appears in resume, else "").
5. initial_roadmap: For the #1 top recommended career path, generate 6 sequenced milestones progressing from course -> project -> certification -> portfolio to close the student's missing or weak skills relative to that #1 path's required_skills. Every target_skill MUST match a skill_name in recommended_paths[0].required_skills.`;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (params.fileBase64 && params.mimeType) {
    parts.push({
      inlineData: {
        mimeType: params.mimeType,
        data: params.fileBase64,
      },
    });
  }
  if (params.resumeText?.trim()) {
    parts.push({
      text: `Resume Text Provided:\n${params.resumeText.slice(0, 12000)}`,
    });
  }
  parts.push({ text: textPrompt });

  const rawResponseText = await generateWithFastFallback({
    ai,
    contents: { parts },
    systemInstruction:
      "You are an expert technical career analyst for university students. Read the attached resume accurately and build an evidence-grounded career report across discovery, portfolio extraction, skill assessment, and a sequenced learning roadmap.",
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        extracted_resume_text: { type: Type.STRING },
        portfolio_summary: { type: Type.STRING },
        inferred_college: { type: Type.STRING },
        inferred_degree_year: { type: Type.STRING },
        recommended_paths: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              path_slug: { type: Type.STRING },
              path_name: { type: Type.STRING },
              summary: { type: Type.STRING },
              salary_range: { type: Type.STRING },
              demand_level: { type: Type.STRING },
              match_score: { type: Type.INTEGER },
              reasoning: { type: Type.STRING },
              fit_signals: { type: Type.ARRAY, items: { type: Type.STRING } },
              required_skills: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    skill_name: { type: Type.STRING },
                    category: { type: Type.STRING },
                    target_level: { type: Type.INTEGER },
                    importance: { type: Type.INTEGER },
                    market_frequency: { type: Type.INTEGER },
                  },
                  required: ["skill_name", "category", "target_level", "importance", "market_frequency"],
                },
              },
            },
            required: [
              "path_slug",
              "path_name",
              "summary",
              "salary_range",
              "demand_level",
              "match_score",
              "reasoning",
              "fit_signals",
              "required_skills",
            ],
          },
        },
        inferred_skills: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              skill_name: { type: Type.STRING },
              category: { type: Type.STRING },
              inferred_level: { type: Type.INTEGER },
              confidence: { type: Type.INTEGER },
              evidence: { type: Type.STRING },
              project_proof_url: { type: Type.STRING },
            },
            required: ["skill_name", "category", "inferred_level", "confidence", "evidence", "project_proof_url"],
          },
        },
        initial_roadmap: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            estimated_weeks: { type: Type.INTEGER },
            adaptation_note: { type: Type.STRING },
            milestones: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  type: { type: Type.STRING },
                  description: { type: Type.STRING },
                  target_skill: { type: Type.STRING },
                  estimated_hours: { type: Type.INTEGER },
                  difficulty_weight: { type: Type.INTEGER },
                  resource_hint: { type: Type.STRING },
                  deliverable: { type: Type.STRING },
                },
                required: [
                  "title",
                  "type",
                  "description",
                  "target_skill",
                  "estimated_hours",
                  "difficulty_weight",
                  "resource_hint",
                  "deliverable",
                ],
              },
            },
          },
          required: ["title", "estimated_weeks", "adaptation_note", "milestones"],
        },
      },
      required: [
        "extracted_resume_text",
        "portfolio_summary",
        "inferred_college",
        "inferred_degree_year",
        "recommended_paths",
        "inferred_skills",
        "initial_roadmap",
      ],
    },
  });

  const parsed = safeParseJson<FullResumeReportResult>(rawResponseText, {
    extracted_resume_text: params.resumeText || "",
    portfolio_summary: "",
    inferred_college: "",
    inferred_degree_year: "",
    recommended_paths: [],
    inferred_skills: [],
    initial_roadmap: {
      title: "Personalized Learning Roadmap",
      estimated_weeks: 8,
      adaptation_note: "Generated from resume analysis.",
      milestones: [],
    },
  });

  const validTypes: MilestoneType[] = ["course", "project", "certification", "portfolio"];
  return {
    ...parsed,
    recommended_paths: (parsed.recommended_paths || []).slice(0, 5).map((p) => ({
      ...p,
      demand_level: (["High", "Very High", "Growing"].includes(p.demand_level)
        ? p.demand_level
        : "High") as "High" | "Very High" | "Growing",
      required_skills: (p.required_skills || []).slice(0, 7).map((rs) => ({
        skill_name: rs.skill_name,
        category: (["technical", "domain", "soft"].includes(rs.category)
          ? rs.category
          : "technical") as SkillCategory,
        target_level: Math.max(3, Math.min(5, Math.round(rs.target_level || 4))),
        importance: Math.max(1, Math.min(3, Math.round(rs.importance || 2))),
        market_frequency: Math.max(50, Math.min(98, Math.round(rs.market_frequency || 75))),
      })),
    })),
    inferred_skills: (parsed.inferred_skills || []).map((s) => ({
      ...s,
      category: (["technical", "domain", "soft"].includes(s.category) ? s.category : "technical") as SkillCategory,
      inferred_level: Math.max(1, Math.min(5, Math.round(s.inferred_level || 1))),
      confidence: Math.max(25, Math.min(99, Math.round(s.confidence || 70))),
    })),
    initial_roadmap: {
      title: parsed.initial_roadmap?.title || "Personalized Learning Roadmap",
      estimated_weeks: Math.max(2, Math.min(24, parsed.initial_roadmap?.estimated_weeks || 8)),
      adaptation_note: parsed.initial_roadmap?.adaptation_note || "Sequenced from your resume analysis.",
      milestones: (parsed.initial_roadmap?.milestones || []).slice(0, 8).map((m) => ({
        ...m,
        type: validTypes.includes(m.type) ? m.type : "project",
        estimated_hours: Math.max(2, Math.min(40, m.estimated_hours || 8)),
        difficulty_weight: Math.max(1, Math.min(3, m.difficulty_weight || 2)),
      })),
    },
  };
}

export async function generateCareerDiscovery(params: {
  studentName: string;
  degreeYear: string;
  intake: IntakeAnswers;
  resumeText: string;
  portfolioSummary: string;
  availablePaths: CareerPath[];
}): Promise<DiscoveryRecommendation[]> {
  const ai = getClient();

  const pathCatalog = params.availablePaths.map((p) => ({
    slug: p.slug,
    name: p.name,
    summary: p.summary,
    key_skills: p.required_skills.map((s) => s.skill_name),
  }));

  const prompt = `You are a rigorous student career advisor. Recommend 4 distinct career paths that best fit this student's interests AND demonstrated evidence (resume + project portfolio).

Student Profile:
- Name: ${params.studentName}
- Education: ${params.degreeYear || "Undergraduate student"}
- Interest Intake:
  * What excites them: ${params.intake.excites}
  * Preferred work style: ${params.intake.work_style}
  * Self-described strengths: ${params.intake.strengths}
  * Domain curiosity: ${params.intake.domain_interest}
  * Weekly study hours: ${params.intake.weekly_hours}
  * Timeline: ${params.intake.goal_timeline}
- Resume Text: ${params.resumeText ? params.resumeText.slice(0, 4000) : "Not provided yet"}
- Project Portfolio Summary: ${params.portfolioSummary ? params.portfolioSummary.slice(0, 2500) : "Not provided yet"}

Available Career Path Catalog (prefer matching a catalog slug/name when it genuinely fits, OR create a well-structured custom path if the student's resume & interests fit a different role):
${JSON.stringify(pathCatalog)}

Return 4 ranked recommendations sorted highest match_score first. Each reasoning must explicitly cite concrete signals from their resume, project portfolio, or intake answers.`;

  const rawResponseText = await generateWithFastFallback({
    ai,
    contents: prompt,
    systemInstruction:
      "You return accurate, plain-language career path recommendations grounded strictly in the student's actual resume, project portfolio, and intake answers.",
    responseSchema: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          path_slug: { type: Type.STRING },
          path_name: { type: Type.STRING },
          summary: { type: Type.STRING },
          salary_range: { type: Type.STRING },
          demand_level: { type: Type.STRING },
          match_score: { type: Type.INTEGER },
          reasoning: { type: Type.STRING },
          fit_signals: { type: Type.ARRAY, items: { type: Type.STRING } },
          required_skills: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                skill_name: { type: Type.STRING },
                category: { type: Type.STRING },
                target_level: { type: Type.INTEGER },
                importance: { type: Type.INTEGER },
                market_frequency: { type: Type.INTEGER },
              },
              required: ["skill_name", "category", "target_level", "importance", "market_frequency"],
            },
          },
        },
        required: [
          "path_slug",
          "path_name",
          "summary",
          "salary_range",
          "demand_level",
          "match_score",
          "reasoning",
          "fit_signals",
          "required_skills",
        ],
      },
    },
  });

  const parsed = safeParseJson<DiscoveryRecommendation[]>(rawResponseText, []);
  return parsed.slice(0, 5).map((p) => ({
    ...p,
    demand_level: (["High", "Very High", "Growing"].includes(p.demand_level)
      ? p.demand_level
      : "High") as "High" | "Very High" | "Growing",
    required_skills: (p.required_skills || []).slice(0, 7).map((rs) => ({
      skill_name: rs.skill_name,
      category: (["technical", "domain", "soft"].includes(rs.category)
        ? rs.category
        : "technical") as SkillCategory,
      target_level: Math.max(3, Math.min(5, Math.round(rs.target_level || 4))),
      importance: Math.max(1, Math.min(3, Math.round(rs.importance || 2))),
      market_frequency: Math.max(50, Math.min(98, Math.round(rs.market_frequency || 75))),
    })),
  }));
}

export async function inferSkillsFromEvidence(params: {
  resumeText: string;
  portfolioSummary: string;
  targetPath: CareerPath | null;
}): Promise<InferredSkillResult[]> {
  const ai = getClient();

  const targetSkills = params.targetPath
    ? params.targetPath.required_skills.map((s) => `${s.skill_name} (${s.category})`)
    : [];

  const prompt = `Extract demonstrated skills from this student's resume and project portfolio summary.
Be honest and evidence-based: only infer a skill if there is concrete evidence in the resume text or project descriptions. If a target skill is NOT evidenced, do NOT fabricate high proficiency for it — either omit it or assign inferred_level 1 with clear note.

Target Career Path Skills to check carefully:
${targetSkills.length > 0 ? targetSkills.join(", ") : "General software, data, and engineering skills"}

Resume Text:
${params.resumeText ? params.resumeText.slice(0, 4500) : "None provided"}

Project Portfolio Summary:
${params.portfolioSummary ? params.portfolioSummary.slice(0, 2500) : "None provided"}

Scale for inferred_level: 1 (Novice/Mentioned), 2 (Beginner/Basic usage), 3 (Intermediate/Working project), 4 (Proficient/Production or multiple projects), 5 (Advanced).`;

  const rawResponseText = await generateWithFastFallback({
    ai,
    contents: prompt,
    systemInstruction:
      "Extract factual, evidence-backed skills from student resumes and project descriptions. Never invent skills without evidence.",
    responseSchema: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          skill_name: { type: Type.STRING },
          category: { type: Type.STRING },
          inferred_level: { type: Type.INTEGER },
          confidence: { type: Type.INTEGER },
          evidence: { type: Type.STRING },
          project_proof_url: { type: Type.STRING },
        },
        required: ["skill_name", "category", "inferred_level", "confidence", "evidence", "project_proof_url"],
      },
    },
  });

  const parsed = safeParseJson<InferredSkillResult[]>(rawResponseText, []);
  return parsed.map((item) => ({
    ...item,
    category: (["technical", "domain", "soft"].includes(item.category) ? item.category : "technical") as SkillCategory,
    inferred_level: Math.max(1, Math.min(5, Math.round(item.inferred_level || 1))),
    confidence: Math.max(20, Math.min(99, Math.round(item.confidence || 65))),
  }));
}

export async function generatePersonalizedRoadmap(params: {
  studentName: string;
  weeklyHours: number;
  targetPath: CareerPath;
  gaps: SkillGap[];
  existingSkills: StudentSkill[];
  previousMilestones?: RoadmapMilestone[];
  adaptationReason?: string;
}): Promise<GeneratedRoadmapPayload> {
  const ai = getClient();

  const openGaps = params.gaps.filter((g) => g.gap_severity !== "closed");
  const prompt = `Create a sequenced, milestone-based learning roadmap (NOT a flat course list) for a student pursuing "${params.targetPath.name}".

Student Weekly Study Budget: ${params.weeklyHours || 10} hours/week
Ranked Skill Gaps to Close:
${JSON.stringify(
  openGaps.map((g) => ({
    skill: g.skill_name,
    current_level: g.current_level,
    required_level: g.required_level,
    severity: g.gap_severity,
  }))
)}

Current Verified Strengths:
${params.existingSkills
  .filter((s) => s.reconciled_level >= 3)
  .map((s) => `${s.skill_name} (Level ${s.reconciled_level}/5)`)
  .join(", ") || "Starting fresh"}

${
  params.previousMilestones && params.previousMilestones.length > 0
    ? `Previous Roadmap Context (Reason for adaptation: ${params.adaptationReason || "Student progress / skipped milestones changed"}):
${JSON.stringify(
  params.previousMilestones.map((m) => ({
    title: m.title,
    target_skill: m.target_skill,
    status: m.status,
    type: m.type,
  }))
)}
Preserve completed topics as already achieved and generate the next 6 adapted milestones covering remaining gaps.`
    : "Generate 6 sequenced milestones progressing naturally from foundational courses -> practice projects -> certification -> flagship portfolio piece."
}

Every target_skill MUST match one of the target path's required skills: ${params.targetPath.required_skills
    .map((s) => s.skill_name)
    .join(", ")}.`;

  const rawResponseText = await generateWithFastFallback({
    ai,
    contents: prompt,
    systemInstruction:
      "Design practical, concrete learning roadmaps for university students. Order milestones from foundational skill closure to real portfolio deliverables.",
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        estimated_weeks: { type: Type.INTEGER },
        adaptation_note: { type: Type.STRING },
        milestones: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              type: { type: Type.STRING },
              description: { type: Type.STRING },
              target_skill: { type: Type.STRING },
              estimated_hours: { type: Type.INTEGER },
              difficulty_weight: { type: Type.INTEGER },
              resource_hint: { type: Type.STRING },
              deliverable: { type: Type.STRING },
            },
            required: [
              "title",
              "type",
              "description",
              "target_skill",
              "estimated_hours",
              "difficulty_weight",
              "resource_hint",
              "deliverable",
            ],
          },
        },
      },
      required: ["title", "estimated_weeks", "adaptation_note", "milestones"],
    },
  });

  const parsed = safeParseJson<GeneratedRoadmapPayload>(rawResponseText, {
    title: `${params.targetPath.name} Roadmap`,
    estimated_weeks: 8,
    adaptation_note: "Sequenced to close your highest-priority skill gaps first.",
    milestones: [],
  });
  const validTypes: MilestoneType[] = ["course", "project", "certification", "portfolio"];
  return {
    title: parsed.title || `${params.targetPath.name} Roadmap`,
    estimated_weeks: Math.max(2, Math.min(24, parsed.estimated_weeks || 8)),
    adaptation_note: parsed.adaptation_note || "Sequenced to close your highest-priority skill gaps first.",
    milestones: (parsed.milestones || []).slice(0, 8).map((m) => ({
      ...m,
      type: validTypes.includes(m.type) ? m.type : "project",
      estimated_hours: Math.max(2, Math.min(40, m.estimated_hours || 8)),
      difficulty_weight: Math.max(1, Math.min(3, m.difficulty_weight || 2)),
    })),
  };
}
