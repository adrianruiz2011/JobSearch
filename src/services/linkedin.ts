import { spawn, ChildProcess } from "node:child_process";
import readline from "node:readline";
import fs from "node:fs";
import { CONFIG } from "../config.js";
import { JobDetails } from "../types.js";

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: number;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number;
  result?: {
    content?: Array<{ type: string; text: string }>;
    isError?: boolean;
    [key: string]: unknown;
  };
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export class LinkedInMcpClient {
  private proc: ChildProcess | null = null;
  private reqId: number = 0;
  private pendingRequests: Map<number, { resolve: (val: any) => void; reject: (err: any) => void }> = new Map();
  private initialized: boolean = false;
  private rl: readline.Interface | null = null;
  private mcpCooldownUntil: number = 0;

  constructor() {}

  private resolveBinary(): string {
    // Check known paths for uvx
    const candidatePaths = [
      process.env.LINKEDIN_MCP_BIN,
      "/root/.local/bin/uvx",
      `${process.env.HOME}/.local/bin/uvx`,
      "/usr/local/bin/uvx",
      "/opt/homebrew/bin/uvx",
      "uvx",
    ].filter(Boolean) as string[];

    for (const p of candidatePaths) {
      if (p === "uvx" || fs.existsSync(p)) {
        return p;
      }
    }
    return "uvx";
  }

  public async start(): Promise<void> {
    if (this.proc && !this.proc.killed && this.initialized) {
      return;
    }

    const bin = this.resolveBinary();
    const args = ["--from", CONFIG.LINKEDIN_MCP_PACKAGE, "mcp-server-linkedin"];

    return new Promise((resolve, reject) => {
      try {
        this.proc = spawn(bin, args, {
          env: {
            ...process.env,
            DISPLAY: process.env.DISPLAY || ":99",
            PATH: `/root/.local/bin:${process.env.PATH || ""}`,
          },
          stdio: ["pipe", "pipe", "pipe"],
        });

        this.rl = readline.createInterface({
          input: this.proc.stdout!,
          terminal: false,
        });

        this.rl.on("line", (line) => {
          if (!line.trim()) return;
          try {
            const parsed = JSON.parse(line) as JsonRpcResponse;
            if (parsed.id && this.pendingRequests.has(parsed.id)) {
              const { resolve, reject } = this.pendingRequests.get(parsed.id)!;
              this.pendingRequests.delete(parsed.id);
              if (parsed.error) {
                reject(new Error(parsed.error.message));
              } else {
                resolve(parsed.result);
              }
            }
          } catch {
            // Ignore non-json log lines from subprocess
          }
        });

        this.proc.stderr?.on("data", (chunk) => {
          const msg = chunk.toString().trim();
          if (msg) console.error(`[LinkedIn MCP STDERR] ${msg}`);
        });

        this.proc.on("error", (err) => {
          this.initialized = false;
          reject(err);
        });

        this.proc.on("exit", (code) => {
          this.initialized = false;
          this.proc = null;
        });

        // Initialize MCP protocol
        this.sendRequest("initialize", {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "jobsearch-agent", version: "1.0.0" },
        })
          .then(() => {
            // Send notifications/initialized
            this.sendNotification("notifications/initialized", {});
            this.initialized = true;
            resolve();
          })
          .catch((err) => {
            this.stop();
            reject(err);
          });
      } catch (err) {
        reject(err);
      }
    });
  }

  public abortPendingRequests(reason: string = "Sprint stopped by user"): void {
    for (const [, req] of this.pendingRequests.entries()) {
      try {
        req.reject(new Error(reason));
      } catch {}
    }
    this.pendingRequests.clear();
  }

  public stop(): void {
    this.abortPendingRequests("LinkedIn MCP client stopped");
    if (this.proc) {
      try {
        this.proc.kill("SIGTERM");
      } catch {}
      this.proc = null;
    }
    this.initialized = false;
  }

  private async sendRequest(method: string, params: Record<string, unknown>): Promise<any> {
    const id = ++this.reqId;
    const req: JsonRpcRequest = {
      jsonrpc: "2.0",
      id,
      method,
      params,
    };

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(id);
        reject(new Error(`MCP Request timed out after 45000ms: ${method}`));
      }, 45000);

      this.pendingRequests.set(id, {
        resolve: (val) => {
          clearTimeout(timeout);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timeout);
          reject(err);
        },
      });

      if (!this.proc || !this.proc.stdin || this.proc.killed) {
        clearTimeout(timeout);
        this.pendingRequests.delete(id);
        reject(new Error("LinkedIn MCP process is not running"));
        return;
      }

      this.proc.stdin.write(JSON.stringify(req) + "\n");
    });
  }

  private sendNotification(method: string, params: Record<string, unknown>): void {
    if (!this.proc || !this.proc.stdin || this.proc.killed) return;
    const notif = {
      jsonrpc: "2.0",
      method,
      params,
    };
    this.proc.stdin.write(JSON.stringify(notif) + "\n");
  }

  public async callTool(toolName: string, args: Record<string, unknown> = {}): Promise<any> {
    await this.start();
    const res = await this.sendRequest("tools/call", {
      name: toolName,
      arguments: args,
    });

    if (res?.isError) {
      throw new Error(`Tool ${toolName} failed: ${JSON.stringify(res)}`);
    }

    const textContent = res?.content?.find((c: any) => c.type === "text")?.text;
    if (textContent) {
      try {
        return JSON.parse(textContent);
      } catch {
        return textContent;
      }
    }
    return res;
  }

  public async getSessionStatus(): Promise<any> {
    try {
      return await this.callTool("get_session_status", {});
    } catch (err: any) {
      return { status: "error", error: err.message };
    }
  }

  public async searchJobs(keywords: string, location?: string, timeframeDays: number = 7): Promise<any[]> {
    if (this.mcpCooldownUntil > Date.now()) {
      return await this.searchJobsFallback(keywords, location, timeframeDays);
    }

    const seconds = (timeframeDays || 7) * 86400;
    const isRemoteOnly = location?.toLowerCase() === "remote";
    const searchLoc = isRemoteOnly ? "United States" : (location || "United States");
    const isRemoteSearch = isRemoteOnly || searchLoc.toLowerCase().includes("remote") || searchLoc.toLowerCase() === "united states";
    const args: Record<string, unknown> = {
      keywords,
      timeframe: `${timeframeDays || 7}d`,
      f_TPR: `r${seconds}`,
      date_posted: (timeframeDays || 7) <= 1 ? "past-24h" : (timeframeDays || 7) <= 7 ? "past-week" : "past-month",
    };
    if (isRemoteOnly) {
      args.f_WT = "2";
    }
    args.location = searchLoc;

    try {
      const res = await this.callTool("search_jobs", args);
      if (Array.isArray(res)) return res;
      if (res && Array.isArray(res.jobs)) return res.jobs;
      if (typeof res === "string") {
        try {
          const parsed = JSON.parse(res);
          return Array.isArray(parsed) ? parsed : (parsed.jobs || []);
        } catch {
          return [];
        }
      }
      return [];
    } catch (err: any) {
      console.warn(`[LinkedIn MCP] Tool search_jobs error: ${err.message}. Engaging resilient search fallback...`);
      if (err.message?.includes("auth_required") || err.message?.includes("429")) {
        // Set a 10-minute cooldown before attempting MCP login again
        this.mcpCooldownUntil = Date.now() + 10 * 60 * 1000;
      }
      return await this.searchJobsFallback(keywords, location, timeframeDays);
    }
  }

  public async searchJobsFallback(keywords: string, location?: string, timeframeDays: number = 7): Promise<any[]> {
    try {
      const params = new URLSearchParams({ keywords });
      const isRemoteOnly = location?.toLowerCase() === "remote";
      const searchLoc = isRemoteOnly ? "United States" : (location || "United States");
      const isRemoteSearch = isRemoteOnly || searchLoc.toLowerCase().includes("remote");
      params.append("location", searchLoc);
      if (isRemoteOnly) {
        params.append("f_WT", "2");
      }
      if (timeframeDays) {
        params.append("f_TPR", `r${timeframeDays * 86400}`);
      }
      const url = `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?${params.toString()}`;

      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
      });

      if (!res.ok) {
        console.warn(`[LinkedIn Guest Search] HTTP ${res.status}`);
        return [];
      }

      const html = await res.text();
      const results: any[] = [];
      const cardRegex = /data-entity-urn="urn:li:jobPosting:(\d+)"[\s\S]*?<h3 class="base-search-card__title">([\s\S]*?)<\/h3>[\s\S]*?<h4 class="base-search-card__subtitle">([\s\S]*?)<\/h4>[\s\S]*?<span class="job-search-card__location">([\s\S]*?)<\/span>/g;

      let match;
      while ((match = cardRegex.exec(html)) !== null) {
        const jobId = match[1];
        const rawTitle = match[2].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim();
        const rawCompany = match[3].replace(/<[^>]+>/g, "").trim();
        const rawLocation = match[4].replace(/<[^>]+>/g, "").trim();

        const isRemoteRole = isRemoteSearch || rawLocation.toLowerCase().includes("remote") || rawTitle.toLowerCase().includes("remote");
        results.push({
          job_id: jobId,
          title: rawTitle,
          company: rawCompany,
          location: rawLocation,
          workplace_type: isRemoteRole ? "Remote" : "Hybrid",
          apply_url: `https://www.linkedin.com/jobs/view/${jobId}`,
          easy_apply: false,
        });
      }

      return results;
    } catch (err: any) {
      console.error(`[LinkedIn Guest Search Error] ${err.message}`);
      return [];
    }
  }

  public async getJobDetails(jobId: string, summary?: Partial<JobDetails>): Promise<JobDetails> {
    if (this.mcpCooldownUntil > Date.now()) {
      return await this.getJobDetailsFallback(jobId, summary);
    }

    try {
      const res = await this.callTool("get_job_details", { job_id: jobId });
      
      let rawObj: any = res;
      if (typeof res === "string") {
        try {
          rawObj = JSON.parse(res);
        } catch {
          rawObj = { description: res };
        }
      }

      return {
        job_id: jobId,
        title: rawObj.title || rawObj.job_title || summary?.title || "Unknown Title",
        company: rawObj.company || rawObj.company_name || summary?.company || "Unknown Company",
        location: rawObj.location || summary?.location || "Unspecified",
        workplace_type: rawObj.workplace_type || rawObj.work_type || summary?.workplace_type || "Remote",
        posted_time: rawObj.posted_time || rawObj.date_posted || "",
        description: rawObj.description || rawObj.job_description || JSON.stringify(rawObj),
        salary: rawObj.salary || rawObj.compensation || rawObj.pay_range || summary?.salary,
        apply_url: rawObj.apply_url || `https://www.linkedin.com/jobs/view/${jobId}`,
        easy_apply: Boolean(rawObj.easy_apply),
      };
    } catch (err: any) {
      console.warn(`[LinkedIn MCP] get_job_details for ${jobId} failed: ${err.message}. Using guest fallback...`);
      return await this.getJobDetailsFallback(jobId, summary);
    }
  }

  public async getJobDetailsFallback(jobId: string, summary?: Partial<JobDetails>): Promise<JobDetails> {
    try {
      const url = `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${jobId}`;
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        },
      });

      if (!res.ok) {
        throw new Error(`Guest job fetch HTTP ${res.status}`);
      }

      const html = await res.text();
      const titleMatch = html.match(/<h2 class="top-card-layout__title[^"]*">([\s\S]*?)<\/h2>/);
      const compMatch = html.match(/<a class="topcard__org-name-link[^"]*">([\s\S]*?)<\/a>/) ||
                        html.match(/<span class="topcard__flavor[^"]*">([\s\S]*?)<\/span>/);
      const locMatch = html.match(/<span class="topcard__flavor topcard__flavor--bullet">([\s\S]*?)<\/span>/);
      const descMatch = html.match(/<div class="show-more-less-html__markup[^"]*">([\s\S]*?)<\/div>/);
      const salaryMatch = html.match(/class="[^"]*(?:salary|compensation)[^"]*">([\s\S]*?)<\/(?:div|span|p)>/i);

      const title = titleMatch ? titleMatch[1].replace(/<[^>]+>/g, "").trim() : (summary?.title || "Unknown Title");
      const company = compMatch ? compMatch[1].replace(/<[^>]+>/g, "").trim() : (summary?.company || "Unknown Company");
      const location = locMatch ? locMatch[1].replace(/<[^>]+>/g, "").trim() : (summary?.location || "Unspecified");
      const description = descMatch ? descMatch[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : (summary?.description || "Full description on LinkedIn.");
      const salary = salaryMatch ? salaryMatch[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() : summary?.salary;

      const locLower = location.toLowerCase().trim();
      const titleLower = title.toLowerCase();
      const descLower = description.toLowerCase();

      // Detect nationwide or remote indicators
      const isNationwide =
        locLower === "united states" ||
        locLower === "usa" ||
        locLower === "us" ||
        locLower === "anywhere";

      const hasRemoteKeyword =
        summary?.workplace_type === "Remote" ||
        locLower.includes("remote") ||
        titleLower.includes("remote") ||
        isNationwide ||
        /\b(100% remote|fully remote|work from home|work remotely|virtual position|remote role|remote position|remote opportunity|remote work|may be performed in an office, remote|remote, customer site|work may be performed in an office, remote|remote)\b/i.test(description);

      const workplace_type = hasRemoteKeyword ? "Remote" : (summary?.workplace_type || "Hybrid");

      return {
        job_id: jobId,
        title,
        company,
        location,
        workplace_type,
        description,
        salary,
        apply_url: `https://www.linkedin.com/jobs/view/${jobId}`,
        easy_apply: false,
      };
    } catch (err: any) {
      if (summary && summary.title) {
        return {
          job_id: jobId,
          title: summary.title,
          company: summary.company || "Unknown Company",
          location: summary.location || "Unspecified",
          workplace_type: summary.workplace_type || "Remote",
          description: summary.description || "Description unavailable.",
          apply_url: `https://www.linkedin.com/jobs/view/${jobId}`,
          easy_apply: Boolean(summary.easy_apply),
        };
      }
      throw new Error(`Could not fetch job details for ${jobId}: ${err.message}`);
    }
  }

  public async getEasyApplyForm(jobId: string): Promise<any> {
    return await this.callTool("get_easy_apply_form", { job_id: jobId });
  }

  /**
   * Fetch recent messaging conversations/inbox from LinkedIn via MCP.
   */
  public async getInbox(limit: number = 20): Promise<any> {
    return await this.callTool("get_inbox", { limit });
  }

  /**
   * Read a specific messaging conversation thread from LinkedIn via MCP.
   */
  public async getConversation(options: { threadId?: string; username?: string; maxMessages?: number }): Promise<any> {
    const args: Record<string, unknown> = {};
    if (options.threadId) args.thread_id = options.threadId;
    if (options.username) args.linkedin_username = options.username;
    if (options.maxMessages) args.max_messages = options.maxMessages;
    return await this.callTool("get_conversation", args);
  }

  /**
   * Reply inside an existing LinkedIn messaging thread (InMail or standard conversation).
   */
  public async replyToConversation(threadId: string, message: string, confirmSend: boolean = true): Promise<any> {
    return await this.callTool("reply_to_conversation", {
      thread_id: threadId,
      message,
      confirm_send: confirmSend,
    });
  }

  /**
   * Send a new message to a LinkedIn user via profile URL or username.
   */
  public async sendMessage(username: string, message: string, confirmSend: boolean = true): Promise<any> {
    return await this.callTool("send_message", {
      linkedin_username: username,
      message,
      confirm_send: confirmSend,
    });
  }
}

/**
 * Extracts a LinkedIn numeric Job ID from various LinkedIn URL formats or bare ID strings.
 */
export function extractLinkedInJobId(input: string): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  // Bare job ID
  if (/^\d{7,16}$/.test(trimmed)) {
    return trimmed;
  }
  // Standard view URL: linkedin.com/jobs/view/4444048733
  const viewMatch = trimmed.match(/\/jobs\/view\/(\d+)/i);
  if (viewMatch && viewMatch[1]) {
    return viewMatch[1];
  }
  // Search query parameter: currentJobId=4444048733
  const queryMatch = trimmed.match(/[?&]currentJobId=(\d+)/i);
  if (queryMatch && queryMatch[1]) {
    return queryMatch[1];
  }
  // LinkedIn collections or path with /jobs/
  if (trimmed.includes("linkedin.com")) {
    const genericMatch = trimmed.match(/(\d{8,15})/);
    if (genericMatch && genericMatch[1]) {
      return genericMatch[1];
    }
  }
  return null;
}


