# JobSearch Engineering Fixes & Error Resolution Log

This document serves as the permanent, single source of truth for all architectural bugs, unexpected behaviors, root-cause analyses, and regression-prevention rules for the JobSearch platform. Every issue fixed is recorded here to guarantee that past problems are not reintroduced in future modifications or sessions.

---

## Quick Reference Index

| ID | Issue / Feature Area | Symptom | Status | Date |
|---|---|---|:---:|:---:|
| **ERR-001** | User Profile Preferences | Preferences modal forces Remote/Hybrid/On-Site checked on save/reopen when only Sponsorship was selected | **RESOLVED** | 2026-11-11 |
| **ERR-002** | User Profile Modal | `ReferenceError: Cannot access 'city' before initialization` inside `updateDynamicConstraintPreview` | **RESOLVED** | 2026-11-11 |
| **ERR-003** | AI Job Evaluation Gate | Silent postings with zero sponsorship mention (e.g. EY 4468935328) passed as `SUITABLE` | **RESOLVED** | 2026-11-11 |
| **ERR-004** | Orchestrator Sprint Scope | Sprints defaulted to local Michigan instead of Nationwide US when visa sponsorship was selected | **RESOLVED** | 2026-11-11 |
| **ERR-005** | Company Directory | Target company count stuck at 11 regardless of discovered companies; no cleanup mechanism | **RESOLVED** | 2026-11-10 |
| **ERR-006** | LinkedIn InMail & Chats | Sync button only retrieved mock dummy data instead of live recruiter conversations | **RESOLVED** | 2026-11-11 |

---

## Detailed Incident Reports

### ERR-001: Work Models Re-checking Themselves When Only Sponsorship Options Are Selected

* **Symptoms**:
  In *User Profile & Search Preferences*, when the candidate unchecks *Remote*, *Hybrid*, and *On-Site* to focus strictly on Visa Sponsorship across the US, clicking "Save Preferences" appears to succeed, but upon reopening the modal, *Remote*, *Hybrid*, and *On-Site* are checked again.
* **Root Cause**:
  1. In `src/ui/public/index.html` within `saveProfilePreferences()`, a fallback existed:
     ```javascript
     if (workModels.length === 0) {
       workModels = isNationwide ? ['remote', 'hybrid', 'on-site'] : ['remote', 'hybrid'];
     }
     ```
     This explicitly overrode the user's empty array selection `[]` and wrote `['remote', 'hybrid', 'on-site']` into `config/perfil.json`.
  2. In `loadProfileToEdit()`, a second fallback existed:
     ```javascript
     const rawModels = Array.isArray(prefs.work_models) ? prefs.work_models.map(m => m.toLowerCase()) : [];
     const models = rawModels.length > 0 ? rawModels : ['remote', 'hybrid'];
     ```
     This treated an empty array `[]` as non-existent and defaulted back to checking *Remote* and *Hybrid*.
* **Resolution**:
  - Removed the forced fallback in `saveProfilePreferences()`. If `workModels` is empty, save `work_models: []`.
  - In `loadProfileToEdit()`, distinguish between `undefined` (new profile) and `[]` (explicit empty selection). Only default to `['remote', 'hybrid']` if `prefs.work_models` is `undefined`.
  - In `orchestrator.ts` and `profile.ts`, empty `work_models` with `hasVisaReq` automatically maps to Nationwide USA with visa sponsorship.
* **Affected Files**:
  - `src/ui/public/index.html`
  - `config/perfil.json`
* **Regression Prevention Rule**:
  Never overwrite a user's empty collection choice (`[]`) with defaults when saving or loading. An explicit empty array is valid user state indicating no specific work model filter.

---

### ERR-002: ReferenceError in `updateDynamicConstraintPreview`

* **Symptoms**:
  Whenever the user toggled checkboxes in the preferences modal, dynamic preview did not update or threw JavaScript console errors.
* **Root Cause**:
  In `updateDynamicConstraintPreview()` in `src/ui/public/index.html`:
  ```javascript
  const isNationwide = Boolean(document.getElementById('pref-nationwide')?.checked || city.toLowerCase().includes('united states'));
  const zip = document.getElementById('pref-zip').value.trim() || '48307';
  const city = document.getElementById('pref-city').value.trim() || (isNationwide ? 'United States' : 'Detroit, MI');
  ```
  `city.toLowerCase()` was evaluated on line 1 before `const city` was initialized on line 3, triggering a Temporal Dead Zone (TDZ) `ReferenceError`.
