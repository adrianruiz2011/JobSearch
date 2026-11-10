import fs from "node:fs";
import path from "node:path";
import { CONFIG } from "../config.js";
import { TrackerData, TrackedJob, TrackerStats } from "../types.js";

export class TrackerService {
  private filePath: string;

  constructor(filePath: string = CONFIG.TRACKER_PATH) {
    this.filePath = filePath;
    this.ensureInitialized();
  }

  private ensureInitialized() {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (!fs.existsSync(this.filePath)) {
      const initial: TrackerData = {
        version: "1.0",
        last_updated: new Date().toISOString(),
        stats: {
          total_discovered: 0,
          evaluated: 0,
          suitable: 0,
          applied: 0,
          rejected: 0,
          skipped: 0,
          today_applied_count: 0,
          today_date: new Date().toISOString().slice(0, 10),
        },
        jobs: [],
      };
      fs.writeFileSync(this.filePath, JSON.stringify(initial, null, 2), "utf8");
    }
  }

  public getData(): TrackerData {
    try {
      const raw = fs.readFileSync(this.filePath, "utf8");
      const data = JSON.parse(raw) as TrackerData;
      this.refreshDailyStats(data);
      return data;
    } catch {
      this.ensureInitialized();
      return JSON.parse(fs.readFileSync(this.filePath, "utf8"));
    }
  }

  public saveData(data: TrackerData): void {
    data.last_updated = new Date().toISOString();
    this.recalculateStats(data);
    fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), "utf8");
  }

  public getJob(jobId: string): TrackedJob | undefined {
    const data = this.getData();
    return data.jobs.find((j) => j.job_id === jobId);
  }

  public upsertJob(job: TrackedJob): void {
    const data = this.getData();
    const idx = data.jobs.findIndex((j) => j.job_id === job.job_id);
    if (idx >= 0) {
      data.jobs[idx] = { ...data.jobs[idx], ...job };
    } else {
      data.jobs.unshift(job);
    }
    this.saveData(data);
  }

  public markApplied(
    jobId: string,
    notes?: string,
    stage?: "APPLIED" | "SCREENING" | "INTERVIEW" | "OFFER" | "REJECTED"
  ): boolean {
    const data = this.getData();
    const job = data.jobs.find((j) => j.job_id === jobId);
    if (!job) return false;

    job.status = "APPLIED";
    job.applied_at = new Date().toISOString();
    job.application_stage = stage || job.application_stage || "APPLIED";
    if (notes) job.notes = notes;
    this.saveData(data);
    return true;
  }

  public markSkipped(jobId: string, reason?: string): boolean {
    const data = this.getData();
    const job = data.jobs.find((j) => j.job_id === jobId);
    if (!job) return false;

    job.status = "SKIPPED";
    if (reason) job.notes = reason;
    this.saveData(data);
    return true;
  }

  private refreshDailyStats(data: TrackerData) {
    const today = new Date().toISOString().slice(0, 10);
    if (data.stats.today_date !== today) {
      data.stats.today_date = today;
      data.stats.today_applied_count = data.jobs.filter(
        (j) => j.status === "APPLIED" && j.applied_at?.startsWith(today)
      ).length;
    }
  }

  private recalculateStats(data: TrackerData) {
    const today = new Date().toISOString().slice(0, 10);
    const stats: TrackerStats = {
      total_discovered: data.jobs.length,
      evaluated: data.jobs.filter((j) => j.evaluation !== undefined).length,
      suitable: data.jobs.filter((j) => j.status === "SUITABLE").length,
      applied: data.jobs.filter((j) => j.status === "APPLIED").length,
      rejected: data.jobs.filter((j) => j.status === "REJECTED").length,
      filtered_out: data.jobs.filter((j) => j.status === "FILTERED_OUT").length,
      skipped: data.jobs.filter((j) => j.status === "SKIPPED").length,
      favorites: data.jobs.filter((j) => Boolean(j.is_favorite)).length,
      today_applied_count: data.jobs.filter(
        (j) => j.status === "APPLIED" && j.applied_at?.startsWith(today)
      ).length,
      today_date: today,
    };
    data.stats = stats;
  }

  public getFilteredJobs(): TrackedJob[] {
    const data = this.getData();
    return data.jobs.filter(
      (j) => j.status === "FILTERED_OUT" || j.status === "REJECTED" || (j.evaluation && j.evaluation.score <= 7.0)
    );
  }

  public toggleFavorite(jobId: string): { success: boolean; is_favorite: boolean; job?: TrackedJob } {
    const data = this.getData();
    const job = data.jobs.find((j) => j.job_id === jobId);
    if (!job) {
      return { success: false, is_favorite: false };
    }
    job.is_favorite = !job.is_favorite;
    this.saveData(data);
    return { success: true, is_favorite: job.is_favorite, job };
  }

  public clearMatchedJobs(preserveFavorites: boolean = true): { removed_count: number; remaining_count: number } {
    const data = this.getData();
    const beforeCount = data.jobs.length;
    data.jobs = data.jobs.filter((j) => {
      // 1. Starred favorites are ALWAYS protected from deletion
      if (preserveFavorites && j.is_favorite) {
        return true;
      }
      // 2. Applied jobs are kept in tracking history
      if (j.status === "APPLIED") {
        return true;
      }
      // 3. Clear both matched results (>7) and all filtered out / rejected unstarred results
      return false;
    });
    const removed_count = beforeCount - data.jobs.length;
    this.saveData(data);
    return { removed_count, remaining_count: data.jobs.length };
  }

  public cleanCompanies(protectedCompanies: string[], preserveFavorites: boolean = true): { removed_jobs: number; removed_companies: number; remaining_jobs: number } {
    const data = this.getData();
    const protectedSet = new Set(protectedCompanies.map((c) => c.toLowerCase().trim()));
    const beforeJobsCount = data.jobs.length;
    const initialCompanies = new Set(data.jobs.map((j) => (j.company || "").toLowerCase().trim()).filter(Boolean));

    data.jobs = data.jobs.filter((j) => {
      const companyName = (j.company || "").toLowerCase().trim();
      const isCompanyProtected = protectedSet.has(companyName) || Array.from(protectedSet).some((p) => (p && (companyName.includes(p) || p.includes(companyName))));

      // 1. If company is in protected list (favorited), keep its jobs!
      if (isCompanyProtected) return true;

      // 2. If job itself is favorited, protect it
      if (preserveFavorites && j.is_favorite) return true;

      // 3. Keep applied jobs
      if (j.status === "APPLIED") return true;

      return false;
    });

    const remainingCompanies = new Set(data.jobs.map((j) => (j.company || "").toLowerCase().trim()).filter(Boolean));
    const removed_jobs = beforeJobsCount - data.jobs.length;
    const removed_companies = Math.max(0, initialCompanies.size - remainingCompanies.size);
    this.saveData(data);
    return { removed_jobs, removed_companies, remaining_jobs: data.jobs.length };
  }

  public clearAllJobs(): { removed_count: number; remaining_count: number } {
    const data = this.getData();
    const removed_count = data.jobs.length;
    data.jobs = [];
    this.saveData(data);
    return { removed_count, remaining_count: 0 };
  }
}

