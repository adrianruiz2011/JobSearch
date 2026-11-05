# JobSearch Execution Architecture & Runbook

## 1. System Topology
- **Local Dev / AI Environment:** Antigravity IDE (macOS ARM64, Node 20 LTS, MCP Integration)
- **Production Host / Execution Server:** Proxmox Ubuntu 24.04 LXC Container (`10.0.0.132`, `ssh root@10.0.0.132`)
- **AI Server:** Fedora (`10.0.0.226`, `ssh root@10.0.0.226`) — Dedicated Ollama / Local LLM inference host
- **Single Source of Truth:** `jobs/master_profile.yaml`

---

## 2. Clean Setup & Infrastructure Configuration

This section provides the end-to-end clean setup commands to initialize the AI inference server on Fedora and the UI / MCP / automation stack on Ubuntu.

---

### Part A: Fedora Server (`10.0.0.226`) — AI Server & Qwen Model Setup
- **Host:** Fedora Linux
- **SSH Access:** `ssh root@10.0.0.226`
- **Role:** Dedicated local AI inference host running Ollama with the Qwen model.

#### 1. Install Ollama Cleanly
Connect via SSH and install the official Ollama runtime:
```bash
ssh root@10.0.0.226
curl -fsSL https://ollama.com/install.sh | sh
```

#### 2. Configure Network Binding (Allow Remote Connections from Ubuntu)
By default, Ollama binds only to `127.0.0.1`. Configure systemd to bind to all interfaces:
```bash
# Create systemd override directory
mkdir -p /etc/systemd/system/ollama.service.d

# Configure OLLAMA_HOST to listen on 0.0.0.0:11434
cat <<EOF > /etc/systemd/system/ollama.service.d/override.conf
[Service]
Environment="OLLAMA_HOST=0.0.0.0:11434"
EOF

# Reload daemon and restart Ollama
systemctl daemon-reload
systemctl enable --now ollama
systemctl restart ollama
```

#### 3. Open Firewall Port on Fedora
```bash
firewall-cmd --permanent --add-port=11434/tcp
firewall-cmd --reload
```

#### 4. Pull and Verify Qwen Model
Pull the recommended high-performance coding and reasoning model:
```bash
# Pull Qwen 3.5 9B
ollama pull qwen3.5:9b

# Quick smoke test inference
curl http://10.0.0.226:11434/api/generate -d '{"model": "qwen3.5:9b", "prompt": "Respond with AI Server Ready", "stream": false}'
```

#### 5. Verify Network Access from Remote Hosts
From your Mac or the Ubuntu server, test that the API is reachable:
```bash
curl http://10.0.0.226:11434/api/tags
# Expected output includes: {"models":[{"name":"qwen3.5:9b", ...}]}
```

---

### Part B: Ubuntu Server (`10.0.0.132`) — UI, MCP Server & Bot Setup
- **Host:** Proxmox Ubuntu 24.04 LXC Container
- **SSH Access:** `ssh root@10.0.0.132`
- **Role:** Automation runner, Headless Chrome CDP, MCP server integration, and Web UI Dashboard.

#### 1. System Packages & Prerequisites
Ensure Node.js 20 LTS, Chrome, PM2, and PDF compilation tools are installed:
```bash
ssh root@10.0.0.132

# Node.js 20 LTS & build essentials
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt-get install -y nodejs gcc g++ make tmux pandoc texlive-latex-base texlive-fonts-recommended

# PM2 for process supervision
npm install -g pm2
```

#### 2. Headless Chrome CDP (Port 9222)
Start the headless Chrome session with remote debugging port 9222 inside tmux:
```bash
tmux new -s cdp -d "google-chrome --headless=new --remote-debugging-port=9222 --remote-debugging-address=0.0.0.0 --user-data-dir=\"$HOME/.chrome-debug-profile\""

# Verify Chrome CDP is active
curl -s http://127.0.0.1:9222/json/version
```

#### 3. MCP Server Configuration
The bot connects to MCP servers for browser manipulation and external context:

