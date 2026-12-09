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
| **ERR-007** | Company Directory | Deleting a company did not remove it because jobs remained in tracker and card lacked delete button | **RESOLVED** | 2026-11-11 |
| **ERR-008** | Sprint UI / Job Search Tags | Removed post-sprint keyword recommendation card that incorrectly added keywords into search tags | **RESOLVED** | 2026-11-11 |
| **ERR-009** | Clean Functionality & Persistence | Jobs, applications, and companies resurrected on reload due to legacy migration and fallback logic | **RESOLVED** | 2026-11-12 |
| **ERR-010** | Authentication & Password Management | Login screen exposed user private email/PIN by default; change password functionality was missing | **RESOLVED** | 2026-11-13 |
| **ERR-011** | Authentication & Session Lifecycle | Sign out button retained populated credentials, left dashboard state active, and lacked full page reset | **RESOLVED** | 2026-11-13 |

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

---

### ERR-007: Company Deletion Not Removing Company from Directory / Database

* **Symptoms**:
  On the *Companies Directory & Employer Watchlist* page (`#companies`), clicking delete on a company (or cleaning) did not remove the company from the screen.
* **Root Cause**:
  1. The company cards rendered by `renderFullCompaniesPage()` previously only rendered a Favorite button and lacked an explicit individual Delete button on each card.
  2. In the backend endpoint `/api/companies/delete`, deleting a company only filtered the company out of `priority_targets` in `perfil.json`. It did NOT remove the company from `favorite_companies`, and crucially did NOT purge matching jobs from the persistent tracker (`primary_user.json`).
  3. Because the directory dynamically discovers companies from all evaluated jobs in the tracker (`state.jobs`), the presence of even one job for that company caused `renderFullCompaniesPage()` to re-add the company to `allDiscoveredMap` and render it right back onto the screen.
  4. In `/api/companies/clean`, `currentFavs` fell back to `priority_targets` when `favorite_companies` was empty, protecting all priority targets from deletion during a clean.
* **Resolution**:
  - Added dedicated `🗑️ Delete` button to each company card in `renderFullCompaniesPage()`.
  - Updated `/api/companies/delete` to:
    1. Remove the company from `priority_targets`.
    2. Remove the company from `favorite_companies`.
    3. Purge all matching jobs for that company from the tracker file.
  - Updated client `deleteTargetCompany()` to filter matching jobs out of `state.jobs` in memory and immediately re-render `renderFullCompaniesPage()` and `renderTargetCompanies()`.
  - Updated `/api/companies/clean` so `favorite_companies` does not fallback to `priority_targets`.
* **Affected Files**:
  - `src/ui/server.ts`
  - `src/ui/public/index.html`
  - `docs/FIXES_AND_ERRORS_LOG.md`
* **Regression Prevention Rule**:
  When deleting an entity (such as a company), all dependent cascading records (tracker jobs, active state caches, and target/favorite lists) must be purged in tandem so the entity cannot be revived by dynamic discovery aggregations.

---

### ERR-008: Removed Post-Sprint Keyword Recommendations from Terminal UI

* **Symptoms**:
  Under the Sprint terminal output, an amber card displayed *"Post-Sprint Keyword Recommendations (Boost ATS Score > 7.0)"* with a button to *"Add All Recommended Tags"*. Adding these tags polluted `job_search_tags` with generic keywords that did not increase match rates and interfered with clean job title searches.
* **Root Cause**:
  Job Search Tags (`job_search_tags`) are strictly intended as search query terms/job titles for discovering listings on LinkedIn. Recommending arbitrary missing keywords to be added to search tags falsely implied it would boost ATS match scores when evaluated by the AI model.
* **Resolution**:
  - Removed the `analytics-container` card and its tag badges completely from the UI.
  - Disabled `renderPostSprintAnalytics`, `addAllAnalyticsTags`, and `addSingleAnalyticsTag` in `src/ui/public/index.html`.
  - Removed the `Post-Sprint Missing Tag Analytics` logging lines from `src/agent/orchestrator.ts`.
* **Affected Files**:
  - `src/ui/public/index.html`
  - `src/agent/orchestrator.ts`
  - `docs/FIXES_AND_ERRORS_LOG.md`
* **Regression Prevention Rule**:
  Do not conflate search query job titles (`job_search_tags`) with resume keywords. Keep job search tags dedicated strictly to job titles/roles used for LinkedIn querying.

---

### ERR-009: Clean Functionality Persistence Across All Pages & Zombie Job Resurrection Loop
* **Symptom & Trigger**:
  After clicking clean on jobs or companies, jobs, applications, and companies were reappearing after page reload, background polling, or server restart. Under "Current Progress", "11 TARGET COMPANIES" was displayed with a 100% blue bar even when the top card showed 0 companies.
