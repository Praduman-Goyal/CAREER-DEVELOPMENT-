# Pathcraft

**Self-Service Student Career Readiness & Learning Roadmap Companion**

Pathcraft helps students bridge the gap between uncertain career interests, scattered coursework/projects, and verified job readiness by combining multimodal AI resume analysis, evidence-based skill reconciliation, market-aligned skill gap detection, and an adaptive learning roadmap.

---

## Project Overview & Problem Solved

Students and early-career graduates often face three recurring challenges:
- **Generic course recommendations without direction:** Learning platforms suggest isolated tutorials without mapping them to specific career roles or a student's existing background.
- **Unverified self-assessments:** Students frequently overestimate or underestimate their skills when self-rating without comparing against actual project or resume proof.
- **Static plans that break easily:** Fixed study checklists do not adapt when a student falls behind, skips a milestone, or proves a skill through a new project.

**How Pathcraft solves this:**
Pathcraft creates a closed-loop workflow inside a single student workspace:
1. Reads an uploaded resume (PDF, TXT, or Markdown) or pasted profile to extract a structured **Project Portfolio** and **Career Discovery** report.
2. Reconciles **self-rated skills** against **AI-inferred evidence** so discrepancies surface honestly for verification.
3. Calculates **Market Skill Gaps** and a live **0–100 Career Readiness Score**.
4. Generates and dynamically adapts a **Sequenced Learning Roadmap** of courses, practice projects, certifications, and portfolio deliverables.

---

## Key Features

- **Multimodal AI Resume Reader & Report Builder:** Upload a PDF, TXT, or Markdown resume (or paste resume text) to automatically extract a Project Portfolio summary, fitting career paths, inferred skills, initial skill gaps, and a starter roadmap.
- **Career Path Discovery & Side-by-Side Comparison:** Matches personal interests, work style, strengths, and weekly study hours against career paths with match scores, market demand, salary bands, and reasoning, plus 2-path side-by-side comparison.
- **Honest Skill Assessment & Evidence Reconciliation:** Compare 0–5 self-ratings with AI-extracted evidence, flag discrepancies needing review, attach project proof URLs, or adjust proficiency levels cleanly.
- **Market Skill Gap Analysis:** Prioritizes open gaps (`Critical`, `Moderate`, `Minor`, `Closed`) against target role skill levels and industry demand percentages.
- **Adaptive Learning Roadmap:** Generates sequenced milestones across courses, projects, certifications, and portfolio pieces—and supports AI re-sequencing when pace or priorities change while preserving completed work.
- **Dual Presentation Modes & Theme Support:** Switch between **Modern Mode** (visual skill-tree, daily streaks, streak freezes, XP, badges, and opt-in peer cohort ranking) and **Classic Mode** (distraction-free milestone checklist), in Light or Dark theme.
- **Persistent Student Accounts & DPDP Controls:** Built-in email/password registration and sign-in (`scrypt` password hashing, SQLite persistence across reloads), realistic demo student profiles, live toast notifications for background tasks, JSON data export, and permanent account deletion.

---

## Tech Stack Used

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Motion
- **Backend:** Node.js, Express, `tsx`
- **Database:** Embedded SQLite (`node:sqlite` with WAL mode & cascading foreign keys)
- **AI Integration:** `@google/genai` (Google Gemini API with structured JSON schema outputs and multimodal PDF/text analysis)

---
## Pathcraft Link : https://pathcraft-01.ai.studio/
##
**Video Link : https://drive.google.com/file/d/1Fo494pJaKZZXpxWn4Fpjn-hCIlyeej3N/view?usp=drive_link

## How to Run the Project

### Prerequisites
- **Node.js** (v22+ recommended, with built-in `node:sqlite`)
- **Gemini API Key** (`GEMINI_API_KEY`)

### Setup & Development

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Set `GEMINI_API_KEY` in your environment or a local `.env` file:
   ```bash
   GEMINI_API_KEY=your_gemini_api_key_here
   ```

3. **Start the development server (runs Express API + Vite on port 3000):**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

### Production Build & Type Check
- **Type-check / Lint:**
  ```bash
  npm run lint
  ```
- **Build frontend assets:**
  ```bash
  npm run build
  ```
- **Run server:**
  ```bash
  npm start
  ```

---

## AI Tools Used & Their Contribution

Pathcraft uses the **Google Gemini API (`@google/genai`)** with structured JSON output schemas (`server/gemini.ts`) and automatic fast-model fallback to power four core workflows:

1. **Multimodal Resume & Portfolio Analysis (`/api/ai/analyze-resume`):**
   - Reads uploaded PDF documents natively alongside plain-text/Markdown resumes.
   - Extracts a concise **Project Portfolio Summary**, infers demonstrated skill levels with evidence citations, suggests 3–5 matching career paths (including custom AI-generated paths when needed), and builds an initial milestone roadmap.
2. **Career Path Discovery (`/api/ai/career-discovery`):**
   - Combines a student's interest intake (exciting problems, work style, strengths, domain curiosity, weekly hours, timeline) with their resume and portfolio to rank fitting career paths and explain fit signals.
3. **Evidence-Based Skill Inference (`/api/ai/infer-skills`):**
   - Audits resume and portfolio text to infer verified skill proficiency levels (`0–5`), confidence scores, and evidence strings that reconcile against student self-ratings.
4. **Personalized Roadmap Generation & Adaptation (`/api/ai/generate-roadmap`, `/api/ai/adapt-roadmap`):**
   - Sequences actionable courses, hands-on projects, certifications, and portfolio deliverables targeted specifically to open skill gaps, and dynamically re-plans remaining steps around skipped milestones or schedule changes while keeping completed milestones intact.
5. 
