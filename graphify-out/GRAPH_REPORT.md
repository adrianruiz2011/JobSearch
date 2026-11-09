# Graph Report - JobSearch  (2026-11-09)

## Corpus Check
- 66 files · ~97,183 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 1 file(s) not represented in the graph (top: (none) 1)

## Summary
- 1061 nodes · 1345 edges · 46 communities (38 shown, 8 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 13 edges (avg confidence: 0.85)
- Token cost: 2,400 input · 1,600 output

## Community Hubs (Navigation)
- Quality Gate & Constraints
- Git Workflow & Versioning
- Project Package Dependencies
- Architecture & System Topology
- Documentation & Architecture Records
- Master Profile & Candidate Qualifications
- Context Engineering & Boundaries
- Code Review & Quality Standards
- Task Planning & Breakdown
- Debugging & Error Recovery
- Production Shipping & Launch
- Test Driven Development
- Browser DevTools Automation
- CI/CD & Pipeline Automation
- Code Simplification & Clarity
- Deprecation & Schema Migration
- API & Contract Interface Design
- Frontend UI & Design System
- Security & Hardening Patterns
- Orchestrator & Sprint Coordination
- AI Service & Local Ollama GPU
- Express UI Dashboard Server
- Spec Driven Development
- Incremental Implementation
- Doubt Driven Review
- Interview & Requirements Extraction
- Web Performance Optimization
- Job Application Tracking Service
- Idea Refinement & Examples
- Observability & Logging Instrumentation
- Agent Skill Governance
- TypeScript Compiler Configuration
- LinkedIn MCP Client Integration
- Idea Refinement Criteria
- Source Driven Development
- Ideation Frameworks
- Backend Optimization Patterns
- Floor Guard Quality Enforcement
- Tailored Resume 4485619941
- Idea Refinement Helper Scripts
- Primary MES Candidate Resume
- Latest Master Resume Version
- Hardware Compute Benchmark
- Reference Colleague Profile
- Tailored Resume 4483456315
- Web Dashboard UI Front-End

## God Nodes (most connected - your core abstractions)
1. `git-workflow-and-versioning` - 50 edges
2. `Jobsearch` - 45 edges
3. `documentation-and-adrs` - 42 edges
4. `context-engineering` - 38 edges
5. `code-review-and-quality` - 37 edges
6. `planning-and-task-breakdown` - 31 edges
7. `debugging-and-error-recovery` - 30 edges
8. `shipping-and-launch` - 30 edges
9. `test-driven-development` - 29 edges
10. `browser-testing-with-devtools` - 27 edges

## Surprising Connections (you probably didn't know these)
- `SprintOrchestrator` --references--> `LinkedInMcpClient`  [EXTRACTED]
  src/agent/orchestrator.ts → src/services/linkedin.ts
- `SprintOrchestrator` --references--> `TrackerService`  [EXTRACTED]
  src/agent/orchestrator.ts → src/services/tracker.ts
- `SprintOrchestrator` --references--> `AIService`  [EXTRACTED]
  src/agent/orchestrator.ts → src/services/ai.ts
- `SprintOrchestrator` --references--> `ResumeEngine`  [EXTRACTED]
  src/agent/orchestrator.ts → src/services/resumeEngine.ts
- `SprintOrchestrator` --references--> `SprintProgress`  [EXTRACTED]
  src/agent/orchestrator.ts → src/types.ts

## Import Cycles
- None detected.

## Communities (46 total, 8 thin omitted)

### Community 0 - "Quality Gate & Constraints"
Cohesion: 0.05
Nodes (58): [tool, file, ...extra], isLocationCompliant(), SprintOrchestrator, run(), CONFIG, __dirname, __filename, ROOT_DIR (+50 more)

### Community 1 - "Git Workflow & Versioning"
Cohesion: 0.04
Nodes (51): [1.4.0] - 2025-06-12, 1. Check what you're about to commit, 1. Commit Early, Commit Often, 2. Atomic Commits, 2. Ensure no secrets (lists matching fil, 3. Descriptive Messages, 3. Run tests, 4. Keep Concerns Separate (+43 more)

### Community 2 - "Project Package Dependencies"
Cohesion: 0.05
Nodes (48): author, dependencies, dotenv@^18.0.9, express@^5.3.0, js-yaml@^4.1.0, mammoth@^1.13.0, @modelcontextprotocol/sdk@^1.32.2, pdf-lib@^1.17.1 (+40 more)

### Community 3 - "Architecture & System Topology"
Cohesion: 0.04
Nodes (46): 1. System Topology, 2. Clean Setup & Infrastructure Configur, 3. Installed AI Agent Skills Catalog (`., 4.1 Multi-User Schema (`config/perfil.js, 4.2 Preference Enforcement on Search & A, 4.3 Responsive UI Architecture & Streaml, 4.4 Profile & Sprint REST API Endpoints, 4.5 AI Resume Review & Auto-Update Engin (+38 more)

### Community 4 - "Documentation & Architecture Records"
Cohesion: 0.05
Nodes (43): [1.2.0] - 2025-01-20, Added, ADR-001: Use PostgreSQL for primary data, ADR Lifecycle, ADR Template, Alternatives Considered, API Documentation, Architecture (+35 more)

### Community 5 - "Master Profile & Candidate Qualifications"
Cohesion: 0.05
Nodes (41): ai_scoring_prompt, candidate, certifications, education, email, github, languages, linkedin (+33 more)

### Community 6 - "Context Engineering & Boundaries"
Cohesion: 0.05
Nodes (39): Anti-Patterns, Authentication (src/auth/), Boundaries, Code Conventions, Commands, Common Rationalizations, Compress before dropping, Confusion Management (+31 more)

### Community 7 - "Code Review & Quality Standards"
Cohesion: 0.05
Nodes (38): 1. Correctness, 2. Readability & Simplicity, 3. Architecture, 4. Security, 5. Performance, Architecture, Change Descriptions, Change Sizing (+30 more)

### Community 8 - "Task Planning & Breakdown"
Cohesion: 0.06
Nodes (32): Architecture Decisions, Checkpoint: After Tasks 1-3, Checkpoint: Complete, Checkpoint: Core Features, Checkpoint: Foundation, Common Rationalizations, Implementation Plan: [Feature/Project Na, planning-and-task-breakdown (+24 more)

### Community 9 - "Debugging & Error Recovery"
Cohesion: 0.06
Nodes (31): Build Failure Triage, Build the project (check for type/compil, Common Rationalizations, Debugging and Error Recovery, Error-Specific Patterns, Find which commit introduced the bug, Git will checkout midpoint commits; run , Instrumentation Guidelines (+23 more)

### Community 10 - "Production Shipping & Launch"
Cohesion: 0.06
Nodes (31): Accessibility, Code Quality, Common Rationalizations, Database Considerations, Documentation, Error Budget Release Gate, Error Reporting, Feature Flag Strategy (+23 more)

### Community 11 - "Test Driven Development"
Cohesion: 0.07
Nodes (30): Browser Testing with DevTools, Common Rationalizations, DAMP Over DRY in Tests, Decision Guide, Discover the Stack First, test-driven-development, Name Tests Descriptively, One Assertion Per Concept (+22 more)

### Community 12 - "Browser DevTools Automation"
Cohesion: 0.07
Nodes (28): Accessibility Verification with DevTools, Available Tools, Browser Testing with DevTools, Clean Console Standard, Common Rationalizations, Console Analysis Patterns, Content Boundary Markers, For Network Issues (+20 more)

### Community 13 - "CI/CD & Pipeline Automation"
Cohesion: 0.07
Nodes (28): Automation Beyond CI, Basic CI Pipeline, Build Cop Role, CI/CD and Automation, CI Optimization, Common Rationalizations, Dependabot / Renovate, Deploy preview on PR (Vercel/Netlify/etc (+20 more)

### Community 14 - "Code Simplification & Clarity"
Cohesion: 0.08
Nodes (26): 1. Preserve Behavior Exactly, 2. Follow Project Conventions, 3. Prefer Clarity Over Cleverness, 4. Maintain Balance, 5. Scope to What Changed, After, Before, Code Simplification (+18 more)

### Community 15 - "Deprecation & Schema Migration"
Cohesion: 0.08
Nodes (26): Adapter Pattern, Code Is a Liability, Common Rationalizations, Compulsory vs Advisory Deprecation, Core Principles, Database Schema Migrations (Expand/Contr, Deprecation and Migration, Deprecation Notice: OldService (+18 more)

### Community 16 - "API & Contract Interface Design"
Cohesion: 0.08
Nodes (25): 1. Contract First, 2. Consistent Error Semantics, 3. Validate at Boundaries, 4. Prefer Addition Over Modification, 5. Predictable Naming, 6. Honouring an Idempotency Key, API and Interface Design, Common Rationalizations (+17 more)

### Community 17 - "Frontend UI & Design System"
Cohesion: 0.08
Nodes (25): Accessibility (WCAG 2.1 AA), ARIA Labels, Avoid the AI Aesthetic, Color, Common Rationalizations, Component Architecture, Component Patterns, Design System Adherence (+17 more)

### Community 18 - "Security & Hardening Patterns"
Cohesion: 0.08
Nodes (25): Anti-patterns to Avoid, Common Rationalizations, Detailed Instructions, (for example .agents/skills/idea-refine , How It Works, [Idea Name], Idea Refine, Key Assumptions to Validate (+17 more)

### Community 19 - "Orchestrator & Sprint Coordination"
Cohesion: 0.08
Nodes (25): AI / LLM features, Always Do (No Exceptions), Ask First (Requires Human Approval), Authentication and sessions, Common Rationalizations, Dependencies and supply chain, Destructive operations on derived paths, Hardening Controls (+17 more)

### Community 20 - "AI Service & Local Ollama GPU"
Cohesion: 0.08
Nodes (25): Boundaries, Capability Map: [Initiative Name], Code Style, Commands, Common Rationalizations, Keeping the Spec Alive, spec-driven-development, Objective (+17 more)

### Community 21 - "Express UI Dashboard Server"
Cohesion: 0.08
Nodes (24): Common Rationalizations, Constraint-Driven Development, Constraints, Enforced with numbers, Escalation Path, Exceptions, Floor (always enforced, no setup require, Loading Constraints (+16 more)

### Community 22 - "Spec Driven Development"
Cohesion: 0.09
Nodes (23): Common Rationalizations, Contract-First Slicing, Implementation Rules, Increment Checklist, Incremental Implementation, incremental-implementation, Overview, Red Flags (+15 more)

### Community 23 - "Incremental Implementation"
Cohesion: 0.10
Nodes (21): Broken Access Control, Broken Authentication, Check for accidentally staged secrets — , Cross-Site Scripting (XSS), Data Classification, Dependency Audit Triage, Destructive Operations on Derived Paths, File Upload Safety (+13 more)

### Community 24 - "Doubt Driven Review"
Cohesion: 0.10
Nodes (20): Codex (read-only sandbox keeps the CLI f, Common Rationalizations, Doubt-Driven Development, Gemini ('--approval-mode plan' is read-o, Interaction with Other Skills, Loading Constraints, doubt-driven-development, mode and the prompt is read from stdin): (+12 more)

### Community 25 - "Interview & Requirements Extraction"
Cohesion: 0.11
Nodes (19): Common Rationalizations, Example, Interaction with Other Skills, Interview Me, Loading Constraints, interview-me, Output, Overview (+11 more)

### Community 26 - "Web Performance Optimization"
Cohesion: 0.11
Nodes (18): Bundle size check, Common Rationalizations, Core Web Vitals Targets, Lighthouse CI. The CLI package is @lhci/, performance-optimization, Overview, Performance Optimization, Red Flags (+10 more)

### Community 27 - "Job Application Tracking Service"
Cohesion: 0.29
Nodes (3): TrackerService, TrackedJob, TrackerData

### Community 28 - "Idea Refinement & Examples"
Cohesion: 0.12
Nodes (16): Example 1: Vague Early-Stage Concept (Fu, Example 2: Feature Idea Within an Existi, Example 3: Process/Workflow Idea (Non-Pr, Ideation Session Examples, Key Assumptions to Validate, Examples, MVP Scope, Not Doing (and Why) (+8 more)

### Community 29 - "Observability & Logging Instrumentation"
Cohesion: 0.12
Nodes (16): 1. Define "working" before instrumenting, 2. Pick the right signal for each questi, 3. Structured logging, 4. Metrics, 5. Distributed tracing, 6. Alerting, 7. Verify the telemetry itself, Common Rationalizations (+8 more)

### Community 30 - "Agent Skill Governance"
Cohesion: 0.13
Nodes (15): 1. Surface Assumptions, 2. Manage Confusion Actively, 3. Push Back When Warranted, 4. Enforce Simplicity, 5. Maintain Scope Discipline, 6. Verify, Don't Assume, Core Operating Behaviors, Failure Modes to Avoid (+7 more)

### Community 31 - "TypeScript Compiler Configuration"
Cohesion: 0.13
Nodes (14): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, lib, module, moduleResolution, outDir, resolveJsonModule (+6 more)

### Community 33 - "Idea Refinement Criteria"
Cohesion: 0.17
Nodes (12): 1. User Value, 2. Feasibility, 3. Differentiation, Assumption Audit, Core Evaluation Dimensions, Decision Framework, Refinement Criteria, Might Be True (Nice to Have) (+4 more)

### Community 34 - "Source Driven Development"
Cohesion: 0.17
Nodes (12): Common Rationalizations, source-driven-development, Overview, Red Flags, Source-Driven Development, Step 1: Detect Stack and Versions, Step 2: Fetch Official Documentation, Step 3: Implement Following Documented P (+4 more)

### Community 35 - "Ideation Frameworks"
Cohesion: 0.22
Nodes (9): Analogous Inspiration, Constraint-Based Ideation, First Principles Thinking, How Might We (HMW), Ideation Frameworks Reference, Jobs to Be Done (JTBD), Frameworks, Pre-mortem (+1 more)

### Community 36 - "Backend Optimization Patterns"
Cohesion: 0.22
Nodes (9): Connection Pool Exhaustion, Large Bundle Size, Missing Caching (Backend), Missing Image Optimization (Frontend), N+1 Queries (Backend), Optimization Patterns, Queries That Ignore Their Index, Unbounded Data Fetching (+1 more)

### Community 37 - "Floor Guard Quality Enforcement"
Cohesion: 0.40
Nodes (5): Adapting it, Contract, Floor guard: reference implementation, Floor Guard, Reference (Node, ~stack-agnostic pattern

### Community 38 - "Tailored Resume 4485619941"
Cohesion: 0.67
Nodes (3): Tailored 4485619941, GE Proficy, SAP ERP Integration

## Knowledge Gaps
- **770 isolated node(s):** `API and Interface Design`, `Overview`, `When to Use`, `Core Principles`, `Hyrum's Law` (+765 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 873 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **8 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `TrackerService` connect `Job Application Tracking Service` to `Quality Gate & Constraints`?**
  _High betweenness centrality (0.006) - this node is a cross-community bridge._
- **What connects `API and Interface Design`, `Overview`, `When to Use` to the rest of the system?**
  _770 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Quality Gate & Constraints` be split into smaller, more focused modules?**
  _Cohesion score 0.05275567344532862 - nodes in this community are weakly interconnected._
- **Why does `LinkedInMcpClient` connect `LinkedIn MCP Client Integration` to `Quality Gate & Constraints`?**
  _High betweenness centrality (0.005) - this node is a cross-community bridge._
- **Should `Git Workflow & Versioning` be split into smaller, more focused modules?**
  _Cohesion score 0.0392156862745098 - nodes in this community are weakly interconnected._
- **Should `Project Package Dependencies` be split into smaller, more focused modules?**
  _Cohesion score 0.05272108843537415 - nodes in this community are weakly interconnected._
- **Should `Architecture & System Topology` be split into smaller, more focused modules?**
  _Cohesion score 0.043478260869565216 - nodes in this community are weakly interconnected._