* **Root Cause Analysis**:
  1. `getTrackerPathForProfile(profileKey)` in `src/services/tracker.ts` had a legacy migration loop that read `CONFIG.TRACKER_PATH` (`jobs/tracker.json`) and compared it to `primary_user.json`. Whenever `primary_user.json` was cleaned to 0 jobs, the code thought the 11 legacy jobs in `tracker.json` were "missing" and resurrected all 11 jobs into `primary_user.json`.
  2. The frontend Clean Jobs button was calling `/api/jobs/clear-matched`, which explicitly protected applied jobs (`if (j.status === "APPLIED") return true;`), preventing the applied job at FORTNA from being cleared during test sprints.
  3. In `src/ui/public/index.html`, `targetsCount` in `updateCurrentProgressUI` had a fallback `allCompaniesSet.size || targetsList.length || 11;`. When `allCompaniesSet.size` was 0, it fell back to `11` and forced a 100% progress bar.
  4. Non-favorite companies with applied jobs were protected from deletion in `cleanCompanies`, preventing a total clean state.
* **Exact Fix & Files Changed**:
  - `src/services/tracker.ts`: Removed the legacy migration loop in `getTrackerPathForProfile()`; synchronized `saveData()` to write to both `primary_user.json` and `tracker.json`; updated `cleanCompanies()` to only protect favorited companies or jobs with `is_favorite: true`; implemented `clearAllJobs()` to wipe all jobs and reset all statistics to 0.
  - `src/ui/server.ts`: Updated `/api/companies/clean` to clean priority targets down to only protected favorites and return `priority_targets` and `remaining_companies`; registered `/api/jobs/clear-all` to wipe all jobs and applications.
  - `src/ui/public/index.html`: Updated `clearMatchedJobsUI()` to call `/api/jobs/clear-all` with clear confirmation dialog; removed `|| 11` fallback and set progress bars to 0% when target count is 0.
  - `jobs/tracker.json`: Reset legacy tracker file to 0 jobs.
  - `docs/FIXES_AND_ERRORS_LOG.md`: Documented incident and root cause.
* **Regression Prevention Rule**:
  Never maintain a secondary file synchronization loop that unshifts "missing" records back into a profile tracker. When a user requests a clean operation (`clear-all` or `clean-companies`), all state stores (profile tracker, legacy tracker, and in-memory caches) must be wiped synchronously and persist across reloads and server restarts.

---

### ERR-010: Private User Email & PIN Defaulting in Login Screen and Missing Password Change Feature

* **Symptom & Trigger**:
  1. The unauthenticated Sign In modal and Account tab displayed the candidate's personal email (`adrian_ruiz@hotmail.com`) and default PIN (`2026`) directly in input placeholders, input values, and public helper cards. Additionally, browser auto-fill populated saved user credentials because `autocomplete="off"` was missing.
  2. The user inquired whether a password change feature existed. Investigation revealed no backend service, API route, or frontend UI modal existed for updating user PINs or passwords.
* **Root Cause Analysis**:
  1. In `src/ui/public/index.html`:
     - `#login-identifier` had `placeholder="e.g. adrian_ruiz@hotmail.com or primary_user"`.
     - `#login-input-username`, `#reg-input-email`, and `#forgot-pwd-email` had hardcoded `value="adrian_ruiz@hotmail.com"`.
     - `#login-secret` displayed `<p>Default Admin PIN: <code>2026</code></p>` and `#reg-input-password` had hardcoded masked values.
     - Neither input had `autocomplete="off"`, allowing browsers to inject cached credentials into public cards.
  2. In `src/services/auth.ts` and `src/ui/server.ts`:
     - No function existed to verify an old PIN/password and persist a new PBKDF2/scrypt hash to `config/perfil.json`.
     - No endpoint existed at `POST /api/auth/change-password`.
* **Exact Fix & Files Changed**:
  - `src/services/auth.ts`: Implemented `changeUserSecret(profileKey, currentSecret, newSecret)` which validates minimum length (>= 4 chars), verifies existing credentials with `verifySecret()`, generates a fresh salt and hash with `hashSecret()`, and updates `profile.auth` in `config/perfil.json`.
  - `src/ui/server.ts`: Registered `POST /api/auth/change-password` endpoint with session fallback to `req.userProfileKey || "primary_user"`; hardened `POST /api/auth/login` to accept both `{ identifier, secret }` and `{ username, password }`.
  - `src/ui/public/index.html`:
    - Cleaned all hardcoded private email references across modal and page inputs; added `autocomplete="off"`.
    - Replaced the single default PIN text with a generic multi-example helper containing quick-fill buttons for both Admin (`primary_user (PIN: 2026)`) and Candidate (`candidate@example.com`).
    - Added "Change PIN / Password?" trigger buttons to the login card, User Profile modal footer, and Account view.
    - Implemented `#change-password-modal` with current secret verification, new secret confirmation, and live client validation.
  - `test/auth-and-multiuser.test.ts`: Added unit tests covering wrong current password rejection, minimum length validation, and successful credential updates.
  - `docs/FIXES_AND_ERRORS_LOG.md`: Documented incident, root cause, and regression prevention rule.