- **Playwright MCP Server:**
  - Integrated via `@modelcontextprotocol/sdk` and `@playwright/mcp@0.0.76`.
  - Connects to Chrome via `--cdp-endpoint http://127.0.0.1:9222`.
  - Exposes 23 tools including `browser_click`, `browser_navigate`, `browser_snapshot`, `browser_type`, `browser_fill_form`.

- **LinkedAPI MCP Server (`linkedapi-mcp`):**
  ```bash
  cd /root/auto-apply-bot/linkedapi-mcp || cd /root/linkedapi-mcp
  npm install
  npm run build
  # Entrypoint: dist/index.js
  ```

- **Figma Context MCP Server (`figma-context-mcp`):**
  ```bash
  cd /root/auto-apply-bot/figma-context-mcp || cd /root/figma-context-mcp
  npm install
  npm run build
  # Entrypoint: dist/bin.js
  ```

#### 4. Web UI Dashboard Setup (Port 3000)
The web dashboard provides real-time monitoring of job applications, scores, match statuses, and sprint controls:
```bash
cd /root/auto-apply-bot

# Install project dependencies
npm install

# Start Dashboard UI via PM2
pm2 start "npx tsx server.ts" --name "job-dashboard"

# Ensure PM2 resurrects on reboot
pm2 save
pm2 startup

# Verify UI is listening
curl -s http://127.0.0.1:3000 | grep -i "title" || true
# Dashboard URL: http://10.0.0.132:3000
```

#### 5. Project `.env` Configuration (Linking to AI Server)
Configure `/root/auto-apply-bot/.env` to link directly to the Fedora AI server:
```bash
cat << 'EOF' > /root/auto-apply-bot/.env
# Chrome CDP Endpoint
CDP_ENDPOINT=http://127.0.0.1:9222

# Dashboard Port
DASHBOARD_PORT=3000

# AI Server (Fedora @ 10.0.0.226)
LLM_PROVIDER=ollama
LLM_AUX_PROVIDER=ollama
LLM_AUX_MODEL=qwen3.5:9b
GEMINI_MODEL=qwen3.5:9b
# Use port 11435 for MCP tool-calling (injects think:false for Qwen 3.5) or 11434 for direct Ollama
OLLAMA_URL=http://10.0.0.226:11435

# Application Parameters
DRY_RUN=false
LIMITE_DIARIO=10
MAX_POR_EXECUCAO=5
SCORE_MINIMO=6
DIAS_POSTAGEM=7
DELAY_MIN=2000
DELAY_MAX=5000
EOF
```

---

## 3. Installed AI Agent Skills Catalog (`.agents/skills/`)

### Phase 1: LinkedIn Optimization & Content Engineering (`sergebulaev/linkedin-skills`)
1. **`linkedin-profile-optimizer`**: Comprehensive audit and rewrite of LinkedIn headline, About, Featured, and Experience sections.
2. **`linkedin-post-writer`**: Drafts high-performing posts using 2026 hook formulas (anaphora, curiosity gaps, time-anchors).
3. **`linkedin-humanizer`**: Multi-tier audit stripping AI clichés, buzzwords, and repetitive phrasing.
4. **`linkedin-comment-drafter`**: High-impact commentary on industry leaders' posts.
5. **`linkedin-reply-handler`**: Rapid, contextual engagement on your own post comments.
6. **`linkedin-content-planner`**: 7-day editorial scheduling and content clustering.
7. **`linkedin-hook-extractor`**: Reverse-engineers viral posts into reusable templates.
8. **`linkedin-interviewer`**: Guided interview extracting raw technical war-stories and metrics.
9. **`linkedin-repurposer`**: Turns technical docs, incident postmortems, or architecture notes into LinkedIn posts.
10. **`linkedin-thread-monitor`**: Tracks conversation momentum and detects author replies.
11. **`linkedin-employee-advocacy`**: Translates team and company milestones into organic personal updates.
12. **`linkedin-engager-analytics`**: Categorizes who interacts with your posts to target hiring managers and recruiters.

### Phase 2: Design Quality & Aesthetics (`leonxlnx/taste-skill`)
13. **`design-taste-frontend`**: Anti-slop visual craft engine ensuring web dashboards and portfolio presentations look designed rather than AI-templated.

