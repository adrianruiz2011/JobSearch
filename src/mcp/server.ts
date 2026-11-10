import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { AIService } from "../services/ai.js";
import { getCandidateProfile } from "../services/profile.js";
import { TrackerService } from "../services/tracker.js";
import { LinkedInMcpClient, extractLinkedInJobId } from "../services/linkedin.js";
import { SprintOrchestrator } from "../agent/orchestrator.js";
import { ResumeEngine } from "../services/resumeEngine.js";
import { getActiveUserProfile, setActiveProfile, loadMultiUserConfig } from "../configLoader.js";
import { JobDetails, JobEvaluation, TrackedJob } from "../types.js";

export const server = new Server(
  {
    name: "jobsearch-custom-mcp",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

const aiService = new AIService();
const trackerService = new TrackerService();
const linkedinClient = new LinkedInMcpClient();
const resumeEngine = new ResumeEngine(aiService);
const orchestrator = new SprintOrchestrator(aiService, linkedinClient, trackerService, resumeEngine);

// List available tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "get_candidate_profile",
        description: "Get the full profile, resume summary, and strict search constraints for the active candidate (e.g. Jose Adrian Ruiz Diaz, Senior MES Consultant).",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "get_active_profile",
        description: "Get the currently active user profile key, resume file path status, target location, and search preferences.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "switch_active_profile",
        description: "Switch the active candidate profile (e.g. 'primary_user', 'alt_user').",
        inputSchema: {
          type: "object",
          properties: {
            profile_key: { type: "string", description: "Profile key name from config" },
          },
          required: ["profile_key"],
        },
      },
      {
        name: "score_job",
        description: "Evaluate a job posting against candidate constraints and skills using the local Qwen 3.5 9B GPU AI.",
        inputSchema: {
          type: "object",
          properties: {
            title: { type: "string", description: "Job Title" },
            company: { type: "string", description: "Company Name" },
            location: { type: "string", description: "Job Location (e.g. Detroit MI, Remote)" },
            workplace_type: { type: "string", description: "Remote, Hybrid, or On-site" },
            description: { type: "string", description: "Full Job Description text" },
          },
          required: ["title", "company", "description"],
        },
      },
      {
        name: "tailor_application",
        description: "Generate a bespoke cover letter and LinkedIn recruiter connection note tailored to a specific job posting.",
        inputSchema: {
          type: "object",
          properties: {
            title: { type: "string", description: "Job Title" },
            company: { type: "string", description: "Company Name" },
            location: { type: "string", description: "Job Location" },
            description: { type: "string", description: "Full Job Description text" },
            pitch_angle: { type: "string", description: "Optional specific pitch angle" },
          },
          required: ["title", "company", "description"],
        },
      },
      {
        name: "tailor_ats_resume",
        description: "Generate a pre-submission tailored ATS PDF resume based on Adrian's canonical resume template by injecting targeted keywords (e.g. MES, Rockwell, Siemens, Kepware) into the candidate profile using local GPU AI (defaults to gemma4:e4b).",
        inputSchema: {
          type: "object",
          properties: {
            title: { type: "string", description: "Job Title" },
            company: { type: "string", description: "Company Name" },
            description: { type: "string", description: "Full Job Description text" },
            location: { type: "string", description: "Job Location (optional)" },
            job_id: { type: "string", description: "LinkedIn Job ID (optional)" },
            model: {
              type: "string",
              description: "Ollama model name to use for tailoring (defaults to 'gemma4:e4b')",
              enum: ["gemma4:e4b", "qwen3.5:9b", "mimo-v2.6:latest"],
            },
            missing_keywords: {
              type: "array",
              items: { type: "string" },
              description: "Target skill keywords to inject (e.g. ['Kepware', 'Siemens Opcenter', 'Ignition'])",
            },
          },
          required: ["title", "company", "description"],
        },
      },
      {
        name: "start_autonomous_sprint",
        description: "Start the autonomous Opportunity Sprint with two-stage execution: Phase 1 searches local Michigan (Detroit Metro / nearby OEMs), followed by Phase 2 for 100% remote roles. Evaluates jobs, checks geographic constraints, and tailors ATS resumes for matches (> 7.0).",
        inputSchema: {
          type: "object",
          properties: {
            max_jobs: { type: "number", description: "Maximum jobs to evaluate (default: 15)" },
            timeframe_days: {
              type: "number",
              description: "Search timeframe window in days: 7 (default), 15 (extended), or 30 (expanded)",
              enum: [7, 15, 30],
            },
            keywords: {
              type: "array",
              items: { type: "string" },
              description: "Optional custom search keywords (defaults to candidate tags)",
            },
            locations: {
              type: "array",
              items: { type: "string" },
              description: "Optional custom locations to override default multi-phase sequence",
            },
            clear_logs: {
              type: "boolean",
              description: "Whether to clear previous terminal logs before starting (default: true)",
            },
          },
        },
      },
      {
        name: "stop_sprint",
        description: "Immediately halt the active autonomous opportunity sprint and cancel pending LinkedIn network requests.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "get_sprint_status",
        description: "Get live sprint progress, real-time terminal output logs, evaluated/suitable counts, and active keyword.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "get_missing_tag_analytics",
        description: "Get post-sprint analytics of missing skill tags across filtered or rejected job postings.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "get_conversion_funnel",
        description: "Get pipeline conversion funnel analytics (discovered, evaluated, suitable, applied, replies, and conversion rates).",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "get_tracker_stats",
        description: "Get current application tracker stats, daily application limits, and count of suitable jobs.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "mark_job_applied",
        description: "Record that an application was submitted for a job.",
        inputSchema: {
          type: "object",
          properties: {
            job_id: { type: "string", description: "LinkedIn Job ID" },
            notes: { type: "string", description: "Optional notes on application submission" },
          },
          required: ["job_id"],
        },
      },
      {
        name: "process_linkedin_job_url",
        description: "Fetch a LinkedIn job posting by its URL or Job ID using LinkedIn MCP, evaluate it against candidate constraints, tailor an ATS resume with target keywords, and record it in the Application Tracker.",
        inputSchema: {
          type: "object",
          properties: {
            url: { type: "string", description: "LinkedIn job posting URL (e.g. https://www.linkedin.com/jobs/view/1234567890) or Job ID" },
            stage: { type: "string", description: "Optional initial pipeline stage: 'READY', 'APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER'", enum: ["READY", "APPLIED", "SCREENING", "INTERVIEW", "OFFER"] },
            model: { type: "string", description: "Model to use for resume tailoring (defaults to gemma4:e4b)" },
            notes: { type: "string", description: "Optional candidate submission notes" },
          },
          required: ["url"],
        },
      },
    ],
  };
});