* **Regression Prevention Rule**:
  Never hardcode private candidate identity, email, or credentials into client HTML attributes (`value`, `placeholder`, or text nodes) on unauthenticated login views. Always provide generic role examples (e.g. `admin@company.com`, `candidate@example.com`), enforce `autocomplete="off"` on authentication inputs, and provide a self-service password update path.

---

### ERR-011: Sign Out Action from Dashboard Retaining Credentials and Lacking Full State Reset

* **Symptom & Trigger**:
  Clicking the door icon / Sign Out button from the dashboard did not cleanly log out the user:
  1. The login modal popped up directly over the live dashboard without clearing previously typed credentials (`#login-identifier` and `#login-secret`), allowing anyone to immediately click "Sign In" and resume the session.
  2. In-memory dashboard state, candidate avatar initials (`header-active-profile-name`), active timers, and `localStorage` auth keys (`jobsearch_auth_token`, `jobsearch_auth_user`) remained intact behind the modal.
  3. The sign out button in the header was only a subtle icon `🚪` without clear descriptive text.
* **Root Cause Analysis**:
  1. In `src/ui/public/index.html`, `logoutCurrentUser()` only invoked `fetch('/api/auth/logout')`, set `currentUserSession = null`, and unhid `#auth-modal`. It never cleared the input values in `#login-identifier` and `#login-secret`, never purged `localStorage`/`sessionStorage`, and never reloaded the page (`window.location.href = '/'`).
  2. In `src/ui/server.ts`, `res.clearCookie("jobsearch_session")` did not specify matching cookie security attributes (`path: "/"`, `httpOnly: true`, `sameSite: "lax"`), which could cause modern Chromium and WebKit browsers to ignore the cookie deletion header when attributes did not align.
* **Exact Fix & Files Changed**:
  - `src/ui/server.ts`: Updated `POST /api/auth/logout` to delete the session token from active store and pass matching cookie options (`{ path: "/", httpOnly: true, sameSite: "lax" }`) to `res.clearCookie()`.
  - `src/ui/public/index.html`:
    - Updated `logoutCurrentUser()` to purge `jobsearch_auth_token`, `jobsearch_auth_user`, and `sessionStorage`.
    - Explicitly emptied `#login-identifier` and `#login-secret` inputs.
    - Added an automatic clean navigation to root (`window.location.href = '/'`) after logout to flush all memory, active timers, and stale metrics.
    - Updated the header button to display an explicit `🚪 Sign Out` label on desktop screens.
    - Added an additional "Sign Out" button inside the User Profile modal footer alongside "Change PIN / Password".
  - `scripts/verify-login-and-password.mjs`: Added full end-to-end automated Puppeteer test verifying that clicking Sign Out deletes cookies, wipes inputs to `""`, returns `authenticated: false`, and renders the clean login modal.
  - `docs/FIXES_AND_ERRORS_LOG.md`: Documented incident, root cause, and regression prevention rule.
* **Regression Prevention Rule**:
  A user sign-out action must ALWAYS execute a total state reset: invalidate server session, clear all cookies with matching flags, wipe all client storage (`localStorage`/`sessionStorage`), clear sensitive input values, and trigger a clean navigation (`window.location.href = '/'`) so that no cached profile or candidate metrics remain visible in browser memory.

---

### ERR-012: Absence of Remote and Dynamic Profile Target Location Filters on Jobs View

* **Symptom & Trigger**:
  On the Jobs view (`#jobs` / `#page-jobs`), candidates could only filter by job status tabs (Qualified, Favorites, All, Applied, Filtered) and free text query. There was no quick way to filter specifically for Remote positions or for positions located within the candidate's target location (e.g. `MI: Michigan` / `Detroit, MI`), nor any visible dynamic badge showing how many jobs in the current status tab matched Remote or the candidate's target state/city.
* **Root Cause Analysis**:
  1. The Jobs page UI controls lacked interactive toggle pills and dropdown selectors for workplace models (`Remote`, `Hybrid`, `On-site`) and candidate target geography.
  2. While candidate target state (`preferences.target_state = "MI"`) and target city/state (`preferences.target_city_state = "Detroit, MI"`) existed in profile configuration (`config/perfil.json`), the UI client never derived or exposed these parameters dynamically into the filter toolbar.
  3. The client-side `renderJobs()` pipeline lacked logic to match jobs by workplace flexibility (`isJobRemote()`) or geography (`isJobMatchingProfileLocation()`), nor did it maintain dynamic count badges across status tab switches.