### Phase 3: Engineering Rigor & Automation (`addyosmani/agent-skills`)
14. **`interview-me`**: Deep elicitation to extract project requirements without guesswork.
15. **`spec-driven-development`**: Authoring technical specifications before code changes.
16. **`planning-and-task-breakdown`**: Breaking workflows into milestone-driven tasks.
17. **`incremental-implementation`**: Delivering verifiable vertical slices.
18. **`test-driven-development`**: Automated regression and unit testing.
19. **`debugging-and-error-recovery`**: Root-cause analysis and log forensics.
20. **`code-review-and-quality`**: Multi-axis review across security, performance, and structure.
21. **`code-simplification`**: Keeping scripts and bot routines minimal and maintainable.
22. **`context-engineering`**: Preserving token efficiency and context focus.
23. **`observability-and-instrumentation`**: Logging and process diagnostics.
24. **`performance-optimization`**: Runtime bottlenecks and memory leak mitigation.
25. **`security-and-hardening`**: Credential protection and vulnerability auditing.
26. **`api-and-interface-design`**: Clean contract boundaries.
27. **`ci-cd-and-automation`**: Automated testing and deployment scripts.
28. **`browser-testing-with-devtools`**: Playwright/Chrome DevTools runtime verification.
29. **`doubt-driven-development`**: Adversarial stress-testing of assumptions.
30. **`shipping-and-launch`**: Pre-flight verification checklists.
31. **`git-workflow-and-versioning`**: Clean git history and branch management.
32. **`documentation-and-adrs`**: Documenting architectural decisions.
33. **`deprecation-and-migration`**: Managing version upgrades.
34. **`source-driven-development`**: Grounding implementations in verified docs.
35. **`constraint-driven-development`**: Enforcing hard quality and latency thresholds.
36. **`frontend-ui-engineering`**: Building clean, accessible user interfaces.
37. **`idea-refine`**: Turning rough concepts into structured plans.
38. **`using-agent-skills`**: Meta-orchestrator directing skill execution.

---

## 4. User Profile Menu & Search Preference Engine

The ecosystem features a clean, interactive **User Profile & Preferences Menu** accessible directly in the Web UI dashboard (`http://10.0.0.132:3000`) and backed by `config/perfil.json`.

### 4.1 Multi-User Schema (`config/perfil.json`)
The configuration provides multi-profile support, isolated resume attachments, credentials, tag-based job queries, and strict location preferences:

```json
{
  "active_profile": "primary_user",
  "profiles": {
    "primary_user": {
      "user_metadata": {
        "full_name": "Jose Adrian Ruiz Diaz",
        "email": "adrian_ruiz@hotmail.com",
        "phone": "+1-619-844-6317",
        "location": "Rochester Hills, MI 48307"
      },
      "linkedin_auth": {
        "username": "adrian_ruiz@hotmail.com",
        "password": "your_secure_password"
      },
      "resume_path": "./assets/resumes/latest_resume.pdf",
      "job_search_tags": [
        "Manufacturing Lead Services Specialist",
        "MES Solutions Implementation",
        "Digital Implementation Specialist",
        "Automation Engineer",
        "Senior MES Consultant",
        "MES Engineer"
      ],
      "preferences": {
        "remote_only": false,
        "work_models": ["remote", "hybrid"],
        "target_zip": "48307",
        "target_city_state": "Detroit, MI",
        "location_radius_miles": 30,
        "daily_application_limit": 20
      }
    },
    "secondary_user": {
      "user_metadata": {
        "full_name": "Colleague Name",
        "email": "colleague@example.com"
      },
      "linkedin_auth": {
        "username": "colleague_email@example.com",
        "password": "colleague_password"
      },
      "resume_path": "./assets/resumes/colleague_resume.pdf",
      "job_search_tags": [
        "Project Manager",
        "Operations Specialist"
      ],
      "preferences": {
        "remote_only": false,
        "work_models": ["remote", "hybrid"],
        "target_zip": "48307",
        "target_city_state": "Detroit, MI",
        "location_radius_miles": 30
      }
    }
  }
}
```

### 4.2 Preference Enforcement on Search & AI Scoring
Preferences configured in the menu are dynamically bound to both the LinkedIn MCP discovery query loop and the Qwen 3.5 Vulkan GPU scoring prompt:

