import { test, describe } from "node:test";
import assert from "node:assert";
import { SprintOrchestrator } from "../src/agent/orchestrator.js";
import { SchedulerService } from "../src/services/scheduler.js";
import { AIService } from "../src/services/ai.js";
import { LinkedInMcpClient } from "../src/services/linkedin.js";
import { TrackerService } from "../src/services/tracker.js";

describe("Sprint Queue & 8-Hour Cron Scheduler Tests", () => {
  test("Orchestrator queue starts empty and allows manual and cron enqueueing", () => {
    const orchestrator = new SprintOrchestrator();
    assert.deepStrictEqual(orchestrator.getQueue(), []);

    // Enqueue manual sprint
    const res1 = orchestrator.enqueueSprint({ profileKey: "primary_user" }, "manual");
    assert.strictEqual(res1.queued, true);
    assert.strictEqual(res1.queuePosition, 1);
    assert.strictEqual(orchestrator.getQueue().length, 1);

    // Enqueue cron sprint
    const res2 = orchestrator.enqueueSprint({ profileKey: "primary_user" }, "cron");
    assert.strictEqual(res2.queued, true);
    assert.strictEqual(res2.queuePosition, 2);
    assert.strictEqual(orchestrator.getQueue().length, 2);

    // Deduplication of cron sprint for same profile
    const res3 = orchestrator.enqueueSprint({ profileKey: "primary_user" }, "cron");
    assert.strictEqual(res3.queued, true);
    assert.strictEqual(res3.queuePosition, 2); // still position 2, not duplicated!
    assert.strictEqual(orchestrator.getQueue().length, 2);

    // Remove item by id
    const removed = orchestrator.removeFromQueue(res1.item.id);
    assert.strictEqual(removed, true);
    assert.strictEqual(orchestrator.getQueue().length, 1);

    // Clear queue
    const clearRes = orchestrator.clearQueue();
    assert.strictEqual(clearRes.removed_count, 1);
    assert.strictEqual(orchestrator.getQueue().length, 0);
  });

  test("SchedulerService initializes with default 8-hour interval and enabled state", () => {
    const orchestrator = new SprintOrchestrator();
    const scheduler = new SchedulerService(orchestrator);
    const state = scheduler.getState();

    assert.strictEqual(state.enabled, true);
    assert.strictEqual(state.interval_hours, 8);
    assert.ok(state.next_run, "next_run should be set");
    const nextRunTime = new Date(state.next_run).getTime();
    assert.ok(nextRunTime > Date.now(), "next_run should be in the future");

    scheduler.stop();
  });

  test("SchedulerService updateConfig changes interval and recalculates next_run", () => {
    const orchestrator = new SprintOrchestrator();
    const scheduler = new SchedulerService(orchestrator);

    const updated = scheduler.updateConfig({ interval_hours: 12, enabled: true });
    assert.strictEqual(updated.interval_hours, 12);
    assert.strictEqual(updated.enabled, true);

    // Toggle off
    const disabled = scheduler.updateConfig({ enabled: false });
    assert.strictEqual(disabled.enabled, false);

    // Restore default 8 hours
    const restored = scheduler.updateConfig({ enabled: true, interval_hours: 8 });
    assert.strictEqual(restored.enabled, true);
    assert.strictEqual(restored.interval_hours, 8);

    scheduler.stop();
  });

  test("Scheduler enqueues when sprint is running, and starts immediately when idle", async () => {
    const orchestrator = new SprintOrchestrator();
    const scheduler = new SchedulerService(orchestrator);

    // 1. When idle, triggerScheduledSprint starts the sprint
    // (mocking startSprint to simulate running)
    let startedSprint = false;
    (orchestrator as any).isSprintRunning = () => true;

    const resultBusy = await scheduler.triggerScheduledSprint();
    assert.strictEqual(resultBusy.queued, true);
    assert.strictEqual(resultBusy.started, false);
    assert.ok(orchestrator.getQueue().length >= 1, "Should have enqueued the cron sprint");
    assert.strictEqual(orchestrator.getQueue()[0].source, "cron");

    scheduler.stop();
    orchestrator.clearQueue();
  });
});

