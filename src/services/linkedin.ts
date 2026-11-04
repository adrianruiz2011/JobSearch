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

  public stop(): void {
    if (this.proc) {
      try {
        this.proc.kill("SIGTERM");
      } catch {}
      this.proc = null;
    }
    this.initialized = false;
    this.pendingRequests.clear();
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

  public async searchJobs(keywords: string, location?: string): Promise<any[]> {
    const args: Record<string, unknown> = { keywords };
    if (location) args.location = location;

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
  }

  public async getJobDetails(jobId: string): Promise<JobDetails> {
    const res = await this.callTool("get_job_details", { job_id: jobId });
    
    // Normalize into JobDetails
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
      title: rawObj.title || rawObj.job_title || "MES Engineer",
      company: rawObj.company || rawObj.company_name || "Unknown Company",
      location: rawObj.location || "Remote / Unspecified",
      workplace_type: rawObj.workplace_type || rawObj.work_type || "Remote",
      posted_time: rawObj.posted_time || rawObj.date_posted || "",
      description: rawObj.description || rawObj.job_description || JSON.stringify(rawObj),
      apply_url: rawObj.apply_url || `https://www.linkedin.com/jobs/view/${jobId}`,
      easy_apply: Boolean(rawObj.easy_apply),
    };
  }

  public async getEasyApplyForm(jobId: string): Promise<any> {
    return await this.callTool("get_easy_apply_form", { job_id: jobId });
  }
}
