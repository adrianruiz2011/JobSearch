import test from "node:test";
import assert from "node:assert";
import { server } from "../src/mcp/server.js";
import { extractLinkedInJobId } from "../src/services/linkedin.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

test("extractLinkedInJobId correctly extracts job IDs across various URL schemes", () => {
  assert.strictEqual(extractLinkedInJobId("https://www.linkedin.com/jobs/view/4444048733"), "4444048733");
  assert.strictEqual(extractLinkedInJobId("https://www.linkedin.com/jobs/view/4444048733/"), "4444048733");
  assert.strictEqual(extractLinkedInJobId("https://www.linkedin.com/jobs/view/4444048733?refId=abc&trackingId=123"), "4444048733");
  assert.strictEqual(extractLinkedInJobId("https://www.linkedin.com/jobs/search/?currentJobId=4444048733&keywords=MES"), "4444048733");
  assert.strictEqual(extractLinkedInJobId("https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4444048733"), "4444048733");
  assert.strictEqual(extractLinkedInJobId("4444048733"), "4444048733");
  assert.strictEqual(extractLinkedInJobId("https://google.com/jobs/1234"), null);
  assert.strictEqual(extractLinkedInJobId(""), null);
});

test("JobSearch MCP Server: ListTools returns comprehensive tool definitions including sprint and resume tailoring", async () => {
  // Test ListTools handler directly via server
  // Call internal handler for ListToolsRequestSchema
  const listHandlers = (server as any)._requestHandlers;
  const listHandler = listHandlers.get(ListToolsRequestSchema.shape.method.value);

  assert.ok(listHandler, "ListTools handler must be registered");
  const result = await listHandler({ method: "tools/list", params: {} });
  
  assert.ok(Array.isArray(result.tools), "Must return tools array");
  const toolNames = result.tools.map((t: any) => t.name);

  // Assert expected tools are present
  const requiredTools = [
    "get_candidate_profile",
    "get_active_profile",
    "switch_active_profile",
    "score_job",
    "tailor_application",
    "tailor_ats_resume",
    "start_autonomous_sprint",
    "stop_sprint",
    "get_sprint_status",
    "get_missing_tag_analytics",
    "get_conversion_funnel",
    "get_tracker_stats",
    "mark_job_applied",
    "process_linkedin_job_url",
  ];

  for (const tool of requiredTools) {
    assert.ok(toolNames.includes(tool), `Tool '${tool}' must be exposed in MCP server`);
  }
});

test("JobSearch MCP Server: CallTool get_sprint_status and stop_sprint return valid responses", async () => {
  const callHandlers = (server as any)._requestHandlers;
  const callHandler = callHandlers.get(CallToolRequestSchema.shape.method.value);

  assert.ok(callHandler, "CallTool handler must be registered");

  // Call get_sprint_status
  const statusRes = await callHandler({
    method: "tools/call",
    params: {
      name: "get_sprint_status",
      arguments: {},
    },
  });

  assert.ok(statusRes.content && statusRes.content[0], "Must return content");
  const parsedStatus = JSON.parse(statusRes.content[0].text);
  assert.ok(parsedStatus.status !== undefined, "Sprint status must be present");

  // Call stop_sprint
  const stopRes = await callHandler({
    method: "tools/call",
    params: {
      name: "stop_sprint",
      arguments: {},
    },
  });

  const parsedStop = JSON.parse(stopRes.content[0].text);
  assert.strictEqual(parsedStop.success, true);
  assert.ok(
    ["idle", "completed"].includes(parsedStop.progress.status),
    `Status must be idle or completed, got: ${parsedStop.progress.status}`
  );

  // Call get_conversion_funnel
  const funnelRes = await callHandler({
    method: "tools/call",
    params: {
      name: "get_conversion_funnel",
      arguments: {},
    },
  });
  const parsedFunnel = JSON.parse(funnelRes.content[0].text);
  assert.ok("discovered" in parsedFunnel, "Funnel must contain discovered count");
  assert.ok("suitable" in parsedFunnel, "Funnel must contain suitable count");
});
