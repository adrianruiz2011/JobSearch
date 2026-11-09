import { AIService } from "../services/ai.js";
import { LinkedInMcpClient } from "../services/linkedin.js";
import { TrackerService } from "../services/tracker.js";
import { ResumeEngine } from "../services/resumeEngine.js";
import { getCandidateProfile } from "../services/profile.js";
import { getActiveUserProfile } from "../configLoader.js";
import {
  SprintProgress,
  SprintOptions,
  TrackedJob,
  JobDetails,
  ActiveUserProfile,
  PostSprintAnalytics,
  ConversionFunnelStats,
} from "../types.js";
import { CONFIG } from "../config.js";

export function isLocationCompliant(job: {
  location?: string;
  workplace_type?: string;
  title?: string;
  description?: string;
}): { compliant: boolean; reason?: string } {
  const loc = (job.location || "").toLowerCase().trim();
  const workplace = (job.workplace_type || "").toLowerCase().trim();
  const title = (job.title || "").toLowerCase();
  const desc = (job.description || "").slice(0, 2000).toLowerCase();

  // 1. Is it 100% Remote?
  const isRemote =
    workplace === "remote" ||
    loc === "remote" ||
    loc.startsWith("remote,") ||
    loc.endsWith(", remote") ||
    loc.includes("(remote)") ||
    title.includes("remote") ||
    /\b(100% remote|fully remote|work from home)\b/i.test(desc);

  if (isRemote) {
    return { compliant: true };
  }

  // 2. If it is Hybrid or On-site, it MUST be located in Michigan
  const isMichigan =
    /\b(mi|michigan)\b/i.test(loc) ||
    /\b(detroit|auburn hills|rochester hills|troy|dearborn|ann arbor|grand rapids|warren|sterling heights|livonia|farmington hills|southfield|novi|plymouth|pontiac|flint|lansing|kalamazoo|birmingham|bloomfield|canton|clinton township|shelby township|macomb)\b/i.test(loc);

  if (isMichigan) {
    return { compliant: true };
  }

  return {
    compliant: false,
    reason: `Location "${job.location || "Unspecified"}" (${job.workplace_type || "Hybrid/On-site"}) violates geographic constraint. Candidate strictly requires 100% Remote OR roles located in Michigan.`,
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

  constructor(
    aiService = new AIService(),
    linkedin = new LinkedInMcpClient(),
    tracker = new TrackerService(),
    resumeEngine = new ResumeEngine(aiService)
  ) {
    this.aiService = aiService;
    this.linkedin = linkedin;
    this.tracker = tracker;
    this.resumeEngine = resumeEngine;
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

    const profile = getCandidateProfile();
    let activeUser: ActiveUserProfile | null = null;
    try {
      activeUser = getActiveUserProfile();
    } catch {
      // master_profile.yaml fallback
    }

    // Bind tags dynamically from config/perfil.json or fallback to profile
    const loadedSearchTags = activeUser?.job_search_tags?.length
      ? activeUser.job_search_tags
      : profile.search_criteria.keywords;

    const keywords = options.keywords || loadedSearchTags;
    
    // Bind locations based on user preferences (Remote and Michigan local target)
    const prefs = activeUser?.preferences;
    let defaultLocations: string[] = ["Remote"];
    if (prefs && !prefs.remote_only) {
      const localTarget = prefs.target_city_state || (prefs.target_zip ? `${prefs.target_zip}` : "Detroit, MI");
      if (!defaultLocations.includes(localTarget)) defaultLocations.push(localTarget);
    } else if (!prefs) {
      defaultLocations = ["Remote", "Detroit, MI"];
    }
    const locations = options.locations || defaultLocations;
    const maxJobs = options.maxJobs || 15;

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

    const profileLabel = activeUser ? ` (Profile: ${activeUser.profile_key})` : "";
    this.log(`🧹 Terminal logs cleared for fresh sprint run.`);
    this.log(`🚀 Starting JobSearch Sprint for candidate: ${profile.candidate.name}${profileLabel}`);
    this.log(`⏱️ Timeframe Filter: Past ${timeframeDays} Days (${timeframeDays === 7 ? "Default" : timeframeDays === 30 ? "Expanded / New Candidates" : "Extended"})`);
    if (activeUser) {
      this.log(`📎 Resume: ${activeUser.resume_path} (${activeUser.resume_exists ? "Verified on disk" : "Pending upload"})`);
      const prefSummary = prefs?.remote_only
        ? "100% Remote Only"
        : `Remote + Hybrid (ZIP ${prefs?.target_zip || "48307"} / ${prefs?.target_city_state || "Detroit, MI"} within ${prefs?.location_radius_miles || 30} mi)`;
      this.log(`⚙️ Search Preferences: ${prefSummary}`);
    }
    this.log(`🎯 Active Search Tags: ${keywords.join(" | ")}`);
    this.log(`📍 Target Search Locations: ${locations.join(" | ")}`);

    // Run asynchronously
    this.runSprintLoop(keywords, locations, maxJobs, timeframeDays, profile, activeUser).catch((err) => {
      this.log(`❌ Sprint encountered error: ${err.message}`);
      if (this.activeSprint) {
        this.activeSprint.status = "error";
        this.activeSprint.error = err.message;
        this.activeSprint.completed_at = new Date().toISOString();
      }
    });

    return this.activeSprint;
  }

  public stopSprint(): void {
    this.isStopRequested = true;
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
    locations: string[],
    maxJobs: number,
    timeframeDays: number,
    profile: ReturnType<typeof getCandidateProfile>,
    activeUser?: ActiveUserProfile | null
  ) {
    const prefs = activeUser?.preferences;
    let totalProcessed = 0;
    let totalSuitable = 0;
    let totalFiltered = 0;
    const sprintEvaluatedJobs: TrackedJob[] = [];

    for (const kw of keywords) {
      if (this.isStopped()) break;
      if (totalProcessed >= maxJobs) break;

      this.activeSprint!.current_keyword = kw;
      this.log(`🔍 Searching LinkedIn for "${kw}" (past ${timeframeDays} days)...`);

      for (const loc of locations) {
        if (this.isStopped()) break;
        if (totalProcessed >= maxJobs) break;

        try {
          const rawResults = await this.linkedin.searchJobs(kw, loc, timeframeDays);
          this.log(`📋 Found ${rawResults.length} postings for "${kw}" in "${loc}" (window: ${timeframeDays}d)`);

          for (const item of rawResults) {
            if (this.isStopped()) break;
            if (totalProcessed >= maxJobs) break;

            const jobId = String(item.job_id || item.id || item.urn || "");
            if (!jobId) continue;

            // Check if already tracked
            const existing = this.tracker.getJob(jobId);
            if (existing && existing.evaluation) {
              this.log(`⏭️ Job ${jobId} already evaluated (${existing.title} at ${existing.company}) - skipping`);
              continue;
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
                title: item.title || "Unknown",
                company: item.company || "Unknown",
                location: item.location || loc,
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
                title: item.title || "Unknown",
                company: companyName,
                location: item.location || loc,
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
                location: item.location || loc,
                workplace_type: item.workplace_type || "Remote",
                description: item.description || item.snippet || "No description provided.",
                apply_url: `https://www.linkedin.com/jobs/view/${jobId}`,
                easy_apply: Boolean(item.easy_apply),
              };
            }

            if (this.isStopped()) break;

            // Strict Location Constraint Check: Must be 100% Remote OR in Michigan
            const locCheck = isLocationCompliant(details);
            if (!locCheck.compliant) {
              this.log(`🚫 Filtering out non-Michigan / non-Remote job: "${details.title}" at "${details.company}" (${details.location}, ${details.workplace_type || "Hybrid/On-site"})`);
              const filteredJob: TrackedJob = {
                job_id: jobId,
                title: details.title,
                company: details.company,
                location: details.location,
                workplace_type: details.workplace_type || "Unspecified",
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
                  cons: [locCheck.reason || "Geographic constraint mismatch: outside Michigan and not remote"],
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
            const evaluation = await this.aiService.evaluateJob(details, profile);
            totalProcessed++;
            this.activeSprint!.processed_count = totalProcessed;

            if (this.isStopped()) break;

            // FR-TH-01: Match Score Gate: Threshold > 7.0 AND Location Compliant
            const score = evaluation.score;
            const isMatch = evaluation.matches_constraints && score > 7.0 && locCheck.compliant;

            let tailored = undefined;
            let tailoredResumePath: string | undefined = undefined;

            if (isMatch) {
              totalSuitable++;
              this.activeSprint!.suitable_count = totalSuitable;
              this.log(`🌟 MATCH FOUND! Score: ${score}/10 > 7.0 threshold (${details.title} at ${details.company})`);
              this.log(`   Fit: ${evaluation.fit_summary}`);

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
              if (this.activeSprint) this.activeSprint.filtered_count = totalFiltered;
              const reason = !evaluation.matches_constraints
                ? `Location/constraint mismatch (${evaluation.cons.join(", ")})`
                : `Score ${score}/10 <= 7.0 threshold`;
              this.log(`🚫 [FR-TH-01] Filtered Out (${reason}): "${details.title}" at "${details.company}". Skipping application.`);
            }

            const trackedJob: TrackedJob = {
              job_id: jobId,
              title: details.title,
              company: details.company,
              location: details.location,
              workplace_type: details.workplace_type || "Unspecified",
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

            // Polite delay between requests to avoid rate limits (interruptible)
            await this.interruptibleSleep(2000);
          }
        } catch (err: any) {
          if (!this.isStopped()) {
            this.log(`⚠️ Search error on "${kw}" in "${loc}": ${err.message}`);
          }
        }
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
        this.log(`⏹️ Sprint halted by user. Processed ${totalProcessed} jobs (${totalSuitable} matches, ${totalFiltered} filtered out).`);
      } else {
        this.log(`🏁 Sprint complete! Processed ${totalProcessed} jobs, found ${totalSuitable} high-confidence matches (> 7.0), ${totalFiltered} filtered out.`);
      }

      if (analytics.top_missing_tags.length > 0) {
        this.log(`📊 [FR-TH-03] Post-Sprint Missing Tag Analytics:`);
        this.log(`   ${analytics.summary}`);
      }
    }
  }
}

