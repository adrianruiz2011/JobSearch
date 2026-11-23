import { AIService } from "../services/ai.js";
import { LinkedInMcpClient } from "../services/linkedin.js";
import { TrackerService, getTrackerForProfile } from "../services/tracker.js";
import { ResumeEngine } from "../services/resumeEngine.js";
import { getCandidateProfile } from "../services/profile.js";
import { getActiveUserProfile, loadMultiUserConfig } from "../configLoader.js";
import { sprintHistoryService, SprintHistoryService } from "../services/sprintHistory.js";
import {
  SprintProgress,
  SprintOptions,
  QueuedSprint,
  SprintExecutionLog,
  TrackedJob,
  JobDetails,
  ActiveUserProfile,
  PostSprintAnalytics,
  ConversionFunnelStats,
} from "../types.js";
import { CONFIG } from "../config.js";
import { detectWorkplaceType } from "../services/workplace.js";

export function isLocationCompliant(
  job: {
    location?: string;
    workplace_type?: string;
    title?: string;
    description?: string;
  },
  strictRemoteOnly: boolean = false,
  options?: { isNationwideUS?: boolean; localTarget?: string; allowedWorkModels?: string[] }
): { compliant: boolean; reason?: string } {
  const detectedWorkplace = detectWorkplaceType(job.title, job.location, job.description, job.workplace_type);
  const loc = (job.location || "").toLowerCase().trim();
  const title = (job.title || "").toLowerCase();
  const desc = (job.description || "").slice(0, 2000).toLowerCase();

  // If candidate specified allowed work models (e.g. ['remote', 'hybrid']), enforce them!
  if (options?.allowedWorkModels && options.allowedWorkModels.length > 0) {
    const allowed = options.allowedWorkModels.map((m) => m.toLowerCase().replace(/[^a-z]/g, ""));
    const currentModel = detectedWorkplace.toLowerCase().replace(/[^a-z]/g, "");
    if (!allowed.includes(currentModel)) {
      return {
        compliant: false,
        reason: `Work model "${detectedWorkplace}" is not permitted by candidate preferences (allowed: ${options.allowedWorkModels.join(", ")}).`,
      };
    }
  }

  // 1. Is it 100% Remote?
  const isRemote = detectedWorkplace === "Remote";

  if (isRemote) {
    return { compliant: true };
  }

  // If this phase is strictly Remote-Only, non-remote roles are rejected
  if (strictRemoteOnly) {
    return {
      compliant: false,
      reason: `Location "${job.location || "Unspecified"}" (${detectedWorkplace}) is not remote. Remote sprint phase requires 100% Remote roles.`,
    };
  }

  // 2. Nationwide USA: open to any location in USA with visa sponsorship
  if (options?.isNationwideUS) {
    const isInternational =
      /\b(argentina|brazil|mexico|spain|españa|uk|united kingdom|london|ireland|dublin|singapore|taiwan|india|china|japan|australia|germany|france|canada|netherlands|poland|italy)\b/i.test(loc) ||
      /\b(argentina|spain|ireland|singapore|taiwan|australia)\b/i.test(desc);

    if (isInternational) {
      return {
        compliant: false,
        reason: `Location "${job.location || "Unspecified"}" is outside the United States. Candidate requires US-based opportunities.`,
      };
    }
    return { compliant: true };
  }

  // 3. Local Target Matching (Target city/state or Michigan)
  const target = (options?.localTarget || "Detroit, MI").toLowerCase();
  const targetParts = target.split(",").map((s) => s.trim().toLowerCase());
  const targetCity = targetParts[0] || "detroit";
  const targetState = targetParts[1] || "mi";

  const isTargetCompliant =
    loc.includes(targetCity) ||
    loc.includes(targetState) ||
    (/\b(mi|michigan)\b/i.test(loc) && target.includes("mi")) ||
    /\b(detroit|auburn hills|rochester hills|troy|dearborn|ann arbor|grand rapids|warren|sterling heights|livonia|farmington hills|southfield|novi|plymouth|pontiac|flint|lansing|kalamazoo|birmingham|bloomfield|canton|clinton township|shelby township|macomb)\b/i.test(loc);

  if (isTargetCompliant) {
    return { compliant: true };
  }

  return {
    compliant: false,
    reason: `Location "${job.location || "Unspecified"}" (${detectedWorkplace}) violates geographic constraint. Candidate requires roles located in ${options?.localTarget || "Michigan"} or 100% Remote.`,
  };
}

export class SprintOrchestrator {
  private aiService: AIService;
  private linkedin: LinkedInMcpClient;
  private tracker: TrackerService;
  private resumeEngine: ResumeEngine;
  private activeSprint: SprintProgress | null = null;
  private abortController: AbortController | null = null;
  private isStopRequested: boolean = false;
  private customTrackerInjected: boolean = false;
  private sprintQueue: QueuedSprint[] = [];
  private sprintHistory: SprintHistoryService;
  private currentRunId: string | null = null;

