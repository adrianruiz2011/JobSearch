import { AIService } from "../services/ai.js";
import { LinkedInMcpClient } from "../services/linkedin.js";
import { TrackerService } from "../services/tracker.js";
import { getCandidateProfile } from "../services/profile.js";
import { getActiveUserProfile } from "../configLoader.js";
import { SprintProgress, TrackedJob, JobDetails, ActiveUserProfile } from "../types.js";
import { CONFIG } from "../config.js";

export class SprintOrchestrator {
  private aiService: AIService;
  private linkedin: LinkedInMcpClient;
  private tracker: TrackerService;
  private activeSprint: SprintProgress | null = null;
  private abortController: AbortController | null = null;

  constructor(
    aiService = new AIService(),
    linkedin = new LinkedInMcpClient(),
    tracker = new TrackerService()
  ) {
    this.aiService = aiService;
    this.linkedin = linkedin;
    this.tracker = tracker;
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

  public async startSprint(options: { keywords?: string[]; locations?: string[]; maxJobs?: number } = {}): Promise<SprintProgress> {
    if (this.activeSprint && this.activeSprint.status === "running") {
      throw new Error("A sprint is already currently running.");
    }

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

    const keywords = options.keywords || loadedSearchTags.slice(0, 4);
    
    // Bind locations based on user preferences (e.g. Remote, Hybrid within target_zip)
    const prefs = activeUser?.preferences;
    let defaultLocations = ["Remote"];
    if (prefs && !prefs.remote_only) {
      const localTarget = prefs.target_city_state || (prefs.target_zip ? `${prefs.target_zip}` : "Detroit, MI");
      defaultLocations = ["Remote", localTarget];
    } else if (!prefs) {
      defaultLocations = ["Remote", "Detroit, MI"];
    }
    const locations = options.locations || defaultLocations;
    const maxJobs = options.maxJobs || 15;

    this.abortController = new AbortController();
    this.activeSprint = {
      status: "running",
      processed_count: 0,
      suitable_count: 0,
      logs: [],
      started_at: new Date().toISOString(),
    };

    const profileLabel = activeUser ? ` (Profile: ${activeUser.profile_key})` : "";
    this.log(`🚀 Starting JobSearch Sprint for candidate: ${profile.candidate.name}${profileLabel}`);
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
    this.runSprintLoop(keywords, locations, maxJobs, profile).catch((err) => {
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
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.activeSprint) {
      this.activeSprint.status = "completed";
      this.activeSprint.completed_at = new Date().toISOString();
      this.log("⏹️ Sprint stopped by user.");
    }
  }

  private async runSprintLoop(
    keywords: string[],
    locations: string[],
    maxJobs: number,
    profile: ReturnType<typeof getCandidateProfile>
  ) {
    let totalProcessed = 0;
    let totalSuitable = 0;

    for (const kw of keywords) {
      if (this.abortController?.signal.aborted) break;
      if (totalProcessed >= maxJobs) break;

      this.activeSprint!.current_keyword = kw;
      this.log(`🔍 Searching LinkedIn for "${kw}"...`);

      for (const loc of locations) {
        if (this.abortController?.signal.aborted) break;
        if (totalProcessed >= maxJobs) break;

        try {
          const rawResults = await this.linkedin.searchJobs(kw, loc);
          this.log(`📋 Found ${rawResults.length} postings for "${kw}" in "${loc}"`);

          for (const item of rawResults) {
            if (this.abortController?.signal.aborted) break;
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
              this.tracker.upsertJob({
                job_id: jobId,
                title: item.title || "Unknown",
                company: item.company || "Unknown",
                location: item.location || loc,
                workplace_type: item.workplace_type || "Unspecified",
                easy_apply: Boolean(item.easy_apply),
                discovered_at: new Date().toISOString(),
                status: "REJECTED",
                notes: `Title blacklisted: ${blacklistedTerm}`,
              });
              continue;
            }

            // Fetch full details
            this.log(`📄 Fetching full details for job ${jobId}...`);
            let details: JobDetails;
            try {
              details = await this.linkedin.getJobDetails(jobId);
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

            // Score with AI Server (Fedora Qwen 3.5 Vulkan)
            this.log(`🧠 Scoring with Qwen 3.5 GPU AI: "${details.title}" at "${details.company}"...`);
            const evaluation = await this.aiService.evaluateJob(details, profile);
            totalProcessed++;
            this.activeSprint!.processed_count = totalProcessed;

            const isSuitable = evaluation.status === "SUITABLE" && evaluation.score >= CONFIG.MIN_SCORE_THRESHOLD;

            let tailored = undefined;
            if (isSuitable) {
              totalSuitable++;
              this.activeSprint!.suitable_count = totalSuitable;
              this.log(`🌟 MATCH FOUND! Score: ${evaluation.score}/10 (${details.title} at ${details.company})`);
              this.log(`   Fit: ${evaluation.fit_summary}`);
              this.log(`✍️ Pre-generating tailored cover letter & recruiter message...`);
              tailored = await this.aiService.tailorApplication(details, profile, evaluation);
            } else {
              this.log(`➖ Rejected (Score: ${evaluation.score}/10). Reason: ${evaluation.cons.join(", ") || evaluation.fit_summary}`);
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
              status: isSuitable ? "SUITABLE" : "REJECTED",
              evaluation,
              tailored,
            };

            this.tracker.upsertJob(trackedJob);

            // Polite delay between requests to avoid rate limits
            await new Promise((r) => setTimeout(r, 2000));
          }
        } catch (err: any) {
          this.log(`⚠️ Search error on "${kw}" in "${loc}": ${err.message}`);
        }
      }
    }

    if (this.activeSprint) {
      this.activeSprint.status = "completed";
      this.activeSprint.completed_at = new Date().toISOString();
      this.log(`🏁 Sprint complete! Processed ${totalProcessed} jobs, found ${totalSuitable} high-confidence matches.`);
    }
  }
}