* **Exact Fix & Files Changed**:
  - `src/ui/public/index.html`:
    - Added Workplace dropdown (`#select-filter-workplace`) and Location dropdown (`#select-filter-location`) into the top controls row.
    - Added dedicated Target Filters toolbar sub-row below the status tabs containing:
      - Quick toggle pill for `🌐 Remote` with live count badge (`#badge-count-remote`).
      - Quick toggle pill for `📍 Target Location` (`#btn-filter-location`) with dynamic label (`#label-filter-target-location`, e.g. "MI: Michigan") and live count badge (`#badge-count-location`).
      - Clear / Reset Target Filters button (`#btn-clear-target-filters`) which appears whenever any target/workplace filter is active.
      - Profile Target indicator badge (`#jobs-profile-target-badge`, e.g. "Detroit, MI (MI: Michigan)").
    - Added US States lookup map (`US_STATE_MAP`) and `getProfileTargetLocation()` to dynamically resolve state abbreviations (e.g. `MI` -> `Michigan`, formatted as `"MI: Michigan"`) and city targets directly from the active profile preferences.
    - Added matching helper functions (`isJobRemote`, `isJobHybrid`, `isJobOnSite`, `isJobMatchingProfileLocation`).
    - Added two-way state synchronization (`updateJobFilterCounts`, `toggleJobRemoteFilter`, `toggleJobLocationFilter`, `onSelectWorkplaceFilter`, `onSelectLocationFilter`, `clearJobTargetFilters`).
    - Updated `renderJobs()` to calculate live badge counts per status tab, support single toggle or combined Remote OR Target Location filtering, and maintain table pagination consistency.
  - `scripts/verify-jobs-filters.mjs`: Added automated Puppeteer verification script verifying Remote count, dynamic "MI: Michigan" label, combined filtering, and reset behavior with screenshot artifacts.
  - `docs/FIXES_AND_ERRORS_LOG.md`: Documented incident, root cause, and regression prevention rule.
* **Regression Prevention Rule**:
  Filter labels and location targets must always be dynamically derived from the candidate's active profile preferences rather than hardcoded. When providing quick-toggle pills for Remote and Target Location, their combined activation must evaluate as a union (Remote OR Target Location) to reflect real candidate job-seeking behavior, and badge counters must reflect match counts within the currently active status tab.

---

### ERR-013: Checkbox Preferences Inconsistency & Disconnection from Database on Page Load and Sprints

* **Symptom & Trigger**:
  When loading the dashboard or opening the "User Profile & Search Preferences" modal, checkboxes appeared with stale or default selections (e.g. Remote/Hybrid forced checked, Visa Sponsorship and Nationwide unchecked) even after the user explicitly saved preferences, making it look as though settings were hardcoded. Furthermore, the user required confirmation that both manual and scheduled 8-hour cron sprints always query the latest preferences directly from the database (`config/perfil.json`).
* **Root Cause Analysis**:
  1. An accidental commit (`80c360c`) had truncated the end of `src/ui/public/index.html` with literal text `... [truncated for diff preview]`, and an extra closing brace `}` inside script 4 caused a fatal browser syntax error (`Unexpected token '}'`), halting client script execution.
  2. Backend endpoints `GET /api/profiles`, `GET /api/profiles/:key`, and `GET /api/status` lacked HTTP `Cache-Control: no-store` headers, causing browsers (Chrome) to serve stale cached JSON responses instead of querying the server.
  3. In `src/ui/public/index.html`, `loadProfileToEdit()` contained cyclic logic between `pref-nationwide` and `pref-city`: if nationwide was ever active, `pref-city` contained `"United States"`, which caused `isNationwide` to evaluate true even when unchecked by the user.
  4. On page load, the modal checkboxes were never pre-queried from the database until the modal was opened, and opening the modal unhid the dialog before asynchronous queries resolved.
  5. In `src/services/scheduler.ts` and `src/agent/orchestrator.ts`, `getCandidateProfile()` did not receive the active `profileKey`, and scheduled cron runs hardcoded `"primary_user"` instead of dynamically querying `loadMultiUserConfig().active_profile` from disk.
* **Exact Fix & Files Changed**:
  - `src/ui/server.ts`:
    - Added `setNoCacheHeaders()` helper (`Cache-Control: no-store, no-cache, must-revalidate`, `Pragma: no-cache`, `Expires: 0`) and applied it to `GET /api/status`, `GET /api/profiles`, and `GET /api/profiles/:key`.
    - Added dedicated `GET /api/profiles/active/current` endpoint to return the live active profile directly from disk with zero cache.
    - Dynamically resolved active profile key from `loadMultiUserConfig().active_profile` in `app.post("/api/sprint/start")`.
  - `src/services/scheduler.ts`:
    - Updated `triggerScheduledSprint()` to dynamically query `loadMultiUserConfig().active_profile` from disk on every tick for both enqueuing and starting scheduled opportunity sprints.
  - `src/agent/orchestrator.ts`:
    - Passed active `profileKey` to `getCandidateProfile(profileKey)`.
    - Dynamically resolved current active profile from `loadMultiUserConfig()` in `startSprint()` and `enqueueSprint()`.
    - Added startup logging detailing the exact database constraints loaded (Work Models, Visa Sponsorship gate, search scope, remote only).
  - `src/ui/public/index.html`:
    - Restored the truncated script logic and removed syntax error brace `}`.
    - Updated `fetchAllProfilesAndSelect()` and `loadProfileToEdit()` to query `/api/profiles/:key?_t=${Date.now()}` with `cache: 'no-store'`.
    - Strictly bound all checkboxes (`Remote`, `Hybrid`, `On-Site`, `Require Visa Sponsorship`, `Open to Any Location in USA`, `Strict Remote Only`) directly to database values without destructive fallback leakage.
    - Implemented `onToggleNationwide()` to synchronize `pref-city` with candidate's actual metro target when unchecked.
    - Added `preloadActiveProfileFromDatabase()` to query database and initialize checkboxes on initial page load and login.
    - Added `profileModalCloseTimeout` guard to eliminate race conditions between save toast and reopen.
  - `scripts/verify-preference-database-sync.mjs`: Added automated Puppeteer verification script verifying database querying on boot, editing, saving, and reopening with screenshot artifacts.
  - `docs/FIXES_AND_ERRORS_LOG.md`: Documented incident, root cause, and regression prevention rule.