| Setting | Configuration Example | Execution & Search Behavior | AI Scoring Constraint (Qwen 3.5) |
| :--- | :--- | :--- | :--- |
| **Strict Remote Only** | `remote_only: true` | Searches `Remote` query scope exclusively. | Hard constraint: Rejects any role requiring on-site or hybrid presence (Score $\le 3.0/10$). |
| **Hybrid + Remote** | `remote_only: false`, `work_models: ["remote", "hybrid"]`, `target_zip: "48307"` | Searches both `Remote` and local target (`Detroit, MI` / `48307`). | Hard constraint: Accepts Remote OR Hybrid within a 30-mile radius of `48307`. Strictly rejects on-site roles outside this radius. |
| **Search Tags** | `job_search_tags: [...]` | Dynamically iterates through each tag across target locations. | Injected into candidate alignment evaluation for platform & domain matching. |

### 4.3 Responsive UI Architecture & Streamlined Dashboard (`http://10.0.0.132:3000`)
The interface features a decluttered, mobile-first design optimized for desktop and mobile viewports:
- **Decluttered Layout (Redundant Middle Cards Removed):** The bulky active profile card and standalone tags cloud were removed from the main screen body. Profile switching, resume uploads, verification, tag management, and credentials now reside cleanly in the top-right header `Preferences & Profile ⚙️` drawer/modal.
- **Header Active Profile Pill:** Displays the active user key with live status dot (`● primary_user ⚙️`) directly in the sticky navigation bar for instantaneous access.
- **Compact Collapsible Sprint Control Menu:**
  - *Slim Toolbar:* Houses a compact status pill, live status badge (`Idle` / `Running`), primary `Run AI Sprint` action button, quick `📅 Timeframe Selector` dropdown (7d default, 15d, 30d), modal config button (`⚙️`), and a collapsible `Terminal` stream drawer toggle.
  - *Expandable Settings Drawer:* Slides open on demand to expose sprint batch size controls (`Batch Limit: 1-50`), timeframe lookback selector, local AI execution engine details (`Qwen 3.5 9B on Vulkan GPU`), profile shortcuts, and a live collapsible terminal stream with clear logs action.
- **Timeframe Filtering & Lookback Windows:**
  - `7 Days (Default)`: Targeted at fresh, high-response rate job postings published within the past week (`f_TPR=r604800`).
  - `15 Days`: Extended lookback window for steady candidate pipelines (`f_TPR=r1296000`).
  - `30 Days`: Expanded publication window ideal for new candidates or full market discovery (`f_TPR=r2592000`).
- **Automated Log Clearing on New Sprints:**
  - When initiating a new sprint, previous execution logs are automatically wiped from client terminal buffers and backend memory buffers (`this.activeSprint.logs = []`), providing an uncluttered, real-time log output starting from step 0.
  - Dedicated REST endpoint `POST /api/sprint/clear-logs` allows manual log purging anytime.
- **Sprint Configuration & Parameters Modal:**
  - Accessible via `⚙️` in the toolbar or from the expanded drawer.
  - Interactive selection cards for Timeframe Windows (7d, 15d, 30d) with descriptive guidelines, batch limit spinner, and immediate sprint launch trigger.
- **Mobile-First Responsive Grid:**
  - *Metrics Row:* Collapses from 5 columns on desktop (`lg:grid-cols-5`) to a 2/3 column layout (`grid-cols-2 sm:grid-cols-3`) with compact touch padding on mobile.
  - *Responsive Job Cards:* Match badges (`Match 8.5/10 (>7)` vs `Filtered 6.2/10 (≤7)`), company details, and action buttons (`View Package`, `LinkedIn ↗`, `Mark Applied`) wrap neatly across all screen sizes without horizontal scrollbars.
- **Add Recommended Tags (AI-Powered):**
  - Inside the AI Resume ATS Audit & Alignment Report, users have a one-click `➕ Add Recommended Tags` button to immediately add all missing industry keywords discovered during the audit into their active profile's search tags.
  - Individual keyword pills can also be clicked interactively (`+ Keyword`) to append specific tags on demand.
