import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { CareerPath, IntakeAnswers, RequiredSkillSpec } from "../src/types.ts";

const DATA_DIR = path.resolve(process.cwd(), "data");
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const db = new DatabaseSync(path.join(DATA_DIR, "pathcraft.db"));
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, "hex");
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS students (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      college TEXT DEFAULT '',
      degree_year TEXT DEFAULT '',
      portfolio_summary TEXT DEFAULT '',
      linkedin_url TEXT DEFAULT '',
      resume_filename TEXT DEFAULT '',
      resume_text TEXT DEFAULT '',
      dashboard_mode TEXT NOT NULL DEFAULT 'modern',
      theme TEXT NOT NULL DEFAULT 'light',
      selected_path_id TEXT DEFAULT NULL,
      compare_path_id TEXT DEFAULT NULL,
      leaderboard_opt_in INTEGER NOT NULL DEFAULT 1,
      intake_json TEXT DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS career_paths (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      summary TEXT NOT NULL,
      salary_range TEXT NOT NULL,
      demand_level TEXT NOT NULL,
      required_skills_json TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'seeded'
    );

    CREATE TABLE IF NOT EXISTS career_suggestions (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      suggested_path_id TEXT NOT NULL,
      reasoning TEXT NOT NULL,
      fit_signals_json TEXT NOT NULL,
      match_score INTEGER NOT NULL,
      rank INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (suggested_path_id) REFERENCES career_paths(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS skills (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_skills (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      skill_id TEXT NOT NULL,
      skill_name TEXT NOT NULL,
      category TEXT NOT NULL,
      self_level INTEGER DEFAULT NULL,
      inferred_level INTEGER DEFAULT NULL,
      reconciled_level INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL,
      confidence INTEGER NOT NULL DEFAULT 70,
      evidence TEXT NOT NULL DEFAULT '',
      project_proof_url TEXT NOT NULL DEFAULT '',
      reconciliation_status TEXT NOT NULL DEFAULT 'aligned',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS skill_gaps (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      path_id TEXT NOT NULL,
      skill_name TEXT NOT NULL,
      category TEXT NOT NULL,
      current_level INTEGER NOT NULL,
      required_level INTEGER NOT NULL,
      gap_severity TEXT NOT NULL,
      market_demand_pct INTEGER NOT NULL,
      confidence_note TEXT NOT NULL,
      rank_order INTEGER NOT NULL,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS roadmaps (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      path_id TEXT NOT NULL,
      title TEXT NOT NULL,
      estimated_weeks INTEGER NOT NULL,
      adaptation_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS roadmap_milestones (
      id TEXT PRIMARY KEY,
      roadmap_id TEXT NOT NULL,
      sequence_no INTEGER NOT NULL,
      title TEXT NOT NULL,
      type TEXT NOT NULL,
      description TEXT NOT NULL,
      target_skill TEXT NOT NULL,
      estimated_hours INTEGER NOT NULL,
      difficulty_weight INTEGER NOT NULL DEFAULT 2,
      resource_hint TEXT NOT NULL DEFAULT '',
      deliverable TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'not_started',
      completed_at TEXT DEFAULT NULL,
      FOREIGN KEY (roadmap_id) REFERENCES roadmaps(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS readiness_scores (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      path_id TEXT NOT NULL,
      score INTEGER NOT NULL,
      skill_gap_closure INTEGER NOT NULL,
      roadmap_progress INTEGER NOT NULL,
      market_fit INTEGER NOT NULL,
      profile_verification INTEGER NOT NULL,
      band TEXT NOT NULL,
      score_date TEXT NOT NULL,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS engagement_log (
      student_id TEXT PRIMARY KEY,
      streak_count INTEGER NOT NULL DEFAULT 1,
      streak_freezes INTEGER NOT NULL DEFAULT 1,
      points INTEGER NOT NULL DEFAULT 50,
      level_name TEXT NOT NULL DEFAULT 'Beginner',
      badges_json TEXT NOT NULL DEFAULT '[]',
      last_active_date TEXT NOT NULL,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS peer_cohort (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      college TEXT NOT NULL,
      path_id TEXT NOT NULL,
      readiness_score INTEGER NOT NULL,
      points INTEGER NOT NULL,
      streak_count INTEGER NOT NULL,
      level_name TEXT NOT NULL
    );
  `);

  // Safe migration if database existed before portfolio_summary refactor
  const cols = db.prepare("PRAGMA table_info(students)").all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === "portfolio_summary")) {
    db.exec("ALTER TABLE students ADD COLUMN portfolio_summary TEXT DEFAULT '';");
  }

  seedCareerPathsAndPeers();
  seedDemoStudents();
}

export function ensureSkillCatalogEntry(skillName: string, category: string): string {
  const clean = skillName.trim();
  const existing = db
    .prepare("SELECT id FROM skills WHERE LOWER(name) = LOWER(?)")
    .get(clean) as { id: string } | undefined;
  if (existing) return existing.id;

  const id = `skill_${crypto.randomUUID().slice(0, 8)}`;
  db.prepare("INSERT INTO skills (id, name, category) VALUES (?, ?, ?)").run(
    id,
    clean,
    category || "technical"
  );
  return id;
}

function seedCareerPathsAndPeers(): void {
  const countRow = db.prepare("SELECT COUNT(*) as cnt FROM career_paths").get() as { cnt: number };
  if (countRow.cnt > 0) return;

  const paths: Array<{
    id: string;
    name: string;
    slug: string;
    summary: string;
    salary_range: string;
    demand_level: CareerPath["demand_level"];
    required_skills: RequiredSkillSpec[];
  }> = [
    {
      id: "path_ml_eng",
      name: "Machine Learning Engineer",
      slug: "machine-learning-engineer",
      summary:
        "Design, train, evaluate, and deploy production ML models and inference pipelines bridging data science and software engineering.",
      salary_range: "₹10L – ₹24L / yr",
      demand_level: "Very High",
      required_skills: [
        { skill_name: "Python", category: "technical", target_level: 4, importance: 3, market_frequency: 96 },
        { skill_name: "PyTorch / TensorFlow", category: "technical", target_level: 4, importance: 3, market_frequency: 89 },
        { skill_name: "Scikit-learn & Feature Engineering", category: "technical", target_level: 4, importance: 3, market_frequency: 84 },
        { skill_name: "SQL & Data Pipelines", category: "technical", target_level: 3, importance: 2, market_frequency: 81 },
        { skill_name: "MLOps & Model Serving (Docker / FastAPI)", category: "domain", target_level: 3, importance: 3, market_frequency: 76 },
        { skill_name: "Probability, Linear Algebra & Evaluation", category: "domain", target_level: 4, importance: 2, market_frequency: 78 },
        { skill_name: "Technical Experimentation & Communication", category: "soft", target_level: 3, importance: 2, market_frequency: 71 },
      ],
    },
    {
      id: "path_data_sci",
      name: "Data Scientist",
      slug: "data-scientist",
      summary:
        "Turn messy product, operational, and behavioural datasets into statistical models, A/B experiments, and executive decisions.",
      salary_range: "₹8L – ₹20L / yr",
      demand_level: "Very High",
      required_skills: [
        { skill_name: "Python", category: "technical", target_level: 4, importance: 3, market_frequency: 93 },
        { skill_name: "SQL & Analytical Queries", category: "technical", target_level: 4, importance: 3, market_frequency: 95 },
        { skill_name: "Statistical Hypothesis Testing", category: "domain", target_level: 4, importance: 3, market_frequency: 86 },
        { skill_name: "Pandas & Data Wrangling", category: "technical", target_level: 4, importance: 2, market_frequency: 88 },
        { skill_name: "Data Visualization & Storytelling", category: "soft", target_level: 4, importance: 2, market_frequency: 82 },
        { skill_name: "Scikit-learn & Predictive Modeling", category: "technical", target_level: 3, importance: 2, market_frequency: 79 },
      ],
    },
    {
      id: "path_fullstack_cloud",
      name: "Full-Stack Cloud Engineer",
      slug: "full-stack-cloud-engineer",
      summary:
        "Architect responsive web frontends, resilient REST/GraphQL APIs, relational databases, and automated cloud deployments.",
      salary_range: "₹8L – ₹22L / yr",
      demand_level: "Very High",
      required_skills: [
        { skill_name: "TypeScript & React", category: "technical", target_level: 4, importance: 3, market_frequency: 94 },
        { skill_name: "Node.js & REST API Design", category: "technical", target_level: 4, importance: 3, market_frequency: 90 },
        { skill_name: "PostgreSQL & Schema Design", category: "technical", target_level: 4, importance: 3, market_frequency: 85 },
        { skill_name: "Docker & Cloud Deployment (AWS / GCP)", category: "domain", target_level: 3, importance: 3, market_frequency: 83 },
        { skill_name: "Automated Testing & CI/CD", category: "domain", target_level: 3, importance: 2, market_frequency: 77 },
        { skill_name: "System Architecture & Trade-off Clarity", category: "soft", target_level: 3, importance: 2, market_frequency: 72 },
      ],
    },
    {
      id: "path_backend_sys",
      name: "Backend Systems Engineer",
      slug: "backend-systems-engineer",
      summary:
        "Build low-latency distributed services, data-intensive APIs, caching layers, and fault-tolerant storage systems.",
      salary_range: "₹9L – ₹25L / yr",
      demand_level: "High",
      required_skills: [
        { skill_name: "Go / Java / Node.js", category: "technical", target_level: 4, importance: 3, market_frequency: 92 },
        { skill_name: "Relational & NoSQL Databases", category: "technical", target_level: 4, importance: 3, market_frequency: 91 },
        { skill_name: "Distributed Systems & Caching (Redis / Kafka)", category: "domain", target_level: 3, importance: 3, market_frequency: 80 },
        { skill_name: "API Security & Auth Architecture", category: "domain", target_level: 3, importance: 2, market_frequency: 78 },
        { skill_name: "Observability & Performance Profiling", category: "domain", target_level: 3, importance: 2, market_frequency: 73 },
        { skill_name: "RFC Writing & Incident Communication", category: "soft", target_level: 3, importance: 2, market_frequency: 69 },
      ],
    },
    {
      id: "path_cybersec",
      name: "Cybersecurity Analyst",
      slug: "cybersecurity-analyst",
      summary:
        "Protect applications and cloud infrastructure via threat modeling, SIEM log triage, vulnerability testing, and incident response.",
      salary_range: "₹7L – ₹18L / yr",
      demand_level: "High",
      required_skills: [
        { skill_name: "Linux & Network Fundamentals (TCP/IP, DNS)", category: "technical", target_level: 4, importance: 3, market_frequency: 94 },
        { skill_name: "Application Security (OWASP Top 10)", category: "domain", target_level: 4, importance: 3, market_frequency: 88 },
        { skill_name: "Python / Bash Security Scripting", category: "technical", target_level: 3, importance: 2, market_frequency: 79 },
        { skill_name: "SIEM & Threat Detection", category: "domain", target_level: 3, importance: 3, market_frequency: 84 },
        { skill_name: "Cloud IAM & Zero-Trust Auditing", category: "domain", target_level: 3, importance: 2, market_frequency: 75 },
        { skill_name: "Clear Vulnerability Reporting", category: "soft", target_level: 4, importance: 2, market_frequency: 77 },
      ],
    },
    {
      id: "path_devops",
      name: "DevOps & Site Reliability Engineer",
      slug: "devops-sre-engineer",
      summary:
        "Automate build pipelines, Kubernetes orchestration, infrastructure-as-code, and 99.9% service reliability.",
      salary_range: "₹9L – ₹23L / yr",
      demand_level: "High",
      required_skills: [
        { skill_name: "Linux & Shell Scripting", category: "technical", target_level: 4, importance: 3, market_frequency: 93 },
        { skill_name: "Docker & Kubernetes", category: "technical", target_level: 4, importance: 3, market_frequency: 91 },
        { skill_name: "Terraform / Infrastructure as Code", category: "domain", target_level: 3, importance: 3, market_frequency: 84 },
        { skill_name: "CI/CD Pipelines (Automated Builds)", category: "technical", target_level: 4, importance: 2, market_frequency: 87 },
        { skill_name: "Prometheus & Grafana Monitoring", category: "domain", target_level: 3, importance: 2, market_frequency: 79 },
        { skill_name: "Cross-Team Reliability Collaboration", category: "soft", target_level: 3, importance: 2, market_frequency: 70 },
      ],
    },
    {
      id: "path_product_ui",
      name: "Frontend & Design Systems Engineer",
      slug: "product-ui-engineer",
      summary:
        "Craft accessible, high-performance web applications, component libraries, and interactive data visualizations.",
      salary_range: "₹7L – ₹19L / yr",
      demand_level: "High",
      required_skills: [
        { skill_name: "TypeScript & React", category: "technical", target_level: 4, importance: 3, market_frequency: 95 },
        { skill_name: "CSS Architecture & Accessibility (WCAG)", category: "technical", target_level: 4, importance: 3, market_frequency: 89 },
        { skill_name: "State Management & API Integration", category: "technical", target_level: 4, importance: 2, market_frequency: 86 },
        { skill_name: "Design Systems & Component Testing", category: "domain", target_level: 3, importance: 3, market_frequency: 78 },
        { skill_name: "Web Performance Optimization", category: "domain", target_level: 3, importance: 2, market_frequency: 74 },
        { skill_name: "Product Critique & UX Collaboration", category: "soft", target_level: 4, importance: 2, market_frequency: 80 },
      ],
    },
    {
      id: "path_embedded_iot",
      name: "Embedded & Edge IoT Engineer",
      slug: "embedded-iot-engineer",
      summary:
        "Build firmware in C/C++, interface microcontrollers with sensors/RTOS, and stream telemetry to cloud edge gateways.",
      salary_range: "₹6L – ₹17L / yr",
      demand_level: "Growing",
      required_skills: [
        { skill_name: "Embedded C / C++", category: "technical", target_level: 4, importance: 3, market_frequency: 95 },
        { skill_name: "Microcontrollers & RTOS (ESP32 / STM32)", category: "domain", target_level: 4, importance: 3, market_frequency: 88 },
        { skill_name: "Communication Protocols (MQTT, I2C, SPI)", category: "technical", target_level: 3, importance: 3, market_frequency: 84 },
        { skill_name: "Python Edge Telemetry & Testing", category: "technical", target_level: 3, importance: 2, market_frequency: 71 },
        { skill_name: "Hardware Debugging & Logic Analyzers", category: "domain", target_level: 3, importance: 2, market_frequency: 76 },
        { skill_name: "Technical Documentation", category: "soft", target_level: 3, importance: 2, market_frequency: 68 },
      ],
    },
  ];

  const insertPath = db.prepare(
    `INSERT INTO career_paths (id, name, slug, summary, salary_range, demand_level, required_skills_json, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'seeded')`
  );
  for (const p of paths) {
    insertPath.run(
      p.id,
      p.name,
      p.slug,
      p.summary,
      p.salary_range,
      p.demand_level,
      JSON.stringify(p.required_skills)
    );
    for (const s of p.required_skills) {
      ensureSkillCatalogEntry(s.skill_name, s.category);
    }
  }

  const peers = [
    { id: "peer_1", name: "Ananya Verma", college: "IIIT Hyderabad", path_id: "path_ml_eng", readiness_score: 82, points: 740, streak_count: 11, level_name: "Job Ready" },
    { id: "peer_2", name: "Rohan Kulkarni", college: "VIT Vellore", path_id: "path_ml_eng", readiness_score: 71, points: 510, streak_count: 6, level_name: "Builder" },
    { id: "peer_3", name: "Meera Iyer", college: "BITS Pilani", path_id: "path_ml_eng", readiness_score: 58, points: 340, streak_count: 4, level_name: "Explorer" },
    { id: "peer_4", name: "Kabir Sen", college: "DTU Delhi", path_id: "path_ml_eng", readiness_score: 43, points: 190, streak_count: 2, level_name: "Explorer" },
    { id: "peer_5", name: "Sneha Patel", college: "DAIICT Gandhinagar", path_id: "path_fullstack_cloud", readiness_score: 78, points: 620, streak_count: 9, level_name: "Builder" },
    { id: "peer_6", name: "Vikramaditya Rao", college: "RVCE Bengaluru", path_id: "path_fullstack_cloud", readiness_score: 64, points: 405, streak_count: 5, level_name: "Builder" },
    { id: "peer_7", name: "Ishita Bose", college: "Jadavpur University", path_id: "path_fullstack_cloud", readiness_score: 47, points: 230, streak_count: 3, level_name: "Explorer" },
    { id: "peer_8", name: "Devansh Mehta", college: "NIT Surathkal", path_id: "path_data_sci", readiness_score: 74, points: 540, streak_count: 7, level_name: "Builder" },
  ];

  const insertPeer = db.prepare(
    `INSERT INTO peer_cohort (id, name, college, path_id, readiness_score, points, streak_count, level_name)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const peer of peers) {
    insertPeer.run(
      peer.id,
      peer.name,
      peer.college,
      peer.path_id,
      peer.readiness_score,
      peer.points,
      peer.streak_count,
      peer.level_name
    );
  }
}

function seedDemoStudents(): void {
  const existing = db.prepare("SELECT COUNT(*) as cnt FROM students WHERE is_demo = 1").get() as { cnt: number };
  if (existing.cnt > 0) {
    // Ensure demo profiles have portfolio_summary populated if migrating from older seed
    db.prepare(
      `UPDATE students SET portfolio_summary = ? WHERE id = 'student_demo_aarav' AND (portfolio_summary IS NULL OR portfolio_summary = '')`
    ).run(
      "1. Crop Leaf Disease Classifier (Python, PyTorch, ResNet-18, Grad-CAM) — 93.4% validation accuracy.\n2. Credit Risk XGBoost Pipeline (Python, Scikit-learn, Pandas, SHAP).\n3. Campus Bus ETA Predictor (Pandas, Ridge Regression)."
    );
    db.prepare(
      `UPDATE students SET portfolio_summary = ? WHERE id = 'student_demo_priya' AND (portfolio_summary IS NULL OR portfolio_summary = '')`
    ).run(
      "1. Hostel Mess Tracker (TypeScript, React, Express REST API).\n2. ESP32 Power Monitor (Embedded C++, MQTT telemetry)."
    );
    return;
  }

  const now = new Date().toISOString();
  const demoPass = hashPassword("PathcraftDemo#2026");

  const aaravId = "student_demo_aarav";
  const aaravPortfolio =
    "1. Crop Leaf Disease Classifier (Python, PyTorch, ResNet-18, Grad-CAM) — 93.4% validation accuracy.\n2. Credit Risk XGBoost Pipeline (Python, Scikit-learn, Pandas, SHAP).\n3. Campus Bus ETA Predictor (Pandas, Ridge Regression).";

  const aaravIntake: IntakeAnswers = {
    excites: "Training models that solve messy real-world prediction problems and shipping them as working APIs.",
    work_style: "Deep focus prototyping with measurable benchmarks and iterative model tuning.",
    strengths: "Python scripting, mathematical intuition, debugging model overfitting.",
    domain_interest: "Applied Machine Learning, Healthcare & AgriTech AI",
    weekly_hours: 12,
    goal_timeline: "Internship / Placement Ready in 10 weeks",
  };

  db.prepare(
    `INSERT INTO students (
      id, name, email, password_hash, college, degree_year,
      portfolio_summary, linkedin_url, resume_filename, resume_text,
      dashboard_mode, theme, selected_path_id, compare_path_id, leaderboard_opt_in,
      intake_json, is_demo, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(
    aaravId,
    "Aarav Sharma",
    "aarav.demo@pathcraft.student",
    demoPass,
    "NIT Trichy",
    "B.Tech CSE · 3rd Year",
    aaravPortfolio,
    "https://linkedin.com/in/aarav-sharma-ml",
    "Aarav_Sharma_Resume_2026.pdf",
    "Aarav Sharma | B.Tech Computer Science (CGPA 8.6)\nProjects:\n- Crop Leaf Disease Detection (PyTorch, ResNet-18, 93.4% validation accuracy)\n- Credit Risk Scoring Pipeline (Python, Scikit-learn, Pandas, SHAP)\n- Campus Bus ETA Predictor (NumPy, Pandas, Linear Regression)\nSkills claimed: Python, PyTorch, Scikit-learn, SQL, Statistics, Communication.",
    "modern",
    "light",
    "path_ml_eng",
    "path_data_sci",
    1,
    JSON.stringify(aaravIntake),
    now,
    now
  );

  const insertSugg = db.prepare(
    `INSERT INTO career_suggestions (id, student_id, suggested_path_id, reasoning, fit_signals_json, match_score, rank, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertSugg.run(
    "sugg_aarav_1",
    aaravId,
    "path_ml_eng",
    "Your project portfolio shows deep Python modeling work including a PyTorch ResNet classifier and an XGBoost pipeline. Pairing your modeling strengths with MLOps/FastAPI serving directly matches your goal of shipping working AI APIs.",
    JSON.stringify(["3 Python ML projects in portfolio", "PyTorch + Scikit-learn evidence", "Prefers iterative model benchmarking"]),
    92,
    1,
    now
  );
  insertSugg.run(
    "sugg_aarav_2",
    aaravId,
    "path_data_sci",
    "Strong tabular analysis in your XGBoost and bus ETA projects aligns well with Data Science, though you currently lean more toward model engineering than business A/B experimentation.",
    JSON.stringify(["Pandas & SHAP analysis in portfolio", "Statistical modeling foundation", "Stronger build bias than BI reporting"]),
    84,
    2,
    now
  );
  insertSugg.run(
    "sugg_aarav_3",
    aaravId,
    "path_backend_sys",
    "If you want to pivot toward general software infrastructure, your Python fluency gives a base, but you will need deeper systems programming and database scaling experience.",
    JSON.stringify(["Python backend scripting potential", "Gap in distributed caching & SQL depth"]),
    63,
    3,
    now
  );

  const aaravSkills = [
    {
      name: "Python",
      cat: "technical",
      self: 4,
      inf: 4,
      rec: 4,
      src: "both",
      conf: 95,
      ev: "Primary language across all 3 portfolio projects and resume.",
      proof: "https://portfolio.example.edu/aarav/crop-leaf-resnet",
      status: "verified",
    },
    {
      name: "PyTorch / TensorFlow",
      cat: "technical",
      self: 3,
      inf: 4,
      rec: 4,
      src: "both",
      conf: 89,
      ev: "Implemented ResNet-18 training loop & Grad-CAM in Crop Leaf Disease Classifier.",
      proof: "https://portfolio.example.edu/aarav/crop-leaf-resnet",
      status: "verified",
    },
    {
      name: "Scikit-learn & Feature Engineering",
      cat: "technical",
      self: 4,
      inf: 4,
      rec: 4,
      src: "both",
      conf: 88,
      ev: "Built Credit Risk XGBoost pipeline with SHAP feature importance.",
      proof: "https://portfolio.example.edu/aarav/credit-risk-xgboost",
      status: "verified",
    },
    {
      name: "SQL & Data Pipelines",
      cat: "technical",
      self: 3,
      inf: 0,
      rec: 1,
      src: "self-reported",
      conf: 35,
      ev: "Listed SQL on resume, but zero SQL queries or database pipeline deliverables appear in your projects yet.",
      proof: "",
      status: "needs_review",
    },
    {
      name: "MLOps & Model Serving (Docker / FastAPI)",
      cat: "domain",
      self: 1,
      inf: 1,
      rec: 1,
      src: "both",
      conf: 78,
      ev: "Notebooks only; no Dockerfiles or REST inference endpoints found yet.",
      proof: "",
      status: "aligned",
    },
    {
      name: "Probability, Linear Algebra & Evaluation",
      cat: "domain",
      self: 3,
      inf: 3,
      rec: 3,
      src: "both",
      conf: 82,
      ev: "Validation metrics & Ridge regression documented in Campus Bus ETA Predictor.",
      proof: "https://portfolio.example.edu/aarav/campus-bus-eta",
      status: "aligned",
    },
    {
      name: "Technical Experimentation & Communication",
      cat: "soft",
      self: 3,
      inf: 3,
      rec: 3,
      src: "both",
      conf: 80,
      ev: "Clear experiment write-ups across portfolio projects.",
      proof: "",
      status: "aligned",
    },
  ];

  const insertSkill = db.prepare(
    `INSERT INTO student_skills (
      id, student_id, skill_id, skill_name, category, self_level, inferred_level,
      reconciled_level, source, confidence, evidence, project_proof_url, reconciliation_status, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const s of aaravSkills) {
    const skillId = ensureSkillCatalogEntry(s.name, s.cat);
    insertSkill.run(
      `ss_${crypto.randomUUID().slice(0, 8)}`,
      aaravId,
      skillId,
      s.name,
      s.cat,
      s.self,
      s.inf,
      s.rec,
      s.src,
      s.conf,
      s.ev,
      s.proof,
      s.status,
      now
    );
  }

  const aaravRoadmapId = "roadmap_demo_aarav";
  db.prepare(
    `INSERT INTO roadmaps (id, student_id, path_id, title, estimated_weeks, adaptation_note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    aaravRoadmapId,
    aaravId,
    "path_ml_eng",
    "Machine Learning Engineer — Production Readiness Plan",
    8,
    "Prioritizes SQL data pipelines and FastAPI/Docker model serving to bridge your notebook projects to production roles.",
    now,
    now
  );

  const insertMs = db.prepare(
    `INSERT INTO roadmap_milestones (
      id, roadmap_id, sequence_no, title, type, description, target_skill,
      estimated_hours, difficulty_weight, resource_hint, deliverable, status, completed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertMs.run("ms_aarav_1", aaravRoadmapId, 1, "Advanced Feature Engineering & Cross-Validation", "course", "Master leak-free sklearn ColumnTransformers, stratified k-fold, and hyperparameter tracking.", "Scikit-learn & Feature Engineering", 6, 1, "Scikit-learn User Guide + Kaggle Feature Engineering module", "Clean sklearn Pipeline module with unit tests", "completed", "2026-11-12T10:00:00Z");
  insertMs.run("ms_aarav_2", aaravRoadmapId, 2, "SQL Window Functions & Feature Store Queries", "course", "Close your SQL verification gap by writing time-window aggregations and cohort joins over raw event tables.", "SQL & Data Pipelines", 8, 2, "PostgreSQL Window Functions + Mode SQL Analytics Track", "Documented SQL feature-extraction scripts and query benchmarks", "in_progress", null);
  insertMs.run("ms_aarav_3", aaravRoadmapId, 3, "Containerized ML Inference Service (FastAPI + Docker)", "project", "Wrap your XGBoost credit-risk model inside a typed FastAPI endpoint with Pydantic validation and a multi-stage Dockerfile.", "MLOps & Model Serving (Docker / FastAPI)", 12, 3, "FastAPI Docs + Docker Official Python Best Practices", "Live /predict API service with Dockerfile and latency benchmark", "not_started", null);
  insertMs.run("ms_aarav_4", aaravRoadmapId, 4, "Experiment Tracking & Model Evaluation Rigor", "project", "Add precision-recall calibration, slice-based error analysis, and MLflow run logging to your ResNet vision project.", "Probability, Linear Algebra & Evaluation", 9, 2, "MLflow Quickstart + DeepLearning.AI Error Analysis notes", "Evaluation report Markdown + confusion matrix slices", "not_started", null);
  insertMs.run("ms_aarav_5", aaravRoadmapId, 5, "Cloud ML Deployment Certification Prep", "certification", "Validate cloud deployment literacy covering object storage, container registries, and IAM least-privilege roles.", "MLOps & Model Serving (Docker / FastAPI)", 14, 2, "Cloud Essentials Learning Track", "Verified practice exam score >= 80% or badge", "not_started", null);
  insertMs.run("ms_aarav_6", aaravRoadmapId, 6, "End-to-End Capstone: Real-Time Drift Monitor & Portfolio Case Study", "portfolio", "Publish an architecture diagram, SQL ETL pipeline, FastAPI endpoint, and load-test summary in one flagship portfolio case study.", "Technical Experimentation & Communication", 16, 3, "Made With ML MLOps Architecture Guide", "Flagship portfolio case study with live demo walkthrough", "not_started", null);

  const insertScore = db.prepare(
    `INSERT INTO readiness_scores (
      id, student_id, path_id, score, skill_gap_closure, roadmap_progress, market_fit, profile_verification, band, score_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertScore.run("rs_aarav_1", aaravId, "path_ml_eng", 42, 34, 0, 58, 70, "Developing", "2026-11-01");
  insertScore.run("rs_aarav_2", aaravId, "path_ml_eng", 49, 44, 0, 62, 85, "Developing", "2026-11-08");
  insertScore.run("rs_aarav_3", aaravId, "path_ml_eng", 58, 56, 15, 68, 88, "Developing", "2026-11-15");
  insertScore.run("rs_aarav_4", aaravId, "path_ml_eng", 64, 65, 22, 74, 90, "Near Ready", "2026-11-22");

  db.prepare(
    `INSERT INTO engagement_log (student_id, streak_count, streak_freezes, points, level_name, badges_json, last_active_date)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(aaravId, 5, 1, 420, "Builder", JSON.stringify(["Verified Profile", "First Gap Closed", "Discovery Complete"]), "2026-11-27");

  const insertGap = db.prepare(
    `INSERT INTO skill_gaps (
      id, student_id, path_id, skill_name, category, current_level, required_level,
      gap_severity, market_demand_pct, confidence_note, rank_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertGap.run("gap_a_1", aaravId, "path_ml_eng", "MLOps & Model Serving (Docker / FastAPI)", "domain", 1, 3, "critical", 76, "High-confidence gap: no container or API serving evidence in resume/portfolio.", 1);
  insertGap.run("gap_a_2", aaravId, "path_ml_eng", "SQL & Data Pipelines", "technical", 1, 3, "critical", 81, "Unverified claim: listed on resume but absent from project evidence.", 2);
  insertGap.run("gap_a_3", aaravId, "path_ml_eng", "Probability, Linear Algebra & Evaluation", "domain", 3, 4, "minor", 78, "Needs structured error-slice analysis to reach production level 4.", 3);
  insertGap.run("gap_a_4", aaravId, "path_ml_eng", "Technical Experimentation & Communication", "soft", 3, 4, "minor", 71, "Strong write-ups; add system architecture diagrams.", 4);
  insertGap.run("gap_a_5", aaravId, "path_ml_eng", "Python", "technical", 4, 4, "closed", 96, "Verified across 3 portfolio projects.", 5);
  insertGap.run("gap_a_6", aaravId, "path_ml_eng", "PyTorch / TensorFlow", "technical", 4, 4, "closed", 89, "Verified by Crop Leaf Disease Classifier.", 6);
  insertGap.run("gap_a_7", aaravId, "path_ml_eng", "Scikit-learn & Feature Engineering", "technical", 4, 4, "closed", 84, "Verified by Credit Risk XGBoost pipeline.", 7);

  const priyaId = "student_demo_priya";
  const priyaPortfolio =
    "1. Hostel Mess Tracker (TypeScript, React, Express REST API).\n2. ESP32 Power Monitor (Embedded C++, MQTT telemetry).";

  db.prepare(
    `INSERT INTO students (
      id, name, email, password_hash, college, degree_year,
      portfolio_summary, linkedin_url, resume_filename, resume_text,
      dashboard_mode, theme, selected_path_id, compare_path_id, leaderboard_opt_in,
      intake_json, is_demo, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(
    priyaId,
    "Priya Nair",
    "priya.demo@pathcraft.student",
    demoPass,
    "COEP Technological University, Pune",
    "B.Tech ECE · 4th Year",
    priyaPortfolio,
    "https://linkedin.com/in/priya-nair-dev",
    "Priya_Nair_CV.pdf",
    "Priya Nair | B.Tech Electronics & Telecommunication\nProjects: Hostel Mess Tracker (React, TypeScript, Express), ESP32 Power Monitor (C++, MQTT).\nSkills: TypeScript, React, Node.js, C++, Docker, PostgreSQL.",
    "classic",
    "light",
    "path_fullstack_cloud",
    "path_embedded_iot",
    1,
    JSON.stringify({
      excites: "Shipping clean web interfaces backed by reliable APIs and cloud deployments.",
      work_style: "Collaborative full-stack product delivery.",
      strengths: "Frontend UI engineering, rapid prototyping.",
      domain_interest: "SaaS Products & Cloud Web Platforms",
      weekly_hours: 10,
      goal_timeline: "Full-time SWE role in 3 months",
    }),
    now,
    now
  );

  insertSugg.run("sugg_priya_1", priyaId, "path_fullstack_cloud", "Your TypeScript/Express web project shows an active shift from ECE firmware into web product engineering. Strengthening PostgreSQL and Docker deployment closes the gap to full-stack roles.", JSON.stringify(["TypeScript & React project", "Express API experience", "Clear SaaS product interest"]), 89, 1, now);
  insertSugg.run("sugg_priya_2", priyaId, "path_embedded_iot", "Your C++ and MQTT ESP32 project is strong evidence for Edge IoT, making it a solid backup specialization.", JSON.stringify(["C++ firmware & MQTT project", "ECE academic background"]), 79, 2, now);

  const priyaSkills = [
    { name: "TypeScript & React", cat: "technical", self: 4, inf: 4, rec: 4, src: "both", conf: 92, ev: "Built Hostel Mess Tracker in TypeScript & React.", proof: "https://portfolio.example.edu/priya/hostel-mess-tracker", status: "verified" },
    { name: "Node.js & REST API Design", cat: "technical", self: 3, inf: 3, rec: 3, src: "both", conf: 84, ev: "Express backend routes in Hostel Mess Tracker.", proof: "https://portfolio.example.edu/priya/hostel-mess-tracker", status: "aligned" },
    { name: "PostgreSQL & Schema Design", cat: "technical", self: 3, inf: 1, rec: 1, src: "self-reported", conf: 40, ev: "Listed PostgreSQL on CV, but Hostel Mess Tracker uses flat JSON storage.", proof: "", status: "needs_review" },
    { name: "Docker & Cloud Deployment (AWS / GCP)", cat: "domain", self: 2, inf: 0, rec: 1, src: "self-reported", conf: 35, ev: "Claimed Docker familiarity; no container or cloud deploy evidence listed yet.", proof: "", status: "needs_review" },
    { name: "Automated Testing & CI/CD", cat: "domain", self: 1, inf: 1, rec: 1, src: "both", conf: 80, ev: "No automated test suites or CI pipelines found yet.", proof: "", status: "aligned" },
    { name: "System Architecture & Trade-off Clarity", cat: "soft", self: 3, inf: 3, rec: 3, src: "both", conf: 78, ev: "Clear project architecture notes on CV.", proof: "", status: "aligned" },
  ];
  for (const s of priyaSkills) {
    const skillId = ensureSkillCatalogEntry(s.name, s.cat);
    insertSkill.run(`ss_${crypto.randomUUID().slice(0, 8)}`, priyaId, skillId, s.name, s.cat, s.self, s.inf, s.rec, s.src, s.conf, s.ev, s.proof, s.status, now);
  }

  const priyaRoadmapId = "roadmap_demo_priya";
  db.prepare(
    `INSERT INTO roadmaps (id, student_id, path_id, title, estimated_weeks, adaptation_note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(priyaRoadmapId, priyaId, "path_fullstack_cloud", "Full-Stack Cloud Engineer — Production Readiness Plan", 7, "Focused on relational Postgres modeling, containerized deployments, and automated CI tests.", now, now);

  insertMs.run("ms_priya_1", priyaRoadmapId, 1, "PostgreSQL Schema Normalization & Indexing", "course", "Migrate flat JSON storage to normalized Postgres tables with foreign keys and composite indexes.", "PostgreSQL & Schema Design", 7, 2, "Postgres Tutorial + Relational Modeling patterns", "ER diagram + SQL migration scripts", "completed", "2026-11-18T10:00:00Z");
  insertMs.run("ms_priya_2", priyaRoadmapId, 2, "Dockerize Full-Stack App + Cloud Deploy", "project", "Write multi-stage Dockerfile and deploy Hostel Mess Tracker with managed Postgres env vars.", "Docker & Cloud Deployment (AWS / GCP)", 10, 3, "Docker Compose + Cloud Run quickstart", "Live deployed URL + Dockerfile", "in_progress", null);
  insertMs.run("ms_priya_3", priyaRoadmapId, 3, "API Integration Tests & Automated CI", "project", "Add Vitest/Supertest API suites running automatically on every build.", "Automated Testing & CI/CD", 8, 2, "Vitest + Supertest integration guide", "Passing automated API test suite", "not_started", null);
  insertMs.run("ms_priya_4", priyaRoadmapId, 4, "Cloud Developer Foundations Certification Prep", "certification", "Complete cloud networking, IAM, and serverless architecture certification prep.", "Docker & Cloud Deployment (AWS / GCP)", 12, 2, "Cloud Foundations Course Track", "Verified completion badge", "not_started", null);

  insertScore.run("rs_priya_1", priyaId, "path_fullstack_cloud", 40, 35, 0, 48, 80, "Developing", "2026-11-10");
  insertScore.run("rs_priya_2", priyaId, "path_fullstack_cloud", 52, 46, 22, 58, 86, "Developing", "2026-11-21");

  db.prepare(
    `INSERT INTO engagement_log (student_id, streak_count, streak_freezes, points, level_name, badges_json, last_active_date)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(priyaId, 2, 1, 210, "Explorer", JSON.stringify(["Verified Profile", "Discovery Complete"]), "2026-11-26");

  insertGap.run("gap_p_1", priyaId, "path_fullstack_cloud", "PostgreSQL & Schema Design", "technical", 1, 4, "critical", 85, "Claimed on CV; no relational queries in projects yet.", 1);
  insertGap.run("gap_p_2", priyaId, "path_fullstack_cloud", "Docker & Cloud Deployment (AWS / GCP)", "domain", 1, 3, "critical", 83, "No container or cloud configs evidenced yet.", 2);
  insertGap.run("gap_p_3", priyaId, "path_fullstack_cloud", "Automated Testing & CI/CD", "domain", 1, 3, "moderate", 77, "Needs test suite & CI pipeline.", 3);
  insertGap.run("gap_p_4", priyaId, "path_fullstack_cloud", "Node.js & REST API Design", "technical", 3, 4, "minor", 90, "Solid Express starter; add auth & validation.", 4);
  insertGap.run("gap_p_5", priyaId, "path_fullstack_cloud", "TypeScript & React", "technical", 4, 4, "closed", 94, "Verified in Hostel Mess Tracker.", 5);
}