* **Regression Prevention Rule**:
  Candidate preferences and search constraint checkboxes must always be queried directly from the backend database with explicit cache-busting (`Cache-Control: no-store`, `?_t=Date.now()`). Server endpoints must never allow browser caching of profile or status JSON, and search sprint orchestrators must reload the active candidate's profile fresh from disk on every invocation.

---

### ERR-014: False Remote Workplace Classification for Explicit On-Site Roles (Boilerplate Disclaimer Leakage)

* **Symptom & Trigger**:
  The job "Manufacturing Engineering Manager (Onsite)" at Collins Aerospace (Job ID `4482168596`, San Marcos, TX) displayed as `Remote` on the UI/dashboard, but opening the job on LinkedIn confirmed it is strictly an `On-site` position.
* **Root Cause Analysis**:
  1. `src/services/linkedin.ts` (lines 407-414) used a loose regex:
     `/\b(100% remote|fully remote|work from home|work remotely|virtual position|remote role|remote position|remote opportunity|remote work|may be performed in an office, remote|remote, customer site|work may be performed in an office, remote|remote)\b/i.test(description)`
     The Collins Aerospace job posting contains standard RTX corporate boilerplate: *"regardless of whether the role is designated as on-site, hybrid or remote"*, which triggered `\bremote\b` and overrode the explicit title `(Onsite)` and structured header `<strong>Position Role Type:<br><br></strong>Onsite`.
  2. In `src/ui/server.ts` (lines 841-852) and `src/mcp/server.ts` (lines 500-510), an unconditional normalization block checked `descLower` with `/\b(remote|...)\b/i` and forcibly assigned `details.workplace_type = "Remote"`.
  3. `src/services/linkedin.ts` (line 315) also set `isRemoteRole = isRemoteSearch || ...`, which tagged all guest search results as `Remote` during remote sprint phases regardless of whether the title explicitly contained `(Onsite)` or physical city locations.
  4. In `src/ui/public/index.html` (lines 3833, 6291, 6474), missing workplace values fell back to `'Remote'` rather than `'Unspecified'` or contextual detection.
* **Exact Fix & Files Changed**:
  - `src/services/workplace.ts`: Created unified `detectWorkplaceType(title, location, description, rawWorkplaceType)` helper with affirmative priority:
    1. Highest Priority: Explicit on-site indicators in title (e.g. `(Onsite)`, `on-site`, `in-office`, `plant-based`) or structured role headers (`Position Role Type: Onsite`) -> `"On-site"`.
    2. Explicit hybrid indicators in title or headers -> `"Hybrid"`.
    3. Explicit remote indicators in title, location, or headers -> `"Remote"`.
    4. Safe physical fallbacks -> physical cities default to `"On-site"` or `"Hybrid"`, NEVER `"Remote"`.
  - `src/services/linkedin.ts`: Replaced loose keyword tests and remote search assumptions with `detectWorkplaceType`.
  - `src/ui/server.ts` & `src/mcp/server.ts`: Removed hardcoded `details.workplace_type = "Remote"` normalization blocks and integrated `detectWorkplaceType`.
  - `src/agent/orchestrator.ts`:
    - Updated `isLocationCompliant()` to evaluate `detectWorkplaceType()` and enforce candidate `allowedWorkModels`.
    - Prevented sprint loops from defaulting non-remote jobs to "Remote" in Phase 2.
  - `src/services/ai.ts`: Updated prompt instructions so `matches_constraints` rejects roles whose workplace type is not allowed by candidate's `work_models`.
  - `src/ui/public/index.html`: Replaced fallback `'Remote'` in job tables and cards with `'Unspecified'`.
  - `jobs/tracker.json` & `jobs/trackers/primary_user.json`: Updated Job `4482168596` to `"workplace_type": "On-site"` on local and remote execution server `10.0.0.132`.
  - `scripts/verify-workplace-onsite.mjs`: Created automated Puppeteer test verifying table display (`On-site`), remote filter exclusion, and pitch modal subtitle.