- **Real-Time Persistence:** Profile changes and tag additions are saved directly to `config/perfil.json` without server restarts.

### 4.4 Profile & Sprint REST API Endpoints
- `GET /api/profiles`: Lists all profiles, search tags, resumes, and the current active user key.
- `POST /api/profiles/switch`: `{ "profile_key": "secondary_user" }` switches default active profile.
- `POST /api/profiles/:key/update`: Saves modified preferences, search tags, candidate metadata, and resume paths.
- `POST /api/profiles/:key/tags/add`: Appends unique search tags without duplicates.
- `POST /api/sprint/start`: `{ "maxJobs": 15, "timeframeDays": 7, "clearLogs": true }` initiates opportunity sprint with configurable lookback window and auto log reset.
- `POST /api/sprint/clear-logs`: Resets backend sprint logs.
- `POST /api/sprint/stop`: Aborts active sprint loop.
- `GET /api/sprint/progress`: Returns live sprint status, keyword, counts, timeframe, and terminal logs.
- `GET /api/sprint/analytics`: Aggregates top missing industry tags across filtered-out roles ($\le 7.0$).

### 4.5 AI Resume Review & Auto-Update Engine (FR-AI-01 to FR-AI-04)
The system incorporates an automated AI Resume Review and Auto-Update Engine running locally on the Vulkan GPU AI node:

```
Uploaded Resume (PDF/DOCX)
       │
       ▼
[FR-AI-01: Document Parsing] ──> unpdf / mammoth text extraction
       │
       ▼
[FR-AI-02: Context Alignment] ─> Cross-reference against job_search_tags & MES criteria
       │
       ├───> Mode A: Review & Recommend ──> Structured ATS Markdown Report (assets/resumes/reports/)
       │
       └───> Mode B: Auto-Update ─────────> ATS-Optimized Clean PDF (assets/resumes/optimized/)
                                           [FR-AI-04: Master Resume Preserved Untouched]
```

- **FR-AI-01 (Document Parsing):** Parses PDF (`unpdf`) and Word DOCX (`mammoth`) without formatting distortion or canvas dependencies.
- **FR-AI-02 (Context Alignment):** Cross-references resume text against active search tags and target parameters, scoring 0-100 ATS compatibility, matching tags, and missing industry keywords.
- **FR-AI-03 (Execution Mode Handling):** Supports `ai_mode: "recommend"` (gap analysis report) vs. `ai_mode: "autoupdate"` (programmatic rewrite and fresh PDF generation).
- **FR-AI-04 (Artifact Preservation):** Master uploaded resumes in `assets/resumes/` are strictly preserved. Optimized versions are stored in `assets/resumes/optimized/` and audit logs in `assets/resumes/reports/`.

#### Resume Engine REST Endpoints
- `POST /api/resumes/process`: Triggers Mode A (review) or Mode B (auto-update). Body: `{ profileKey, resumePath, mode, targetJobDesc }`.
- `GET /api/resumes`: Lists all stored PDF resumes.
- `POST /api/resumes/upload`: Uploads new PDF/DOCX resumes (up to 50 MB) and attaches them to the profile.
- `GET /api/resumes/download/:filename`: Streams master resume PDF inline.
- `GET /api/resumes/optimized/:filename`: Streams AI-optimized PDF resume inline.
#### Interactive Keyword Tagging & Search Query Integration
When running **Mode A (Review & Recommend)** or **Mode B (Auto-Update)**, the AI analyzes missing critical industry keywords (e.g. `GE Proficy Plant Applications`, `Siemens SIMATIC IT`, `Rockwell FactoryTalk`, `OPC UA`, `Kepware`). The report UI surfaces:
1. **`➕ Add Recommended Tags` Button:** Automatically extracts all missing industry keywords discovered in the report and merges them into the candidate's `job_search_tags` in `config/perfil.json` without duplicates.
2. **Interactive Keyword Badges:** Each missing keyword badge is an interactive pill (`+ Keyword`). Clicking any individual badge immediately appends that specific keyword to the profile and changes state to `✓ Keyword`.
3. **Instant Query Engine Update:** Added tags are instantly reflected in the dashboard header, the Profile modal tags editor, and passed to subsequent LinkedIn search iterations.