  constructor(
    aiService = new AIService(),
    linkedin = new LinkedInMcpClient(),
    tracker?: TrackerService,
    resumeEngine = new ResumeEngine(aiService),
    sprintHistory = sprintHistoryService
  ) {
    this.aiService = aiService;
    this.linkedin = linkedin;
    if (tracker) {
      this.tracker = tracker;
      this.customTrackerInjected = true;
    } else {
      this.tracker = new TrackerService();
    }
    this.resumeEngine = resumeEngine;
    this.sprintHistory = sprintHistory;
  }

  public getHistory(limit: number = 50): SprintExecutionLog[] {
    return this.sprintHistory.getHistory(limit);
  }

  public getHistoryRun(id: string): SprintExecutionLog | undefined {
    return this.sprintHistory.getRun(id);
  }

  public clearHistory(): { removed_count: number } {
    return this.sprintHistory.clearHistory();
  }

  public isSprintRunning(): boolean {
    return Boolean(this.activeSprint && this.activeSprint.status === "running");
  }

  public getQueue(): QueuedSprint[] {
    return [...this.sprintQueue];
  }

  public clearQueue(): { removed_count: number } {
    const count = this.sprintQueue.length;
    this.sprintQueue = [];
    this.log(`🧹 Sprint queue cleared (${count} items removed).`);
    return { removed_count: count };
  }

  public removeFromQueue(id: string): boolean {
    const idx = this.sprintQueue.findIndex((q) => q.id === id);
    if (idx >= 0) {
      const removed = this.sprintQueue.splice(idx, 1)[0];
      this.log(`🗑️ Removed ${removed.source.toUpperCase()} sprint (${removed.id}) from queue.`);
      return true;
    }
    return false;
  }