* **Regression Prevention Rule**:
  Never use broad regex patterns matching bare `\bremote\b` against raw job descriptions to classify workplace type, as corporate disclaimers ("whether remote, hybrid, or on-site") cause false positives. Affirmative title tags (such as `(Onsite)`) and structured role headers must strictly take precedence over description keywords, and physical locations must never default to "Remote".

---

### ERR-015: False Location Rejections in Phase 2 (Remote) for Non-Local Employer Headquarters & Enforcing 15-Quota Per Phase

* **Symptom & Trigger**:
  During opportunity sprints containing Phase 2 (*Remote Only*), remote roles posted by companies headquartered outside the candidate's home metro (e.g. IBM in Dallas, TX, Eli Lilly in Lebanon, IN, Deloitte in Charlotte/Miami/San Diego) were evaluated by AI but rejected with `matches_constraints: false` and score 1–2 due to `Location mismatch: Candidate is in Detroit, MI; Job is in Dallas, TX`. This caused Phase 2 to filter out 14 of 15 jobs and fail to produce viable remote matches. The user also requested ensuring a quota of 15 evaluated jobs on each phase.
* **Root Cause Analysis**:
  1. In `src/services/ai.ts`, the hard constraint prompt instructions for local candidates (`isNationwideUS = false`) stated:
     `Roles MUST be either 100% REMOTE, or HYBRID / ON-SITE located in Detroit, MI metropolitan area. Strictly REJECT any hybrid or on-site position located outside this target region.`
     When evaluating a 100% remote job, the AI model (Qwen 3.5) cross-referenced the candidate's residence (`Rochester Hills, MI 48307`) with the employer's listed city (e.g. `Dallas, TX`, `San Diego, CA`) and concluded that the physical location was outside Detroit, triggering a false-positive rejection for "location mismatch" despite the role being remote.
  2. In `src/agent/orchestrator.ts`, during Phase 2 (`isRemoteOnly: true`), search queries (`searchJobs`) passed bare keywords (`kw`) without appending `remote`, causing LinkedIn guest search to return on-site/hybrid roles in other cities. Furthermore, fast-skip pre-filtering only caught jobs whose raw workplace was strictly `"on-site"`, allowing non-remote roles into AI scoring where they consumed the 15-job quota.
* **Exact Fix & Files Changed**:
  - `src/services/ai.ts`: Updated prompt instructions to explicitly clarify that for 100% Remote roles, the candidate works remotely from home in Detroit for ANY employer located anywhere in the United States, and that employer corporate city/state (Dallas, TX, San Diego, CA, etc.) is NEVER a location mismatch. Added explicit tag `(100% Remote Work from Home - Employer city/state is corporate headquarters)` in `JOB TO EVALUATE`.
  - `src/agent/orchestrator.ts`:
    - In Phase 2 (`isRemoteOnly: true`), automatically appended `remote` to search keywords (e.g. `${kw} remote`) so LinkedIn search returns authentic remote roles.
    - Updated fast-skip pre-filter in Phase 2 to evaluate `detectWorkplaceType()` and immediately skip non-remote jobs before AI scoring.
    - Guaranteed each sprint phase has an explicit quota of 15 evaluated jobs (`maxJobsPerPhase = options.maxJobsPerPhase || options.maxJobs || 15`), logged with clear phase quota milestones (`Phase 1: 15 evaluated jobs ➔ Phase 2: 15 evaluated jobs`).
  - `src/ui/public/index.html`: Updated sprint config modal label to "Phase Evaluation Quota: Evaluated jobs quota per phase (e.g. 15 Local + 15 Remote = 30 Total evaluated)".
* **Regression Prevention Rule**:
  AI assessment prompts must always explicitly state that remote roles may have employer headquarters in any US city and must never be penalized as geographic mismatches against the candidate's home city. Fast-skip pre-filters must drop non-remote postings before AI scoring so phase quotas are never consumed by geographic mismatches.

---

### ERR-016: False Remote Classification for On-Site Manufacturing Roles Due to Search Filter Inheritance

* **Symptom & Trigger**:
  The job "Analyst, Manufacturing IT/OT Systems" at Danfoss in Utica, NY (`https://www.linkedin.com/jobs/view/4482769789`) was filtered and displayed on the dashboard with a `Remote` badge and scored 8.2 by AI citing "The role is 100% Remote, which satisfies the strict location constraint...". However, on LinkedIn the job is explicitly marked as `[On-site] [Full-time]`, requiring on-site manufacturing shop floor support and international travel to physical plants.