// Call tools
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  const profile = getCandidateProfile();

  switch (name) {
    case "get_candidate_profile": {
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(profile, null, 2),
          },
        ],
      };
    }

    case "get_active_profile": {
      const activeUser = getActiveUserProfile();
      const config = loadMultiUserConfig();
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                active_profile: config.active_profile,
                user: activeUser,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    case "switch_active_profile": {
      const profileKey = String(args?.profile_key || "");
      if (!profileKey) {
        throw new Error("Missing 'profile_key' parameter.");
      }
      const updated = setActiveProfile(profileKey);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                success: true,
                message: `Active profile switched to ${updated.active_profile}`,
                active_profile: updated.active_profile,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    case "score_job": {
      const job: JobDetails = {
        job_id: (args?.job_id as string) || "manual-" + Date.now(),
        title: (args?.title as string) || "Unknown Title",
        company: (args?.company as string) || "Unknown Company",
        location: (args?.location as string) || "Unspecified",
        workplace_type: (args?.workplace_type as string) || "Remote",
        description: (args?.description as string) || "",
      };

      const evaluation = await aiService.evaluateJob(job, profile);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(evaluation, null, 2),
          },
        ],
      };
    }

    case "tailor_application": {
      const job: JobDetails = {
        job_id: (args?.job_id as string) || "manual-" + Date.now(),
        title: (args?.title as string) || "Unknown Title",
        company: (args?.company as string) || "Unknown Company",
        location: (args?.location as string) || "Unspecified",
        description: (args?.description as string) || "",
      };

      const tailored = await aiService.tailorApplication(job, profile);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(tailored, null, 2),
          },
        ],
      };
    }

    case "tailor_ats_resume": {
      const job: JobDetails = {
        job_id: (args?.job_id as string) || "mcp-" + Date.now(),
        title: (args?.title as string) || "Senior MES Consultant",
        company: (args?.company as string) || "Target Employer",
        location: (args?.location as string) || "Detroit, MI",
        workplace_type: (args?.workplace_type as string) || "Hybrid",
        description: (args?.description as string) || "",
      };

      const selectedModel = (typeof args?.model === "string" && args.model.trim()) ? args.model.trim() : "gemma4:e4b";
      const missingKeywords = Array.isArray(args?.missing_keywords)
        ? (args.missing_keywords as string[])
        : undefined;

      const tailored = await resumeEngine.tailorFromTemplate({
        job,
        model: selectedModel,
        targetKeywords: missingKeywords,
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(tailored, null, 2),
          },
        ],
      };
    }

    case "start_autonomous_sprint": {
      const maxJobs = typeof args?.max_jobs === "number" ? args.max_jobs : 15;
      const timeframeDays = typeof args?.timeframe_days === "number" ? args.timeframe_days : 7;
      const keywords = Array.isArray(args?.keywords) ? (args.keywords as string[]) : undefined;
      const locations = Array.isArray(args?.locations) ? (args.locations as string[]) : undefined;
      const clearLogs = args?.clear_logs !== false;

      const sprint = await orchestrator.startSprint({
        maxJobs,
        timeframeDays,
        keywords,
        locations,
        clearLogs,
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                success: true,
                message: `Autonomous Opportunity Sprint started (Phase 1: Local Michigan ➔ Phase 2: Remote Follow-Up). Timeframe: past ${sprint.timeframe_days} days.`,
                sprint,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    case "stop_sprint": {
      orchestrator.stopSprint();
      const progress = orchestrator.getProgress();
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                success: true,
                message: "Sprint execution stopped by user.",
                progress,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    case "get_sprint_status": {
      const progress = orchestrator.getProgress();
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(progress, null, 2),
          },
        ],
      };
    }

    case "get_missing_tag_analytics": {
      const analytics = orchestrator.getMissingTagAnalytics();
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(analytics, null, 2),
          },
        ],
      };
    }

    case "get_conversion_funnel": {
      const funnel = orchestrator.getConversionFunnel();
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(funnel, null, 2),
          },
        ],
      };
    }

    case "get_tracker_stats": {
      const data = trackerService.getData();
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(data.stats, null, 2),
          },
        ],
      };
    }

    case "mark_job_applied": {
      const jobId = String(args?.job_id);
      const notes = (args?.notes as string) || undefined;
      const success = trackerService.markApplied(jobId, notes);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ success, job_id: jobId }),
          },
        ],
      };
    }

    case "process_linkedin_job_url": {
      const inputUrl = String(args?.url || "");
      if (!inputUrl) {
        throw new Error("Missing 'url' parameter.");
      }
      const jobId = extractLinkedInJobId(inputUrl);
      if (!jobId) {
        throw new Error("Could not extract a valid LinkedIn Job ID from the provided URL.");
      }

      const existing = trackerService.getJob(jobId);
      let details: JobDetails;
      try {
        details = await linkedinClient.getJobDetails(jobId, existing as any);
      } catch (fetchErr: any) {
        if (existing && existing.title) {
          details = {
            job_id: jobId,
            title: existing.title,
            company: existing.company,
            location: existing.location,
            workplace_type: existing.workplace_type || "Hybrid",
            description: existing.evaluation?.fit_summary || existing.notes || "Job details from tracker database.",
            apply_url: existing.apply_url || `https://www.linkedin.com/jobs/view/${jobId}`,
            easy_apply: existing.easy_apply,
          };
        } else {
          throw fetchErr;
        }
      }

      // Normalize workplace type for nationwide/remote postings
      const locLower = (details.location || "").toLowerCase().trim();
      const descLower = (details.description || "").toLowerCase();
      if (
        locLower === "united states" ||
        locLower === "usa" ||
        locLower === "us" ||
        locLower.includes("remote") ||
        /\b(remote|work from home|work remotely|virtual|telecommute|may be performed in an office, remote)\b/i.test(descLower)
      ) {
        details.workplace_type = "Remote";
      }

      const mustReevaluate = !existing?.evaluation || (details.workplace_type === "Remote" && !existing.evaluation.matches_constraints);
      const evaluation: JobEvaluation = (mustReevaluate || !existing?.evaluation) ? await aiService.evaluateJob(details, profile) : existing.evaluation;
      const tailoredModel = String(args?.model || "gemma4:e4b");

      let tailored = undefined;
      try {
        const targetKeywords = evaluation.missing_keywords || [];
        const tailoredResult = await resumeEngine.tailorFromTemplate({
          job: details,
          targetKeywords,
          model: tailoredModel,
        });
        const appPackage = await aiService.tailorApplication(details, profile, evaluation);
        tailored = {
          ...appPackage,
          tailored_title: tailoredResult.tailoredTitle,
          tailored_resume_path: tailoredResult.tailoredPdfPath,
          tailored_resume_filename: tailoredResult.tailoredPdfFilename,
          injected_keywords: tailoredResult.injectedKeywords,
        };
      } catch (err: any) {
        console.warn(`[MCP process_linkedin_job_url] Tailor warning: ${err.message}`);
      }

      const validStages = ["APPLIED", "SCREENING", "INTERVIEW", "OFFER", "REJECTED"] as const;
      const rawStage = (args?.stage as string) || "APPLIED";
      const isApplied = rawStage !== "READY";
      const appStage = validStages.includes(rawStage as any) ? (rawStage as typeof validStages[number]) : "APPLIED";

      const trackedJob: TrackedJob = {
        job_id: jobId,
        title: details.title,
        tailored_title: tailored?.tailored_title,
        company: details.company,
        location: details.location,
        workplace_type: details.workplace_type || "Hybrid",
        salary: evaluation.salary || details.salary || aiService.extractSalaryFromText(details.description),
        apply_url: details.apply_url || `https://www.linkedin.com/jobs/view/${jobId}`,
        easy_apply: Boolean(details.easy_apply),
        discovered_at: new Date().toISOString(),
        status: isApplied ? "APPLIED" : (evaluation.score >= 7.0 ? "SUITABLE" : "EVALUATED"),
        application_stage: isApplied ? appStage : undefined,
        applied_at: isApplied ? new Date().toISOString() : undefined,
        notes: (args?.notes as string) || `[Score: ${evaluation.score}/10] ${evaluation.fit_summary}`,
        evaluation,
        tailored,
        tailored_resume_path: tailored?.tailored_resume_path,
      };

      trackerService.upsertJob(trackedJob);
      if (isApplied) {
        trackerService.markApplied(jobId, trackedJob.notes, appStage);
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                success: true,
                job_id: jobId,
                title: details.title,
                company: details.company,
                location: details.location,
                score: evaluation.score,
                status: trackedJob.status,
                stage: trackedJob.application_stage || "READY",
                tailored_resume: tailored?.tailored_resume_filename,
                fit_summary: evaluation.fit_summary,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("JobSearch Custom MCP Server running on stdio");
}

// Only auto-connect transport when executed directly via node or tsx
if (process.argv[1] && (process.argv[1].endsWith("server.js") || process.argv[1].endsWith("server.ts"))) {
  main().catch((err) => {
    console.error("Fatal error starting JobSearch MCP server:", err);
    process.exit(1);
  });
}
