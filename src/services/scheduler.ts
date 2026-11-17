import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SprintOrchestrator } from "../agent/orchestrator.js";
import { loadMultiUserConfig } from "../configLoader.js";
import { SchedulerConfig, SchedulerState } from "../types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "../../");
const SCHEDULER_FILE = path.resolve(ROOT_DIR, "data/scheduler.json");

export class SchedulerService {
  private orchestrator: SprintOrchestrator;
  private state: SchedulerState;
  private timer: NodeJS.Timeout | null = null;
  private isProcessingTick: boolean = false;

  constructor(orchestrator: SprintOrchestrator) {
    this.orchestrator = orchestrator;
    this.state = this.loadState();
    this.initTimer();
  }

  private loadState(): SchedulerState {
    const defaultState: SchedulerState = {
      enabled: true,
      interval_hours: 8,
      last_run: null,
      next_run: new Date(Date.now() + 8 * 3600 * 1000).toISOString(),
      last_status: "idle",
      last_message: "Scheduler initialized (8-hour cadence)",
      run_count: 0,
    };

    try {
      const dir = path.dirname(SCHEDULER_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      if (fs.existsSync(SCHEDULER_FILE)) {
        const raw = fs.readFileSync(SCHEDULER_FILE, "utf8");
        const parsed = JSON.parse(raw);
        return {
          ...defaultState,
          ...parsed,
          // Ensure interval is at least 1 hour and defaults to 8
          interval_hours: parsed.interval_hours && parsed.interval_hours > 0 ? parsed.interval_hours : 8,
        };
      }
    } catch (err: any) {
      console.warn(`[SchedulerService] Could not load state from ${SCHEDULER_FILE}:`, err.message);
    }

    this.saveState(defaultState);
    return defaultState;
  }

  private saveState(state: SchedulerState = this.state): void {
    try {
      const dir = path.dirname(SCHEDULER_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(SCHEDULER_FILE, JSON.stringify(state, null, 2), "utf8");
    } catch (err: any) {
      console.error(`[SchedulerService] Failed to persist state to ${SCHEDULER_FILE}:`, err.message);
    }
  }

  private initTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }

    // Ensure valid next_run timestamp
    if (!this.state.next_run || isNaN(new Date(this.state.next_run).getTime())) {
      this.state.next_run = new Date(Date.now() + this.state.interval_hours * 3600 * 1000).toISOString();
      this.saveState();
    }

    // Check if a scheduled run was missed during offline/restart
    if (this.state.enabled && new Date(this.state.next_run).getTime() <= Date.now()) {
      console.log(`[SchedulerService] Missed scheduled run detected (scheduled for ${this.state.next_run}). Gracefully triggering in 15s...`);
      setTimeout(() => {
        if (this.state.enabled) {
          this.triggerScheduledSprint().catch(console.error);
        }
      }, 15000);
    }

    // Heartbeat check every 30 seconds
    this.timer = setInterval(() => {
      this.tick();
    }, 30000);

    const nextDate = new Date(this.state.next_run).toLocaleString();
    console.log(`[SchedulerService] Active: Every ${this.state.interval_hours}h | Next scheduled sprint: ${nextDate} | Enabled: ${this.state.enabled}`);
  }

  private async tick(): Promise<void> {
    if (!this.state.enabled || this.isProcessingTick) return;

    const now = Date.now();
    const nextRunTime = new Date(this.state.next_run || 0).getTime();

    if (now >= nextRunTime) {
      this.isProcessingTick = true;
      try {
        await this.triggerScheduledSprint();
      } catch (err: any) {
        console.error("[SchedulerService] Error during scheduled sprint trigger:", err.message);
      } finally {
        this.isProcessingTick = false;
      }
    }
  }

  public async triggerScheduledSprint(): Promise<{ started: boolean; queued: boolean; message: string }> {
    const now = new Date();
    this.state.last_run = now.toISOString();
    this.state.next_run = new Date(now.getTime() + this.state.interval_hours * 3600 * 1000).toISOString();
    this.state.run_count = (this.state.run_count || 0) + 1;

    // Dynamically query current active candidate profile from database
    const activeProfileKey = loadMultiUserConfig().active_profile || "primary_user";

    let started = false;
    let queued = false;
    let message = "";

    const isRunning = this.orchestrator.isSprintRunning();
    if (isRunning) {
      // Sprint is already running: enqueue the cron sprint!
      const queueResult = this.orchestrator.enqueueSprint({
        profileKey: activeProfileKey,
        clearLogs: false,
      }, "cron");

      queued = true;
      this.state.last_status = "queued";
      message = `Active sprint in progress. 8-hour cron sprint added to queue for profile "${activeProfileKey}" at position #${queueResult.queuePosition}.`;
      this.state.last_message = message;
      console.log(`[SchedulerService] ⏰ ${message}`);
    } else {
      // Start sprint immediately
      try {
        await this.orchestrator.startSprint({
          profileKey: activeProfileKey,
          clearLogs: false,
          source: "cron",
        });
        started = true;
        this.state.last_status = "running";
        message = `Automated ${this.state.interval_hours}-hour opportunity sprint started for profile "${activeProfileKey}".`;
        this.state.last_message = message;
        console.log(`[SchedulerService] 🚀 ${message}`);
      } catch (err: any) {
        this.state.last_status = "error";
        message = `Failed to start scheduled sprint: ${err.message}`;
        this.state.last_message = message;
        console.error(`[SchedulerService] ❌ ${message}`);
      }
    }

    this.saveState();
    return { started, queued, message };
  }

  public getState(): SchedulerState {
    return { ...this.state };
  }

  public updateConfig(config: Partial<SchedulerConfig>): SchedulerState {
    if (typeof config.enabled === "boolean") {
      this.state.enabled = config.enabled;
    }
    if (typeof config.interval_hours === "number" && config.interval_hours > 0) {
      const oldInterval = this.state.interval_hours;
      this.state.interval_hours = config.interval_hours;

      // If interval changed, recompute next_run relative to last_run or now
      if (oldInterval !== config.interval_hours) {
        const base = this.state.last_run ? new Date(this.state.last_run).getTime() : Date.now();
        this.state.next_run = new Date(base + this.state.interval_hours * 3600 * 1000).toISOString();
      }
    }

    this.state.last_message = `Configuration updated: Every ${this.state.interval_hours}h (Enabled: ${this.state.enabled})`;
    this.saveState();
    console.log(`[SchedulerService] Config updated: ${this.state.last_message}`);
    return this.getState();
  }

  public async triggerNow(): Promise<{ started: boolean; queued: boolean; message: string }> {
    return this.triggerScheduledSprint();
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