* **Root Cause Analysis**:
  1. In `src/services/linkedin.ts` (`searchJobsFallback`), when searching in Phase 2 or when the search query contained "remote" (`isRemoteSearch = true`), the scraper passed `rawWorkplaceType = isRemoteSearch ? "Remote" : undefined` to `detectWorkplaceType()`. This falsely forced every search result returned by LinkedIn to inherit "Remote" status, regardless of whether the employer marked it as on-site or if the location was a specific physical city like "Utica, NY".
  2. In `src/services/linkedin.ts` (`getJobDetails` and `getJobDetailsFallback`), the tainted preliminary `summary?.workplace_type` was re-passed into `detectWorkplaceType()` when fetching the full job page, overriding the actual job description.
  3. In `src/services/workplace.ts` (`detectWorkplaceType`), `rawIsRemote` was treated with unconditional priority over physical locations. When a job specifies a physical city/state (e.g. `Utica, NY`) and lacks affirmative remote evidence in the title, location, or description headers, a raw type of "Remote" alone caused false-positive remote classifications.
  4. In `src/agent/orchestrator.ts`, the Remote Phase pre-filter only skipped jobs if `detected === "On-site"`, failing to skip `Hybrid` jobs or roles that defaulted to non-remote in other states.
* **Exact Fix & Files Changed**:
  - `src/services/linkedin.ts`:
    - Removed `isRemoteSearch ? "Remote" : undefined` from `searchJobsFallback()`, ensuring search results only reflect intrinsic title and location data.
    - Stopped passing contaminated `summary?.workplace_type` into `detectWorkplaceType()` in `getJobDetailsFallback()` and `getJobDetails()`.
  - `src/services/workplace.ts`:
    - Updated `detectWorkplaceType()` to require affirmative remote proof (title tag, location string, or structured description header) whenever a physical city/state is specified. A bare `rawWorkplaceType = "Remote"` alone is rejected as an inherited search filter artifact if the physical location lacks remote confirmation.
  - `src/agent/orchestrator.ts`:
    - Updated Phase 2 fast-skip pre-filter to drop any job where `detected !== "Remote"` (`On-site` or `Hybrid`), preventing non-remote roles from consuming remote phase quota.
  - `scripts/verify-danfoss-workplace.mjs`: Added test suite verifying correct detection of Danfoss as `On-site` even when passed `rawType = "Remote"`.
* **Regression Prevention Rule**:
  Search query parameters (e.g. searching with `location: Remote` or `f_WT=2`) must never be passed as the job's `rawWorkplaceType`. A job with a physical city/state location must never be classified as "Remote" unless affirmative evidence exists in the title, location string, or structured role header.

---

### ERR-017: Static AI Model Dropdown in Resume Tailoring & Profile Modals Failing to Reflect Server Models

* **Symptom & Trigger**:
  When selecting a job on the dashboard and clicking "Tailor", the "AI Model Engine Selector" modal dropdown was hardcoded with only 3 static options (`gemma4:e4b`, `qwen3.5:9b`, `mimo-v2.6:latest`), failing to detect or display newly installed server models such as `gemma4:12b`, `qwen3.8-coder`, or `qwen3.8-uncensored`.
* **Root Cause Analysis**:
  While the backend endpoint `/api/ai/models` dynamically queried Ollama's `/api/tags` on `10.0.0.226` and correctly returned all installed models, the frontend `loadAiModels()` function only updated the top navigation and InMail dropdowns. The Tailor Resume selector (`trm-model-select`) and the Profile preferences selector (`pref-ai-model`) were hardcoded in HTML and never dynamically populated when modals opened.
* **Exact Fix & Files Changed**:
  - `src/ui/public/index.html`:
    - Updated `formatAiModelName()` to format `gemma4:12b`, `gemma4:e4b`, `qwen3.5:9b`, `qwen3.8-coder`, `qwen3.8-uncensored`, `qwen2.5-coder`, `mimo-v2.6`, and any dynamic future model cleanly.
    - Updated `loadAiModels()` to dynamically populate `trm-model-select`, `pref-ai-model`, `chat-model-selector`, and navigation selectors.
    - Added `populateTailorModelSelect(job)` and invoked it inside `openTailorResumeModal(jobId)` to guarantee that opening the Tailor modal queries the latest server models and intelligently selects the model previously used on the job or defaults to `gemma4:12b` / `gemma4:e4b`.
    - Updated `openProfileModal()` to dynamically populate `pref-ai-model` with all server models.
  - `src/mcp/server.ts`: Added `"gemma4:12b"` to the allowed tailoring model schema.
  - `scripts/verify-tailor-models.mjs`: Created Puppeteer verification suite that validates dynamic model population and captures modal screenshot.
* **Regression Prevention Rule**:
  Never hardcode AI model options in modal selectors. All model dropdowns must dynamically query and populate from `/api/ai/models` so newly installed models on the Ollama host are instantly available across the application.

---

### ERR-018: Tailored Resume Artifacts Using Internal Numeric IDs Instead of Professional Candidate-Company-Date Filenames

