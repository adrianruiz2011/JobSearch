import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { AIService } from "../services/ai.js";
import { getCandidateProfile } from "../services/profile.js";
import { TrackerService } from "../services/tracker.js";
import { LinkedInMcpClient } from "../services/linkedin.js";
import { JobDetails } from "../types.js";

const server = new Server(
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

// List available tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "get_candidate_profile",
        description: "Get the full profile and strict search constraints for candidate Jose Adrian Ruiz Diaz (Senior MES Consultant).",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "score_job",
        description: "Evaluate a job description against Jose Adrian Ruiz Diaz's profile using the Fedora Vulkan GPU Qwen 3.5 model.",
        inputSchema: {
          type: "object",
          properties: {
            title: { type: "string", description: "Job Title" },
            company: { type: "string", description: "Company Name" },
            location: { type: "string", description: "Job Location (e.g. Remote, Detroit MI, New York NY)" },
            workplace_type: { type: "string", description: "Remote, Hybrid, or On-site" },
            description: { type: "string", description: "Full Job Description text" },
          },
          required: ["title", "company", "description"],
        },
      },
      {
        name: "tailor_application",
        description: "Generate a bespoke cover letter and LinkedIn recruiter message tailored to a specific job description.",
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
        name: "get_tracker_stats",
        description: "Get current application stats, daily application limits, and count of suitable jobs.",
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

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("JobSearch Custom MCP Server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error starting JobSearch MCP server:", err);
  process.exit(1);
});