* **Resolution**:
  Extracted `cityRaw` before evaluating `isNationwide`:
  ```javascript
  const zip = document.getElementById('pref-zip').value.trim() || '48307';
  const cityRaw = (document.getElementById('pref-city').value || '').trim();
  const isNationwide = Boolean(
    document.getElementById('pref-nationwide')?.checked ||
    cityRaw.toLowerCase().includes('united states') ||
    (requiresSponsorship && !isRemote && !isHybrid && !isOnsite)
  );
  const city = cityRaw || (isNationwide ? 'United States' : 'Detroit, MI');
  ```
* **Affected Files**:
  - `src/ui/public/index.html`
* **Regression Prevention Rule**:
  Always declare and read DOM values before deriving secondary boolean flags.

---

### ERR-003: Visa Sponsorship Gate Approving Silent Job Descriptions

* **Symptoms**:
  Jobs with no mention of visa sponsorship or immigration assistance (e.g. EY SAP-MES Manager `4468935328`) were scored `SUITABLE` even when the candidate strictly required visa sponsorship.
* **Root Cause**:
  In `src/services/ai.ts`, the prompt instruction stated:
  *"If the posting states visa sponsorship is provided/supported or does not prohibit it, this constraint is satisfied."*
  Because EY's posting did not say "No visa sponsorship", the evaluator assumed it was eligible.
* **Resolution**:
  - Removed "or does not prohibit it".
  - Enforced that when `sponsorshipRequired` is true, the posting **must contain explicit, affirmative evidence** of visa sponsorship (H-1B, TN, Green Card, or immigration assistance).
  - Silent postings are strictly rejected (`score <= 3.0`, `matches_constraints = false`, `status = 'REJECTED'`).
  - Added `${keyword} sponsorship` to the search term queue in `orchestrator.ts` to actively locate postings mentioning sponsorship.
* **Affected Files**:
  - `src/services/ai.ts`
  - `src/agent/orchestrator.ts`
* **Regression Prevention Rule**:
  For candidates requiring visa sponsorship, silence is NOT consent. Affirmative evidence is required.

---

### ERR-004: Orchestrator Defaulting to Local Metro During Sponsorship Sprints

* **Symptoms**:
  Terminal logs showed:
  `⚙️ Search Preferences: Phase 1: Local Michigan (Detroit, MI) ➔ Phase 2: Remote Follow-Up`
  even when the candidate had chosen nationwide sponsorship.
* **Root Cause**:
  Orchestrator checked `isNationwideUS`, but because `work_models` had been overwritten to `['remote', 'hybrid', 'on-site']` and `target_city_state` remained `"Detroit, MI"`, it resolved to the local Michigan two-phase plan.
* **Resolution**:
  - Updated orchestrator and candidate profile loaders so that `isNationwideUS` triggers if `nationwide_us` is true, or `target_city_state === 'United States'`, or if `hasVisaReq` is true with no specific work models.
  - Phase 1 directly executes: `Phase 1: Nationwide USA (Any Location in US with Visa Sponsorship)` targeting `"United States"`.
* **Affected Files**:
  - `src/agent/orchestrator.ts`
  - `src/services/profile.ts`
* **Regression Prevention Rule**:
  Keep orchestrator search phase determination synchronized with the candidate profile's `nationwide_us` flag.

---

### ERR-005: Company Directory Fixed at 11; No Cleanup Option

* **Symptoms**:
  The Target Companies directory showed only 11 companies even after dozens of jobs and companies were discovered in sprints. There was no way to purge non-target companies while preserving favorites.
* **Root Cause**:
  The UI relied on the static fallback `priority_targets` array (11 items) rather than merging discovered companies from evaluated jobs in the tracker.
* **Resolution**:
  - Merged `jobs.map(j => j.company)` with `priority_targets` into a dynamic distinct set.
  - Added favorite toggle (★) per company.
  - Added "Clean Companies" button that purges un-favorited companies while keeping all starred/favorite companies intact.
* **Affected Files**:
  - `src/ui/public/index.html`
  - `src/ui/server.ts`
* **Regression Prevention Rule**:
  Company directory counts must always be derived dynamically from live tracker state and priority targets.

---

### ERR-006: InMail & LinkedIn Chat Syncing Mock Data

* **Symptoms**:
  The LinkedIn chat page button "Sync LinkedIn Chats" only displayed simulated mock messages.
* **Root Cause**:
  LinkedIn Voyager messaging endpoints require live authenticated session cookies (`li_at` and `JSESSIONID`).
* **Resolution**:
  - Implemented interactive Connect LinkedIn Account modal allowing cookie entry or automated browser login session.
  - Stored credentials encrypted in profile config and integrated Voyager messaging API with AI draft generator.
* **Affected Files**:
  - `src/services/linkedinSession.ts`
  - `src/services/chat.ts`
  - `src/ui/public/index.html`
* **Regression Prevention Rule**:
  External authenticated APIs must always surface clear connection state banners and validate session cookie freshness.