  public enqueueSprint(
    options: SprintOptions = {},
    source: "cron" | "manual" = "manual"
  ): { queued: boolean; queuePosition: number; item: QueuedSprint; message: string } {
    const activeKeyFromDb = loadMultiUserConfig().active_profile || "primary_user";
    const profileKey = options.profileKey || activeKeyFromDb;

    // Deduplication for cron sprints
    if (source === "cron") {
      const existing = this.sprintQueue.find((q) => q.source === "cron" && q.profileKey === profileKey);
      if (existing) {
        const queuePosition = this.sprintQueue.indexOf(existing) + 1;
        return {
          queued: true,
          queuePosition,
          item: existing,
          message: `Scheduled 8-hour cron sprint is already queued at position #${queuePosition}.`,
        };
      }
    }

    const item: QueuedSprint = {
      id: `queue_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      source,
      profileKey,
      options,
      enqueued_at: new Date().toISOString(),
    };

    this.sprintQueue.push(item);
    const queuePosition = this.sprintQueue.length;
    this.log(`📥 [Queue] Enqueued ${source.toUpperCase()} sprint for "${profileKey}" (Position #${queuePosition} in queue).`);

    return {
      queued: true,
      queuePosition,
      item,
      message: `Sprint added to queue (Position #${queuePosition}). It will run automatically once the running sprint finishes.`,
    };
  }

  public scheduleQueueCheck(delayMs: number = 1500): void {
    setTimeout(() => {
      this.triggerNextQueuedSprint().catch((err) => {
        console.error("[SprintOrchestrator] Error processing next queued sprint:", err);
      });
    }, delayMs);
  }

  public async triggerNextQueuedSprint(): Promise<void> {
    if (this.sprintQueue.length === 0) {
      return;
    }
    if (this.isSprintRunning()) {
      return;
    }

    const nextItem = this.sprintQueue.shift();
    if (!nextItem) return;

    this.log(`\n============================================================`);
    this.log(`🔄 [Queue Manager] Executing queued ${nextItem.source.toUpperCase()} sprint for profile "${nextItem.profileKey}"... (${this.sprintQueue.length} remaining in queue)`);
    this.log(`============================================================\n`);

    this.isStopRequested = false;
    this.abortController = null;

    try {
      await this.startSprint({
        ...nextItem.options,
        profileKey: nextItem.profileKey,
        clearLogs: false,
      });
    } catch (err: any) {
      this.log(`❌ [Queue Manager] Failed to start queued sprint: ${err.message}`);
      this.scheduleQueueCheck(2000);
    }
  }

  public isStopped(): boolean {
    return this.isStopRequested || Boolean(this.abortController?.signal.aborted);
  }

  private async interruptibleSleep(ms: number): Promise<void> {
    const step = 50;
    let elapsed = 0;
    while (elapsed < ms && !this.isStopped()) {
      await new Promise((r) => setTimeout(r, Math.min(step, ms - elapsed)));
      elapsed += step;
    }
  }

  public getProgress(): SprintProgress {
    if (!this.activeSprint) {
      return {
        status: "idle",
        processed_count: 0,
        suitable_count: 0,
        logs: [],
      };
    }
    return this.activeSprint;
  }

  public clearLogs(): void {
    if (this.activeSprint) {
      this.activeSprint.logs = [];
    }
  }

  private log(msg: string) {
    const timestamp = new Date().toLocaleTimeString();
    const formatted = `[${timestamp}] ${msg}`;
    console.log(formatted);
    if (this.activeSprint) {
      this.activeSprint.logs.push(formatted);
      if (this.activeSprint.logs.length > 500) {
        this.activeSprint.logs.shift();
      }
    }
  }

  public async startSprint(options: SprintOptions = {}): Promise<SprintProgress> {
    if (this.activeSprint && this.activeSprint.status === "running") {
      throw new Error("A sprint is already currently running.");
    }

    // Default to 7 days, support 7, 15, or 30 days
    const timeframeDays = options.timeframeDays && [7, 15, 30].includes(options.timeframeDays)
      ? options.timeframeDays
      : 7;

    const activeKeyFromDb = loadMultiUserConfig().active_profile || "primary_user";
    const profileKey = options.profileKey || activeKeyFromDb;
    if (options.profileKey || !this.customTrackerInjected) {
      this.tracker = getTrackerForProfile(profileKey);
    }

    const profile = getCandidateProfile(profileKey);
    let activeUser: ActiveUserProfile | null = null;
    try {
      activeUser = getActiveUserProfile(profileKey);
    } catch {
      // master_profile.yaml fallback
    }

    // Bind tags dynamically from config/perfil.json or fallback to profile
    const loadedSearchTags = activeUser?.job_search_tags?.length
      ? activeUser.job_search_tags
      : profile.search_criteria.keywords;

    const prefs = activeUser?.preferences;
    if (prefs?.ai_model) {
      this.aiService.setModel(prefs.ai_model);
    }
    const hasVisaReq = Boolean(prefs?.visa_sponsorship || prefs?.requires_sponsorship);
    const isNationwideUS = Boolean(
      prefs?.nationwide_us ||
      prefs?.target_city_state === "United States" ||
      profile.work_preferences?.nationwide_us ||
      (hasVisaReq && (!prefs?.work_models || prefs?.work_models.length === 0 || !prefs?.target_city_state || prefs?.target_city_state === "United States"))
    );

    const baseKeywords = options.keywords || loadedSearchTags;
    const keywords: string[] = [];
    for (const kw of baseKeywords) {
      if (hasVisaReq && !kw.toLowerCase().includes("sponsorship")) {
        const sponsorKw = `${kw} sponsorship`;
        if (!keywords.includes(sponsorKw)) keywords.push(sponsorKw);
      }
      if (!keywords.includes(kw)) keywords.push(kw);
    }

    const localTarget = isNationwideUS
      ? "United States"
      : prefs?.target_city_state || (prefs?.target_zip ? `${prefs.target_zip}` : "Detroit, MI");

    const rawWorkModels = prefs?.work_models;
    const hasSpecifiedModels = Array.isArray(rawWorkModels) && rawWorkModels.length > 0;
    
    const wantsRemote = Boolean(
      prefs?.remote_only ||
      (hasSpecifiedModels ? rawWorkModels.includes("remote") : true)
    );
    const wantsLocal = Boolean(
      !prefs?.remote_only &&
      (isNationwideUS || (hasSpecifiedModels ? (rawWorkModels.includes("hybrid") || rawWorkModels.includes("on-site")) : true))
    );

    this.log(`\n============================================================`);
    this.log(`🚀 [Sprint Engine] Starting sprint for candidate: "${activeUser?.user_metadata?.full_name || profileKey}" (${profileKey})`);
    this.log(`   Database Constraints Loaded:`);
    this.log(`   - Allowed Work Models: ${rawWorkModels && rawWorkModels.length > 0 ? rawWorkModels.join(", ") : "All Models / Unrestricted"}`);
    this.log(`   - Visa Sponsorship Gate: ${hasVisaReq ? "ACTIVE (Strict sponsorship requirement)" : "INACTIVE (Standard evaluation)"}`);
    this.log(`   - Search Scope / Geography: ${isNationwideUS ? "Nationwide USA (all 50 states + US Remote)" : localTarget}`);
    this.log(`   - Strict Remote Only: ${prefs?.remote_only ? "YES" : "NO"}`);
    this.log(`============================================================\n`);

    interface SprintPhase {
      name: string;
      location: string;
      isRemoteOnly: boolean;
    }

    const phases: SprintPhase[] = [];
    if (options.locations && options.locations.length > 0) {
      for (const loc of options.locations) {
        phases.push({
          name: loc.toLowerCase() === "remote" ? "Remote Only" : `Local (${loc})`,
          location: loc,
          isRemoteOnly: loc.toLowerCase() === "remote",
        });
      }
    } else if (isNationwideUS) {
      phases.push({
        name: "Phase 1: Nationwide USA (Any Location in US with Visa Sponsorship)",
        location: "United States",
        isRemoteOnly: false,
      });
      phases.push({
        name: "Phase 2: US Remote Only (100% Remote with Visa Sponsorship)",
        location: "Remote",
        isRemoteOnly: true,
      });
    } else {
      // Phase 1: Local first
      if (wantsLocal) {
        phases.push({
          name: `Phase 1: Local & Nearby (${localTarget})`,
          location: localTarget,
          isRemoteOnly: false,
        });
      }
      // Phase 2: Remote-Only second (executed after local sprint finishes)
      if (wantsRemote) {
        phases.push({
          name: `Phase 2: Remote Only (100% Remote, post-local search)`,
          location: "Remote",
          isRemoteOnly: true,
        });
      }
      if (phases.length === 0) {
        phases.push({
          name: `Local Search (${localTarget})`,
          location: localTarget,
          isRemoteOnly: false,
        });
      }
    }

    const maxJobs = options.maxJobs || 15;
    const maxJobsPerPhase = options.maxJobsPerPhase || options.maxJobs || 15;

    this.isStopRequested = false;
    this.abortController = new AbortController();
    
    // Reset logs for new sprint run
    this.activeSprint = {
      status: "running",
      processed_count: 0,
      suitable_count: 0,
      filtered_count: 0,
      timeframe_days: timeframeDays,
      logs: [],
      started_at: new Date().toISOString(),
    };

    const runId = options.runId || `sprint_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    this.currentRunId = runId;
    const userName = activeUser?.user_metadata?.full_name || profile.candidate.name || "Primary Candidate";
    this.sprintHistory.startRun({
      id: runId,
      profile_key: profileKey,
      user_name: userName,
      source: options.source || "manual",
      target_locations: phases.map((p) => p.location),
      target_keywords: keywords,
      timeframe_days: timeframeDays,
    });

    const profileLabel = activeUser ? ` (Profile: ${activeUser.profile_key})` : "";
    this.log(`🧹 Terminal logs cleared for fresh sprint run.`);
    this.log(`🚀 Starting JobSearch Sprint for candidate: ${profile.candidate.name}${profileLabel}`);
    this.log(`⏱️ Timeframe Filter: Past ${timeframeDays} Days (${timeframeDays === 7 ? "Default" : timeframeDays === 30 ? "Expanded / New Candidates" : "Extended"})`);
    if (activeUser) {
      this.log(`📎 Resume: ${activeUser.resume_path} (${activeUser.resume_exists ? "Verified on disk" : "Pending upload"})`);
      let prefSummary = isNationwideUS
        ? "Nationwide USA Target (Any Location in US & Remote with Visa Sponsorship)"
        : prefs?.remote_only
        ? "100% Remote Only"
        : (wantsLocal && wantsRemote)
        ? `Phase 1: Local (${localTarget}) ➔ Phase 2: Remote Follow-Up`
        : wantsRemote
        ? "100% Remote Only"
        : `Local Only (${localTarget})`;
      this.log(`⚙️ Search Preferences: ${prefSummary}`);
      this.log(`🛂 Work Authorization: ${hasVisaReq ? "Visa Sponsorship REQUIRED (Targeting roles across USA offering visa sponsorship)" : "Standard / No Sponsorship Required"}`);
    }
    this.log(`🎯 Active Search Tags: ${keywords.join(" | ")}`);
    this.log(`📍 Execution Order: ${phases.map((p, idx) => `Phase ${idx + 1}: ${p.name} (Quota: ${maxJobsPerPhase} evaluated jobs)`).join(" ➔ ")}`);

    // Run asynchronously
    this.runSprintLoop(keywords, phases, maxJobsPerPhase, timeframeDays, profile, activeUser, options.totalMaxJobs)
      .catch((err) => {
        this.log(`❌ Sprint encountered error: ${err.message}`);
        if (this.activeSprint) {
          this.activeSprint.status = "error";
          this.activeSprint.error = err.message;
          this.activeSprint.completed_at = new Date().toISOString();
        }
        if (this.currentRunId) {
          this.sprintHistory.finishRun(this.currentRunId, {
            status: "FAILED",
            error_message: err.message,
            failure_details: err.stack || err.message,
            logs: this.activeSprint?.logs || [],
            evaluated_count: this.activeSprint?.processed_count || 0,
            suitable_count: this.activeSprint?.suitable_count || 0,
            filtered_count: this.activeSprint?.filtered_count || 0,
          });
        }
      })
      .finally(() => {
        this.scheduleQueueCheck();
      });

    return this.activeSprint;
  }

  public stopSprint(clearQueue: boolean = false): void {
    this.isStopRequested = true;
    if (clearQueue) {
      this.clearQueue();
    }
    if (this.abortController) {
      try {
        this.abortController.abort();
      } catch {
        // ignore
      }
    }
    try {
      this.linkedin.abortPendingRequests("Sprint stopped by user");
    } catch {
      // ignore
    }
    if (this.activeSprint) {
      this.activeSprint.status = "completed";
      this.activeSprint.completed_at = new Date().toISOString();
      this.activeSprint.current_keyword = undefined;
      this.log("⏹️ Sprint stopped by user.");
    }
    if (this.currentRunId) {
      this.sprintHistory.finishRun(this.currentRunId, {
        status: "STOPPED",
        error_message: "Sprint halted by user.",
        failure_reason: "Manually halted by user",
        logs: this.activeSprint?.logs || [],
        evaluated_count: this.activeSprint?.processed_count || 0,
        suitable_count: this.activeSprint?.suitable_count || 0,
        filtered_count: this.activeSprint?.filtered_count || 0,
      });
    }
  }

  public getMissingTagAnalytics(): PostSprintAnalytics {
    const filtered = this.tracker.getFilteredJobs();
    return this.aiService.aggregateMissingTags(filtered);
  }

  public getConversionFunnel(): ConversionFunnelStats {
    const data = this.tracker.getData();
    const jobs = data.jobs;
    const discovered = jobs.length;
    const evaluated = jobs.filter((j) => j.evaluation !== undefined).length;
    const suitable = jobs.filter((j) => j.status === "SUITABLE" || (j.evaluation && j.evaluation.score > 7.0)).length;
    const applied = jobs.filter((j) => j.status === "APPLIED").length;
    const recruiter_replies = jobs.filter((j) => Boolean(j.recruiter_reply_received) || (j.notes && j.notes.includes("Reply"))).length;

    const pass_rate_pct = evaluated > 0 ? Math.round((suitable / evaluated) * 100) : 0;
    const apply_rate_pct = suitable > 0 ? Math.round((applied / suitable) * 100) : 0;
    const reply_rate_pct = applied > 0 ? Math.round((recruiter_replies / applied) * 100) : 0;

    return {
      discovered,
      evaluated,
      suitable,
      applied,
      recruiter_replies,
      pass_rate_pct,
      apply_rate_pct,
      reply_rate_pct,
    };
  }

  private async runSprintLoop(
    keywords: string[],
    phases: Array<{ name: string; location: string; isRemoteOnly: boolean }>,
    maxJobsPerPhase: number,
    timeframeDays: number,
    profile: ReturnType<typeof getCandidateProfile>,
    activeUser?: ActiveUserProfile | null,
    totalMaxJobs?: number
  ) {
    const prefs = activeUser?.preferences;
    const profileKey = activeUser?.profile_key || "primary_user";
    const hasVisaReq = Boolean(prefs?.visa_sponsorship || prefs?.requires_sponsorship);
    const isNationwideUS = Boolean(
      prefs?.nationwide_us ||
      prefs?.target_city_state === "United States" ||
      profile.work_preferences?.nationwide_us ||
      (hasVisaReq && (!prefs?.work_models || prefs?.work_models.length === 0 || !prefs?.target_city_state || prefs?.target_city_state === "United States"))
    );
    const localTarget = isNationwideUS
      ? "United States"
      : prefs?.target_city_state || (prefs?.target_zip ? `${prefs.target_zip}` : "Detroit, MI");

    let totalProcessed = 0;
    let totalSuitable = 0;
    let totalFiltered = 0;
    const sprintEvaluatedJobs: TrackedJob[] = [];

    for (let phaseIdx = 0; phaseIdx < phases.length; phaseIdx++) {
      const phase = phases[phaseIdx];
      if (this.isStopped()) break;
      if (totalMaxJobs && totalProcessed >= totalMaxJobs) {
        this.log(`🏁 Global limit of ${totalMaxJobs} evaluated jobs reached across all phases.`);
        break;
      }

      const phaseNum = phaseIdx + 1;
      const totalPhases = phases.length;
      let phaseProcessed = 0;
      let phaseSuitable = 0;
      let phaseFiltered = 0;

      this.log(`\n============================================================`);
      this.log(`🚀 [${phase.name}] Starting Phase ${phaseNum}/${totalPhases}`);
      this.log(`📍 Location Target: "${phase.location}" | Filter Mode: ${phase.isRemoteOnly ? "Strictly 100% US Remote" : (isNationwideUS ? "Nationwide USA (Any Location in US with Visa Sponsorship)" : `${localTarget} On-Site / Hybrid / Local`)}`);
      this.log(`🎯 Quota: up to ${maxJobsPerPhase} evaluated jobs for this phase`);
      this.log(`============================================================\n`);

      for (const kw of keywords) {
        if (this.isStopped()) break;
        if (phaseProcessed >= maxJobsPerPhase) break;
        if (totalMaxJobs && totalProcessed >= totalMaxJobs) break;

        const phaseTag = phase.isRemoteOnly ? "Remote" : (isNationwideUS ? "USA Wide" : "Local");
        this.activeSprint!.current_keyword = `${kw} [${phaseTag}]`;
        const searchKw = phase.isRemoteOnly && !kw.toLowerCase().includes("remote") ? `${kw} remote` : kw;
        this.log(`🔍 [${phaseTag}] Searching LinkedIn for "${searchKw}" in "${phase.location}" (past ${timeframeDays} days)...`);

        try {
          const rawResults = await this.linkedin.searchJobs(searchKw, phase.location, timeframeDays);
          this.log(`📋 [${phaseTag}] Found ${rawResults.length} postings for "${searchKw}" in "${phase.location}" (window: ${timeframeDays}d)`);

          for (const item of rawResults) {
            if (this.isStopped()) break;
            if (phaseProcessed >= maxJobsPerPhase) break;
            if (totalMaxJobs && totalProcessed >= totalMaxJobs) break;

            const jobId = String(item.job_id || item.id || item.urn || "");
            if (!jobId) continue;

            // Check if already tracked
            const existing = this.tracker.getJob(jobId);
            if (existing && existing.evaluation) {
              this.log(`⏭️ Job ${jobId} already evaluated (${existing.title} at ${existing.company}) - skipping`);
              continue;
            }

            // Remote Phase Fast Pre-Filter:
            if (phase.isRemoteOnly) {
              const detected = detectWorkplaceType(item.title, item.location, item.snippet || item.description, item.workplace_type);
              if (detected !== "Remote") {
                this.log(`⏩ [Fast-Skip Non-Remote] "${item.title || "Job"}" at "${item.company || "Company"}" (${item.location}, ${detected}) is not Remote. Skipping in Remote Phase.`);
                continue;
              }
            }

            // Quick title blacklist check
            const title = (item.title || item.job_title || "").toLowerCase();
            const blacklistedTerm = profile.search_criteria.title_blacklist.find((term) =>
              title.includes(term.toLowerCase())
            );
            if (blacklistedTerm) {
              this.log(`🚫 Filtering out blacklisted title: "${title}" (matched: "${blacklistedTerm}")`);
              const filteredJob: TrackedJob = {
                job_id: jobId,
                user_profile_key: profileKey,
                title: item.title || "Unknown",
                company: item.company || "Unknown",
                location: item.location || phase.location,
                workplace_type: item.workplace_type || "Unspecified",
                easy_apply: Boolean(item.easy_apply),
                discovered_at: new Date().toISOString(),
                status: "FILTERED_OUT",
                notes: `Title blacklisted: ${blacklistedTerm}`,
              };
              this.tracker.upsertJob(filteredJob);
              sprintEvaluatedJobs.push(filteredJob);
              totalFiltered++;
              if (this.activeSprint) this.activeSprint.filtered_count = totalFiltered;
              continue;
            }

            // Company Blacklist & Priority Target Check
            const companyName = item.company || "Unknown";
            const companyLower = companyName.toLowerCase();

            const blacklistedCompany = prefs?.company_blacklist?.find((b: string) =>
              companyLower.includes(b.toLowerCase())
            );
            if (blacklistedCompany) {
              this.log(`🚫 Filtering out blacklisted company/agency: "${companyName}" (matched: "${blacklistedCompany}")`);
              const filteredJob: TrackedJob = {
                job_id: jobId,
                user_profile_key: profileKey,
                title: item.title || "Unknown",
                company: companyName,
                location: item.location || phase.location,
                workplace_type: item.workplace_type || "Unspecified",
                easy_apply: Boolean(item.easy_apply),
                discovered_at: new Date().toISOString(),
                status: "FILTERED_OUT",
                notes: `Company blacklisted: ${blacklistedCompany}`,
              };
              this.tracker.upsertJob(filteredJob);
              sprintEvaluatedJobs.push(filteredJob);
              totalFiltered++;
              if (this.activeSprint) this.activeSprint.filtered_count = totalFiltered;
              continue;
            }

            const isPriorityTarget = Boolean(
              prefs?.priority_targets?.some((p: string) => companyLower.includes(p.toLowerCase()))
            );
            if (isPriorityTarget) {
              this.log(`⭐ Identified Priority Target employer: "${companyName}"`);
            }

            if (this.isStopped()) break;

            // Fetch full details
            this.log(`📄 Fetching full details for job ${jobId}...`);
            let details: JobDetails;
            try {
              details = await this.linkedin.getJobDetails(jobId, item);
            } catch (err: any) {
              this.log(`⚠️ Failed to fetch details for ${jobId}: ${err.message}. Using summary data.`);
              details = {
                job_id: jobId,
                title: item.title || kw,
                company: item.company || "Unknown Company",
                location: item.location || phase.location,
                workplace_type: detectWorkplaceType(item.title || kw, item.location || phase.location, item.description || item.snippet, item.workplace_type),
                description: item.description || item.snippet || "No description provided.",
                apply_url: `https://www.linkedin.com/jobs/view/${jobId}`,
                easy_apply: Boolean(item.easy_apply),
              };
            }

            if (this.isStopped()) break;

            // Strict Location Constraint Check: Remote, Nationwide US, or Local
            const locCheck = isLocationCompliant(details, phase.isRemoteOnly, {
              isNationwideUS,
              localTarget,
              allowedWorkModels: prefs?.work_models,
            });
            if (!locCheck.compliant) {
              const filterLabel = phase.isRemoteOnly ? "non-Remote job in Remote Phase" : (isNationwideUS ? "non-US / disallowed work-model job" : "geographic-mismatch job");
              this.log(`🚫 Filtering out ${filterLabel}: "${details.title}" at "${details.company}" (${details.location}, ${details.workplace_type || "Hybrid/On-site"})`);
              const filteredJob: TrackedJob = {
                job_id: jobId,
                user_profile_key: profileKey,
                title: details.title,
                company: details.company,
                location: details.location,
                workplace_type: details.workplace_type || detectWorkplaceType(details.title, details.location, details.description),
                salary: details.salary || this.aiService.extractSalaryFromText(details.description),
                apply_url: details.apply_url,
                easy_apply: Boolean(details.easy_apply),
                discovered_at: new Date().toISOString(),
                status: "FILTERED_OUT",
                notes: locCheck.reason,
                evaluation: {
                  score: 2.0,
                  matches_constraints: false,
                  fit_summary: locCheck.reason || "Non-compliant location",
                  pros: [],
                  cons: [locCheck.reason || "Geographic constraint mismatch"],
                  missing_keywords: [],
                  pitch_angle: "N/A - Geographic constraints prevent engagement.",
                  status: "REJECTED",
                  evaluated_at: new Date().toISOString(),
                },
              };
              this.tracker.upsertJob(filteredJob);
              sprintEvaluatedJobs.push(filteredJob);
              totalFiltered++;
              if (this.activeSprint) this.activeSprint.filtered_count = totalFiltered;
              continue;
            }

            if (this.isStopped()) break;

            // Score with AI Server (Fedora Qwen 3.5 Vulkan)
            this.log(`🧠 Scoring with Qwen 3.5 GPU AI: "${details.title}" at "${details.company}"...`);
            const evaluation = await this.aiService.evaluateJob(details, profile, activeUser?.preferences);
            const extractedSalary = evaluation.salary || details.salary || this.aiService.extractSalaryFromText(details.description);
            totalProcessed++;
            phaseProcessed++;
            this.activeSprint!.processed_count = totalProcessed;

            if (this.isStopped()) break;

            // FR-TH-01: Match Score Gate: Threshold > 7.0 AND Location Compliant
            const score = evaluation.score;
            const isMatch = evaluation.matches_constraints && score > 7.0 && locCheck.compliant;

            let tailored = undefined;
            let tailoredResumePath: string | undefined = undefined;

            if (isMatch) {
              totalSuitable++;
              phaseSuitable++;
              this.activeSprint!.suitable_count = totalSuitable;
              this.log(`🌟 MATCH FOUND! Score: ${score}/10 > 7.0 threshold (${details.title} at ${details.company})`);
              this.log(`   Fit: ${evaluation.fit_summary}`);
              if (extractedSalary) {
                this.log(`   💰 Stated Compensation: ${extractedSalary}`);
              }

              if (this.isStopped()) break;

              // FR-TH-02: Pre-Submission Resume Tailoring
              try {
                const missingTags = evaluation.missing_keywords || [];
                this.log(`🎯 [FR-TH-02] Tailoring resume with target keywords: ${missingTags.join(", ") || "Standard MES"}...`);
                const tailoredResume = await this.resumeEngine.tailorResumeForJob({
                  job: details,
                  candidate: profile,
                  evaluation,
                  sourceResumePath: activeUser?.resolved_resume_path,
                });
                tailoredResumePath = tailoredResume.tailoredPdfPath;
                this.log(`📄 Generated tailored ATS resume: ${tailoredResume.tailoredPdfFilename}`);

                if (this.isStopped()) break;

                this.log(`✍️ Pre-generating tailored cover letter & recruiter message...`);
                tailored = await this.aiService.tailorApplication(details, profile, evaluation);
                tailored.tailored_resume_path = tailoredResume.tailoredPdfPath;
                tailored.tailored_resume_filename = tailoredResume.tailoredPdfFilename;
                tailored.injected_keywords = tailoredResume.injectedKeywords;
              } catch (tailorErr: any) {
                this.log(`⚠️ Resume tailoring notice: ${tailorErr.message}. Fallback to standard materials.`);
                tailored = await this.aiService.tailorApplication(details, profile, evaluation);
              }
            } else {
              totalFiltered++;
              phaseFiltered++;
              if (this.activeSprint) this.activeSprint.filtered_count = totalFiltered;
              const reason = !evaluation.matches_constraints
                ? `Location/constraint mismatch (${evaluation.cons.join(", ")})`
                : `Score ${score}/10 <= 7.0 threshold`;
              this.log(`🚫 [FR-TH-01] Filtered Out (${reason}): "${details.title}" at "${details.company}". Skipping application.`);
            }

            const trackedJob: TrackedJob = {
              job_id: jobId,
              user_profile_key: profileKey,
              title: details.title,
              company: details.company,
              location: details.location,
              workplace_type: details.workplace_type || detectWorkplaceType(details.title, details.location, details.description),
              salary: extractedSalary,
              apply_url: details.apply_url,
              easy_apply: details.easy_apply || false,
              discovered_at: new Date().toISOString(),
              status: isMatch ? "SUITABLE" : (!evaluation.matches_constraints ? "REJECTED" : "FILTERED_OUT"),
              evaluation,
              tailored,
              tailored_resume_path: tailoredResumePath,
              is_priority_target: isPriorityTarget,
              recruiter_connection_note: tailored?.connection_request_note,
              notes: isMatch ? undefined : `Filtered out: Score ${score}/10 (Threshold > 7.0)`,
            };

            this.tracker.upsertJob(trackedJob);
            sprintEvaluatedJobs.push(trackedJob);

            if (this.isStopped()) break;
            if (phaseProcessed >= maxJobsPerPhase) {
              this.log(`🎯 [${phase.name}] Reached phase quota of ${maxJobsPerPhase} evaluated jobs.`);
              break;
            }

            // Polite delay between requests to avoid rate limits (interruptible)
            await this.interruptibleSleep(2000);
          }
        } catch (err: any) {
          if (!this.isStopped()) {
            this.log(`⚠️ Search error on "${kw}" in "${phase.location}": ${err.message}`);
          }
        }
      }

      this.log(`\n✅ [${phase.name}] Phase ${phaseNum}/${totalPhases} Complete: ${phaseProcessed}/${maxJobsPerPhase} quota evaluated in this phase (${phaseSuitable} suitable, ${phaseFiltered} filtered out).`);
      if (phaseIdx < phases.length - 1 && !this.isStopped()) {
        const nextPhase = phases[phaseIdx + 1];
        this.log(`➡️ Advancing to Phase ${phaseIdx + 2}/${totalPhases}: ${nextPhase.name} (Fresh quota: up to ${maxJobsPerPhase} evaluated jobs)...\n`);
      }
    }

    // FR-TH-03: Post-Sprint Missing Tag Analytics
    const analytics = this.aiService.aggregateMissingTags(sprintEvaluatedJobs);
    if (this.activeSprint) {
      this.activeSprint.analytics = analytics;
      this.activeSprint.status = "completed";
      this.activeSprint.completed_at = new Date().toISOString();
      this.activeSprint.current_keyword = undefined;

      if (this.isStopped()) {
        this.log(`⏹️ Sprint halted by user. Processed ${totalProcessed} jobs across executed phases (${totalSuitable} matches, ${totalFiltered} filtered out).`);
      } else {
        this.log(`🏁 Sprint complete! Processed ${totalProcessed} jobs across all ${phases.length} phases, found ${totalSuitable} high-confidence matches (> 7.0), ${totalFiltered} filtered out.`);
      }

      if (this.currentRunId) {
        const status = this.isStopped() ? "STOPPED" : "COMPLETED";
        this.sprintHistory.finishRun(this.currentRunId, {
          status,
          logs: this.activeSprint?.logs || [],
          evaluated_count: totalProcessed,
          suitable_count: totalSuitable,
          filtered_count: totalFiltered,
        });
      }
    }
  }
}

