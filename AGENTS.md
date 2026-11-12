# AGENTS.md — JobSearch Engineering Instructions for AI Agents

Welcome to **JobSearch**, an enterprise agentic career automation platform. All AI coding assistants working in this repository (Antigravity, Claude Code, Codex, Cursor, etc.) must strictly adhere to the following rules and protocols.

---

## 1. Mandatory Bug & Fix Protocol (Never Repeat Past Mistakes)

To guarantee that past bugs are never reintroduced in future sessions or code modifications:

### A. Pre-Task Verification (Read First)
Before starting any bug fix, refactor, or feature modification:
1. **Consult [`docs/FIXES_AND_ERRORS_LOG.md`](file:///Users/adrian/Development/JobSearch/docs/FIXES_AND_ERRORS_LOG.md)** to verify if the area you are touching has past documented incidents.
2. **Check the Regression Prevention Rules** in that log to ensure your planned change does not undo a previous fix.

### B. Post-Fix Documentation (Log Every Fix)
Whenever you diagnose and resolve any bug, regression, unexpected behavior, or configuration failure:
1. **Add a new incident entry to [`docs/FIXES_AND_ERRORS_LOG.md`](file:///Users/adrian/Development/JobSearch/docs/FIXES_AND_ERRORS_LOG.md)** using the next sequential ID (`ERR-XXX`).
2. Document all 4 mandatory sections:
   - **Symptom & Trigger**: What failed and what the user saw.
   - **Root Cause Analysis**: Why it happened technically.
   - **Exact Fix & Files Changed**: What code changed and why.
   - **Regression Prevention Rule**: The invariant rule to stop future agents from re-breaking it.
3. Commit the updated log together with your code changes.

---

## 2. Core Architectural Invariants

### 1. User Preference Integrity (Do Not Force Defaults Over Explicit User Input)
* **Empty Collections are Valid User State**: If a candidate unchecks all work models (*Remote*, *Hybrid*, *On-Site*), save `work_models: []`. **NEVER** write a fallback like `if (workModels.length === 0) workModels = ['remote', 'hybrid']` that quietly reverses the user's explicit choice (`ERR-001`).
* **Modal Population**: When populating form fields from JSON, distinguish between `undefined` (new profile) and `[]` (intentional empty selection). Only apply defaults when the field is genuinely missing or `undefined`.

### 2. Visa Sponsorship Enforcement
* **Affirmative Evidence Required**: When a candidate requires visa sponsorship (`visa_sponsorship: true`), job descriptions **MUST** contain explicit, affirmative evidence of visa or immigration assistance (e.g., H-1B, TN, Green Card, or immigration support) (`ERR-003`).
* **Silence is NOT Consent**: Any job description that has no mention of visa or immigration sponsorship whatsoever must be **REJECTED** (`score <= 3.0`, `matches_constraints: false`, `status: 'REJECTED'`).
* **Preserve Standard Flow**: When `visa_sponsorship: false`, standard candidate evaluation proceeds with zero penalties or sponsorship constraints.

### 3. Search Scope & Location Targeting
* **Nationwide USA Mode**: When a candidate requires visa sponsorship and has no specific local metro restriction (or has checked *Open to Any Location in USA*), the search engine and orchestrator MUST target Nationwide USA (`"United States"` and `"Remote"`) across all 50 states (`ERR-004`).
* **Proximity Radius**: For local searches, ensure radius filtering respects the candidate's target ZIP/city before evaluating on-site/hybrid roles.

### 4. Company Directory & Favorites
* **Dynamic Company Count**: Company counts must always be derived dynamically by merging discovered companies from evaluated jobs with priority targets. Never hardcode to a fixed fallback like 11 (`ERR-005`).
* **Favorite Preservation**: Any cleanup operation must preserve companies marked as favorites (★).

### 5. Deployment & Verification Discipline
Whenever modifying code:
1. **Compile**: Run `npm run build` locally and ensure 0 TypeScript errors.
2. **Synchronize**: Sync `dist/`, `src/`, `config/`, and `docs/` to the remote execution server (`10.0.0.132`).
3. **Restart**: Restart PM2 process `job-dashboard` (`pm2 restart job-dashboard`).
4. **Verify**: Verify the live API and dashboard before reporting completion to the user.

---

## 3. Skill & Process References

* **Debugging**: Follow [`debugging-and-error-recovery`](file:///Users/adrian/Development/JobSearch/.agents/skills/debugging-and-error-recovery/SKILL.md) (Stop-the-Line rule).
* **Documentation**: Follow [`documentation-and-adrs`](file:///Users/adrian/Development/JobSearch/.agents/skills/documentation-and-adrs/SKILL.md) for technical decisions.
* **Testing**: Follow [`test-driven-development`](file:///Users/adrian/Development/JobSearch/.agents/skills/test-driven-development/SKILL.md) to add regression test coverage.

