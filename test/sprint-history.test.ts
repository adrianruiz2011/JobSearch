import { test, describe } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { SprintHistoryService } from "../src/services/sprintHistory.js";

const TEST_HISTORY_PATH = path.resolve("./data/test_sprint_history.json");

describe("Sprint Execution Log Table & Failure Diagnostics Tests", () => {
  test("SprintHistoryService tracks full lifecycle of a successful run", () => {
    if (fs.existsSync(TEST_HISTORY_PATH)) fs.unlinkSync(TEST_HISTORY_PATH);

    const historyService = new SprintHistoryService(TEST_HISTORY_PATH);
    assert.strictEqual(historyService.getHistory().length, 0);

    // 1. Start run
    const run = historyService.startRun({
      id: "test_run_1",
      profile_key: "primary_user",
      user_name: "Jose Adrian Ruiz Diaz",
      source: "manual",
      target_locations: ["United States", "Remote"],
      target_keywords: ["MES", "Digital Implementation"],
      timeframe_days: 7,
    });

    assert.strictEqual(run.id, "test_run_1");
    assert.strictEqual(run.status, "RUNNING");
    assert.strictEqual(run.source, "manual");
    assert.strictEqual(run.user_name, "Jose Adrian Ruiz Diaz");
    assert.ok(run.started_at);

    // 2. Update progress
    historyService.updateProgress("test_run_1", {
      evaluated_count: 5,
      suitable_count: 2,
      filtered_count: 3,
    });

    const activeRun = historyService.getRun("test_run_1");
    assert.strictEqual(activeRun?.evaluated_count, 5);
    assert.strictEqual(activeRun?.suitable_count, 2);

    // 3. Finish run
    const finished = historyService.finishRun("test_run_1", {
      status: "COMPLETED",
      logs: ["Log line 1", "Log line 2", "Sprint complete!"],
      evaluated_count: 10,
      suitable_count: 4,
      filtered_count: 6,
    });

    assert.strictEqual(finished?.status, "COMPLETED");
    assert.ok(finished?.ended_at);
    assert.ok(typeof finished?.duration_seconds === "number");
    assert.strictEqual(finished?.evaluated_count, 10);
    assert.strictEqual(finished?.suitable_count, 4);
    assert.strictEqual(finished?.full_logs?.length, 3);

    // Cleanup
    if (fs.existsSync(TEST_HISTORY_PATH)) fs.unlinkSync(TEST_HISTORY_PATH);
  });

  test("SprintHistoryService captures and categorizes failures with diagnostic details", () => {
    if (fs.existsSync(TEST_HISTORY_PATH)) fs.unlinkSync(TEST_HISTORY_PATH);

    const historyService = new SprintHistoryService(TEST_HISTORY_PATH);

    // Start a cron run that fails due to AI server unreachable
    historyService.startRun({
      id: "test_fail_ai",
      profile_key: "primary_user",
      user_name: "Jose Adrian Ruiz Diaz",
      source: "cron",
      target_locations: ["United States"],
      target_keywords: ["MES sponsorship"],
      timeframe_days: 7,
    });

    const failedRun = historyService.finishRun("test_fail_ai", {
      status: "FAILED",
      error_message: "fetch failed: connect ECONNREFUSED 10.0.0.226:11435",
      failure_details: "Error: connect ECONNREFUSED 10.0.0.226:11435\nat internalConnect",
      logs: ["Searching LinkedIn...", "Error connecting to AI Server"],
      evaluated_count: 1,
      suitable_count: 0,
      filtered_count: 1,
    });

    assert.strictEqual(failedRun?.status, "FAILED");
    assert.strictEqual(failedRun?.source, "cron");
    assert.ok(failedRun?.failure_reason?.includes("AI Server"));
    assert.ok(failedRun?.error_message?.includes("ECONNREFUSED"));

    // Verify rate limit categorization
    historyService.startRun({
      id: "test_fail_ratelimit",
      profile_key: "primary_user",
      user_name: "Jose Adrian Ruiz Diaz",
      source: "manual",
      target_locations: ["Remote"],
      target_keywords: ["MES"],
      timeframe_days: 7,
    });

    const rateLimitRun = historyService.finishRun("test_fail_ratelimit", {
      status: "FAILED",
      error_message: "HTTP 429: Too Many Requests on LinkedIn MCP search endpoint",
      logs: ["Rate limited"],
    });

    assert.strictEqual(rateLimitRun?.failure_reason, "LinkedIn Rate Limit / Throttled");

    // Cleanup
    if (fs.existsSync(TEST_HISTORY_PATH)) fs.unlinkSync(TEST_HISTORY_PATH);
  });
});