### 4.6 Threshold-Based AI Resume Optimization & Missing Tag Analytics (FR-TH-01 to FR-TH-03)
To prevent low-compatibility disqualifications and ensure high-conversion applications, the sprint loop implements strict score thresholds, dynamic pre-submission ATS resume tailoring, and post-sprint missing tag aggregation:

```
[Candidate Job Evaluation (Qwen 3.5 Vulkan GPU)]
                        │
       ┌────────────────┴────────────────┐
       ▼                                 ▼
Score > 7.0 (Qualifying Match)     Score ≤ 7.0 (Filtered Out)
       │                                 │
[FR-TH-01: Application Gate]       [FR-TH-01: Auto-Skip]
       │                                 │
[FR-TH-02: Pre-Submission          Zero applications submitted
 Resume Tailoring]                       │
 • Inject missing target keywords   [FR-TH-03: Post-Sprint Analytics]
 • Compile custom ATS PDF variant   • Aggregate missing keywords across all filtered roles
 • Queue for automatic submission   • Rank by occurrence frequency (e.g. Opcenter, ISA-95, TISAX)
                                    • One-click profile tag ingestion to boost future scores
```

#### Specifications:
| Requirement ID | Component / Feature | Description | Acceptance Criteria |
| :--- | :--- | :--- | :--- |
| **FR-TH-01** | **Match Score Gate (Threshold > 7.0)** | Evaluates job descriptions against candidate constraints and assigns a score out of 10. Roles scoring $\le 7.0$ are marked as `FILTERED_OUT` and skipped. Roles scoring $> 7.0$ trigger resume optimization and application queues. | Zero applications submitted for roles scoring 7 or below. Roles scoring above 7 automatically proceed. |
| **FR-TH-02** | **Pre-Submission Resume Tailoring** | For matches scoring $> 7.0$, the local LLM dynamically injects missing high-priority keywords from the job description into the candidate's resume payload and compiles an ATS PDF into `assets/resumes/optimized/tailored_<job_id>.pdf`. | Generated resume variant incorporates target keywords explicitly required by the specific job description. |
| **FR-TH-03** | **Post-Sprint Missing Tag Analytics** | After an Automated Opportunity Sprint concludes, aggregates all jobs that fell below the threshold (or were filtered out) into a ranked frequency report of top missing industry tags. | Outputs a clear summary list (e.g. "Siemens Opcenter", "ISA-95", "TISAX") with batch profile ingestion. |

#### Analytics Endpoints & UI Integration:
- `GET /api/sprint/analytics`: Returns the aggregated post-sprint missing keyword frequencies, sample roles, and recommendations.
- **Web UI Widget:** Surfaces a **Post-Sprint Missing Tag Analytics** card under the sprint console displaying missing tag count pills (e.g., `Siemens Opcenter (5)`), individual `⭐ Add` buttons, and an `➕ Add All Top Tags to Profile` batch button.
- **Tailored Resume Preview:** Inside `#pitch-modal`, qualifying matches display a **Job-Tailored ATS Resume (FR-TH-02)** section with direct PDF download and injected keywords tags.

### 4.7 Strategic LinkedIn Conversion & Recruiter Outreach Enhancements
To maximize search precision and reach the 30-day placement target, the system integrates LinkedIn-specific employer targeting, recruiter outreach automation, and pipeline conversion analytics:

1. **Company Blacklist & Priority Targets (`config/perfil.json`):**
   - `company_blacklist`: Automatically skips staffing agencies and high-volume recruiter body shops (e.g. *CyberCoders*, *Jobot*, *Robert Half*, *Actalent*, *Apex Systems*) before hydrating descriptions or running GPU inference.
   - `priority_targets`: Flags direct-hire enterprise employers and tier-1 system integrators (*Deloitte*, *Capgemini*, *EY*, *Rockwell Automation*, *Siemens*, *General Motors*, *Ford*, *Stellantis*) with a `⭐ Priority Target` badge.
2. **Hiring Manager Connection Invite Automation:**
   - For all matches $> 7.0/10$, the AI generates a strict $\le 300$-character LinkedIn connection request note tailored for the Engineering Director or Hiring Manager, directly accessible in `#pitch-modal` with a 1-click copy action.