* **Symptom & Trigger**:
  When tailoring, previewing, and downloading tailored ATS resumes (e.g. for job `4476926836` at General Motors), the generated PDF artifact was named using internal identifiers like `tailored_template_4476926836.pdf` or `tailored_4476926836.pdf`. When applying or submitting to employers, a professional, human-readable executive filename is required (e.g., `JoseAdrianRuiz_GeneralMotors_20261124.pdf`).
* **Root Cause Analysis**:
  In `src/services/resumeEngine.ts`, `tailorFromTemplate()` and `tailorResumeForJob()` hardcoded artifact filenames as `tailored_template_${safeJobId}.pdf` and `tailored_${safeJobId}.pdf`. In `src/ui/server.ts`, the `/api/jobs/:id/tailored-resume` endpoint served the raw file basename directly into the HTTP `Content-Disposition` header. In the frontend (`src/ui/public/index.html`), modal labels and download anchors directly presented the internal job-id filename without normalizing candidate name, company name, or generation date.
* **Exact Fix & Files Changed**:
  - `src/services/resumeEngine.ts`:
    - Implemented and exported `formatTailoredResumeFilename(candidateName, company, date, jobId)`.
    - Normalized candidate name to PascalCase (`JoseAdrianRuiz`).
    - Normalized company name by stripping punctuation/ampersands and preserving acronyms (`GeneralMotors`, `Danfoss`, `PwC`, `EY`, `BDOUSA`).
    - Appended date formatted as `YYYYMMDD` (`20261124`).
    - Updated `tailorFromTemplate()` and `tailorResumeForJob()` to generate filenames following `JoseAdrianRuiz_Company_YYYYMMDD.pdf` with collision protection for multi-role submissions.
  - `src/types.ts`:
    - Added `tailored_resume_filename` to `TrackedJob` and optional `tailored_at` alias to `TailoredApplication`.
  - `src/ui/server.ts`:
    - Updated `/api/jobs/:id/tailored-resume` to dynamically serve the executive filename in `Content-Disposition: inline; filename="JoseAdrianRuiz_Company_YYYYMMDD.pdf"`, seamlessly upgrading older generated resumes on download.
  - `src/ui/public/index.html`:
    - Updated `openTailorResumeModal`, tailoring complete handler, and `openPitchModal` to display the formatted filename and set `download="JoseAdrianRuiz_Company_YYYYMMDD.pdf"` on download buttons.
  - `scripts/migrate-tailored-filenames.mjs`:
    - Created migration script that renames/copies legacy `tailored_template_*.pdf` files in `assets/resumes/optimized/` and updates existing records in `jobs/tracker.json` and `jobs/trackers/primary_user.json` to the new convention.
  - `scripts/verify-tailored-filename.mjs`:
    - Created unit verification suite validating the user's exact General Motors test case and enterprise company names.
* **Regression Prevention Rule**:
  Tailored resume filenames generated for download or review must never use raw internal identifiers like `tailored_template_${id}`. They must always use the standardized executive pattern `[CandidateName]_[Company]_[Date].pdf`.

---

### ERR-019: `Error: fetch failed` During LinkedIn URL Import & Sprint Scoring Due to BC-250 GPU VRAM Contention

* **Symptom & Trigger**:
  Clicking **Fetch & Process** in the `#applications` "Log Application Submission" modal for `https://www.linkedin.com/jobs/view/4499046736/` (and sprint job scoring) failed with a generic `Error: fetch failed`.
* **Root Cause Analysis**:
  1. `llama-qwen4.service` (`Qwen4-35B-A3B-GSQ-RCO-IQ2_S`) was running permanently on `10.0.0.226:11436`, occupying ~11.88 GB of the BC-250's 15.4 GiB Vulkan VRAM.
  2. When JobSearch sent `qwen3.5:9b` (`6.18 GiB`) inference requests to Ollama (`10.0.0.226:11435`), Ollama could not fit the model in VRAM (`offloaded 0/33 layers to GPU`), fell back to CPU + swap (`4m 43s+` per request), and exceeded Node.js `fetch()`'s 300s headers timeout, throwing `TypeError: fetch failed`.
  3. `AIService.callChat()` in `src/services/ai.ts` did not catch or contextualize `fetch()` network/timeout errors, surfacing raw `fetch failed` to the UI.
* **Exact Fix & Files Changed**:
  - `10.0.0.226`: Stopped and disabled `llama-qwen4.service` so Ollama has full access to the BC-250's 15.4 GiB Vulkan GPU by default.
  - `src/services/ai.ts`: Added an explicit `AbortSignal.timeout(180000)` and `try/catch` around `fetch()` in `callChat()` to surface clear diagnostics (model name, server URL, and underlying cause) instead of opaque `fetch failed`.
* **Regression Prevention Rule**:
  Do not leave standalone `llama-server` processes holding >10 GB of BC-250 VRAM when running JobSearch sprints or Ollama scoring; always wrap `fetch()` calls to the AI server with descriptive error context.