const trackerInstances = new Map<string, TrackerService>();

export function getTrackerPathForProfile(profileKey: string = "primary_user"): string {
  const baseDir = path.dirname(CONFIG.TRACKER_PATH);
  const dir = path.resolve(baseDir, "trackers");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const profileTrackerPath = path.join(dir, `${profileKey}.json`);

  // Migration & Sync: If primary_user tracker exists or legacy tracker.json exists, ensure all jobs are synced
  if (profileKey === "primary_user" && fs.existsSync(CONFIG.TRACKER_PATH)) {
    if (!fs.existsSync(profileTrackerPath)) {
      try {
        fs.copyFileSync(CONFIG.TRACKER_PATH, profileTrackerPath);
      } catch (err: any) {
        console.warn(`[TrackerService] Failed to copy master tracker to ${profileTrackerPath}:`, err.message);
      }
    } else {
      try {
        const masterRaw = fs.readFileSync(CONFIG.TRACKER_PATH, "utf8");
        const userRaw = fs.readFileSync(profileTrackerPath, "utf8");
        const masterData = JSON.parse(masterRaw) as TrackerData;
        const userData = JSON.parse(userRaw) as TrackerData;
        let modified = false;
        for (const job of masterData.jobs || []) {
          const idx = userData.jobs.findIndex((j) => j.job_id === job.job_id);
          if (idx < 0) {
            userData.jobs.unshift(job);
            modified = true;
          } else {
            // If user copy is missing evaluation or status was not suitable, update from master
            if (job.status === "SUITABLE" && userData.jobs[idx].status !== "SUITABLE" && userData.jobs[idx].status !== "APPLIED") {
              userData.jobs[idx] = { ...userData.jobs[idx], ...job };
              modified = true;
            }
          }
        }
        if (modified) {
          const service = new TrackerService(profileTrackerPath);
          service.saveData(userData);
        }
      } catch (err: any) {
        console.warn(`[TrackerService] Failed to sync master tracker into ${profileTrackerPath}:`, err.message);
      }
    }
  }

  return profileTrackerPath;
}

export function getTrackerForProfile(profileKey: string = "primary_user"): TrackerService {
  const cleanKey = String(profileKey || "primary_user").trim();
  let instance = trackerInstances.get(cleanKey);
  if (!instance) {
    const filePath = getTrackerPathForProfile(cleanKey);
    instance = new TrackerService(filePath);
    trackerInstances.set(cleanKey, instance);
  }
  return instance;
}