3. **Recruiter InMail Triage & Sentiment Scoring:**
   - Dedicated `💬 InMail Assistant` modal analyzes inbound recruiter pitches.
   - Evaluates **Intent Score** (1-10) and categorizes into *High-Intent Screening Call*, *Medium-Intent Inquiry*, or *Low-Intent Mass Blast*.
   - Evaluates candidate constraint compliance (strictly enforces Senior MES scope and Remote / Detroit Metro 48307 location) and auto-drafts a guardrailed professional response.
4. **Candidate Pipeline Conversion Funnel Widget:**
   - Tracks the progression of opportunities across 4 stages: `Discovered` ➔ `Qualified (> 7.0)` ➔ `Applied` ➔ `Recruiter Replies`.
   - Displays real-time pass-through metrics: AI Gate Pass Rate %, Application Rate %, and Recruiter Reply Rate %.
5. **Endpoints:**
   - `GET /api/pipeline/conversion`: Returns funnel counts and conversion percentages.
   - `POST /api/recruiter/triage`: Evaluates message text and returns intent score, compliance checks, and drafted response.
   - `POST /api/jobs/:id/recruiter-reply`: Records inbound recruiter responses in the pipeline.

### 4.8 Dynamic Tag Architecture & Nationwide Remote Search
To ensure zero bias and strictly honor candidate search criteria:
1. **Dynamic Profile Tag Ingestion (Zero Hardcoding):**
   - The query orchestrator completely binds search keywords to `config/perfil.json` (`job_search_tags`).
   - Slicing limits (`.slice(0, 4)`) have been eliminated: all active tags (e.g. *Manufacturing Services Specialist*, *MES mplementation*, *MES Implementation*, *Digital Implementation*, *Senior Consultant*, *MES Engineer*) are sequentially queried.
2. **Nationwide Remote Job Search (`f_WT=2`):**
   - For remote-eligible candidates, queries systematically target both `"Remote"` and nationwide `"United States"` postings.
   - Injects LinkedIn's native Remote work filter `f_WT=2` across both LinkedIn MCP tool calls and fallback guest APIs, ensuring fully remote postings registered under general US geography (such as *Apriso MES Application Support Engineer*) are captured.

---

## 5. MCP Server Integrations
- **`linkedapi-mcp`**: Cloned and compiled at `linkedapi-mcp/dist/index.js` (see `SETUP_MCP.md` for tokens).
- **`figma-context-mcp`**: Cloned and compiled at `figma-context-mcp/dist/bin.js` (see `SETUP_MCP.md` for Figma API keys).

---

## 6. Daily Execution Runbook (Ubuntu 10.0.0.132)

### Step 1: Start Chrome CDP Debugging Session
```bash
tmux new -s cdp
google-chrome --headless=new --remote-debugging-port=9222 --remote-debugging-address=0.0.0.0 --user-data-dir="$HOME/.chrome-debug-profile"
# Detach with: Ctrl+B then D
```

### Step 2: Verify AI Server & Services Connectivity
Before launching the sprint, verify that both the Fedora AI Server and the Ubuntu local services are healthy:

1. **Verify Fedora AI Server (Qwen Model):**
   ```bash
   curl -s http://10.0.0.226:11434/api/tags | grep -q "qwen3.5:9b" && echo "✓ AI Server Ready (qwen3.5:9b)" || echo "✗ AI Server Not Responding"
   ```

2. **Verify Chrome CDP & Playwright MCP Connection:**
   ```bash
   curl -s http://127.0.0.1:9222/json/version | grep -q "webSocketDebuggerUrl" && echo "✓ Chrome CDP Ready" || echo "✗ Chrome CDP Not Found"
   ```

3. **Verify Web UI Dashboard (PM2):**
   ```bash
   pm2 status job-dashboard
   # Access Web UI in browser: http://10.0.0.132:3000
   ```

### Step 3: Run Application Sprint
```bash
cd /root/auto-apply-bot

# Run single sprint for User 1:
npm run aplicar -- --once --user 1

# Or run continuous multi-cycle loop:
npm run start
```
