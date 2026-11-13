import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SprintExecutionLog } from "../types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "../../");
const HISTORY_FILE = path.resolve(ROOT_DIR, "data/sprint_history.json");

export class SprintHistoryService {
  private history: SprintExecutionLog[] = [];
  private filePath: string;

  constructor(filePath: string = HISTORY_FILE) {
    this.filePath = filePath;
    this.loadHistory();
  }

  private loadHistory(): void {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, "utf8");
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.history = parsed;
          return;
        }
      }
    } catch (err: any) {
      console.warn(`[SprintHistoryService] Could not read ${this.filePath}:`, err.message);
    }
    this.history = [];
  }

  private saveHistory(): void {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.filePath, JSON.stringify(this.history, null, 2), "utf8");
    } catch (err: any) {
      console.error(`[SprintHistoryService] Failed to save history to ${this.filePath}:`, err.message);
    }
  }

  public startRun(params: {
    id?: string;
    profile_key: string;
    user_name: string;
    source: "cron" | "manual";
    target_locations: string[];
    target_keywords: string[];
    timeframe_days: number;
  }): SprintExecutionLog {
    const id = params.id || `sprint_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const started_at = new Date().toISOString();

    const entry: SprintExecutionLog = {
      id,
      profile_key: params.profile_key,
      user_name: params.user_name || "Primary Candidate",
      source: params.source || "manual",
      started_at,
      status: "RUNNING",
      evaluated_count: 0,
      suitable_count: 0,
      filtered_count: 0,
      target_locations: params.target_locations || [],
      target_keywords: params.target_keywords || [],
      timeframe_days: params.timeframe_days || 7,
      logs_snippet: [`[${new Date(started_at).toLocaleTimeString()}] Sprint launched by ${params.user_name} (${params.source})`],
      full_logs: [],
    };

    // Prepend to maintain newest first
    this.history.unshift(entry);

    // Limit persistent history to latest 100 runs
    if (this.history.length > 100) {
      this.history = this.history.slice(0, 100);
    }

    this.saveHistory();
    return entry;
  }

  public updateProgress(id: string, progress: { evaluated_count?: number; suitable_count?: number; filtered_count?: number }): void {
    const entry = this.history.find((h) => h.id === id);
    if (!entry) return;

    if (typeof progress.evaluated_count === "number") entry.evaluated_count = progress.evaluated_count;
    if (typeof progress.suitable_count === "number") entry.suitable_count = progress.suitable_count;
    if (typeof progress.filtered_count === "number") entry.filtered_count = progress.filtered_count;
    this.saveHistory();
  }

  public finishRun(
    id: string,
    outcome: {
      status: "COMPLETED" | "FAILED" | "STOPPED";
      error_message?: string;
      failure_reason?: string;
      failure_details?: string;
      logs: string[];
      evaluated_count?: number;
      suitable_count?: number;
      filtered_count?: number;
    }
  ): SprintExecutionLog | undefined {
    const entry = this.history.find((h) => h.id === id);
    if (!entry) return undefined;

    const ended_at = new Date().toISOString();
    entry.ended_at = ended_at;
    entry.status = outcome.status;

    const startMs = new Date(entry.started_at).getTime();
    const endMs = new Date(ended_at).getTime();
    entry.duration_seconds = Math.max(0, Math.round((endMs - startMs) / 1000));

    if (typeof outcome.evaluated_count === "number") entry.evaluated_count = outcome.evaluated_count;
    if (typeof outcome.suitable_count === "number") entry.suitable_count = outcome.suitable_count;
    if (typeof outcome.filtered_count === "number") entry.filtered_count = outcome.filtered_count;

    if (outcome.error_message) entry.error_message = outcome.error_message;
    if (outcome.failure_reason) {
      entry.failure_reason = outcome.failure_reason;
    } else if (outcome.status === "FAILED") {
      entry.failure_reason = this.categorizeFailure(outcome.error_message || "");
    } else if (outcome.status === "STOPPED") {
      entry.failure_reason = "Manually halted by user";
    }

    if (outcome.failure_details) entry.failure_details = outcome.failure_details;

    entry.full_logs = outcome.logs || [];
    // Keep last 25 lines as quick snippet
    entry.logs_snippet = entry.full_logs.slice(-25);

    this.saveHistory();
    return entry;
  }

  private categorizeFailure(errorMsg: string): string {
    const lower = errorMsg.toLowerCase();
    if (lower.includes("429") || lower.includes("rate limit") || lower.includes("too many requests")) {
      return "LinkedIn Rate Limit / Throttled";
    }
    if (lower.includes("econnrefused") || lower.includes("fetch failed") || lower.includes("ai server") || lower.includes("unreachable")) {
      return "AI Server (Fedora Qwen 3.5) Connection Failure";
    }
    if (lower.includes("mcp") || lower.includes("linkedin mcp") || lower.includes("session")) {
      return "LinkedIn MCP Session / Auth Error";
    }
    if (lower.includes("timeout") || lower.includes("timed out")) {
      return "Network / Gateway Timeout";
    }
    if (lower.includes("sponsorship") || lower.includes("visa")) {
      return "Visa Sponsorship Constraint Abort";
    }
    return "Runtime Execution Error: " + (errorMsg.slice(0, 60) || "Unknown error");
  }

  public getHistory(limit: number = 50): SprintExecutionLog[] {
    // Return list with logs_snippet (exclude huge full_logs in list for performance)
    return this.history.slice(0, limit).map((run) => {
      const { full_logs, ...rest } = run;
      return rest as SprintExecutionLog;
    });
  }

  public getRun(id: string): SprintExecutionLog | undefined {
    return this.history.find((h) => h.id === id);
  }

  public clearHistory(): { removed_count: number } {
    const count = this.history.length;
    this.history = [];
    this.saveHistory();
    return { removed_count: count };
  }
}

export const sprintHistoryService = new SprintHistoryService();

