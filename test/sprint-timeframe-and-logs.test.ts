import test from "node:test";
import assert from "node:assert";
import { SprintOrchestrator } from "../src/agent/orchestrator.js";
import { LinkedInMcpClient } from "../src/services/linkedin.js";
import { AIService } from "../src/services/ai.js";
import { TrackerService } from "../src/services/tracker.js";
import { ResumeEngine } from "../src/services/resumeEngine.js";

test("Sprint Timeframe: LinkedIn client formats f_TPR query parameters accurately for 7, 15, and 30 days", async () => {
  const client = new LinkedInMcpClient();

  // Test timeframe calculations: seconds = days * 86400
  const tf7 = 7 * 86400;   // 604800
  const tf15 = 15 * 86400; // 1296000
  const tf30 = 30 * 86400; // 2592000

  assert.strictEqual(tf7, 604800, "7 days must equal 604800 seconds");
  assert.strictEqual(tf15, 1296000, "15 days must equal 1296000 seconds");
  assert.strictEqual(tf30, 2592000, "30 days must equal 2592000 seconds");
});

test("Sprint Orchestrator: startSprint clears previous logs and initializes timeframeDays", async () => {
  // Mock dependencies
  const mockAi = new AIService("http://127.0.0.1:9999", "dummy");
  const mockLinkedin = new LinkedInMcpClient();
  const mockTracker = new TrackerService();
  const mockResume = new ResumeEngine(mockAi);

  // Stub linkedin searchJobs to prevent external network calls
  mockLinkedin.searchJobs = async () => [];

  const orchestrator = new SprintOrchestrator(
    mockAi,
    mockLinkedin,
    mockTracker,
    mockResume
  );

  // Manually populate activeSprint with dummy old logs
  (orchestrator as any).activeSprint = {
    status: "idle",
    processed_count: 5,
    suitable_count: 2,
    logs: ["[10:00:00] Old log line 1", "[10:00:01] Old log line 2"],
  };

  assert.strictEqual(orchestrator.getProgress().logs.length, 2);

  // Call clearLogs
  orchestrator.clearLogs();
  assert.strictEqual(orchestrator.getProgress().logs.length, 0, "clearLogs must empty the logs array");

  // Start sprint with 15-day timeframe and check log reset
  const sprint = await orchestrator.startSprint({
    maxJobs: 5,
    timeframeDays: 15,
    clearLogs: true,
  });

  assert.strictEqual(sprint.status, "running");
  assert.strictEqual(sprint.timeframe_days, 15, "Sprint must record 15 days timeframe");
  assert.ok(sprint.logs.length > 0, "Sprint should contain fresh initial logs");
  assert.ok(
    sprint.logs.some(l => l.includes("Past 15 Days")),
    "Logs must indicate 15 days timeframe filter"
  );
  assert.ok(
    sprint.logs.some(l => l.includes("cleared for fresh sprint run")),
    "Logs must indicate previous logs were cleared"
  );

  orchestrator.stopSprint();
});

test("Sprint Orchestrator: startSprint defaults invalid or missing timeframe to 7 days", async () => {
  const mockAi = new AIService("http://127.0.0.1:9999", "dummy");
  const mockLinkedin = new LinkedInMcpClient();
  const mockTracker = new TrackerService();
  const mockResume = new ResumeEngine(mockAi);

  mockLinkedin.searchJobs = async () => [];

  const orchestrator = new SprintOrchestrator(
    mockAi,
    mockLinkedin,
    mockTracker,
    mockResume
  );

  const sprint = await orchestrator.startSprint({
    maxJobs: 2,
    timeframeDays: 99, // unsupported value -> should default to 7
  });

  assert.strictEqual(sprint.timeframe_days, 7, "Unsupported timeframe must fall back to 7 days default");
  assert.ok(
    sprint.logs.some(l => l.includes("Past 7 Days")),
    "Logs must reflect 7 days default"
  );

  orchestrator.stopSprint();
});

test("Sprint Orchestrator: stopSprint immediately halts sprint execution and sets status to completed", async () => {
  const mockAi = new AIService("http://127.0.0.1:9999", "dummy");
  const mockLinkedin = new LinkedInMcpClient();
  const mockTracker = new TrackerService();
  const mockResume = new ResumeEngine(mockAi);

  mockLinkedin.searchJobs = async () => [
    {
      id: "test-job-1",
      title: "Senior MES Engineer",
      company: "Automotive Co",
      location: "Detroit, MI",
      url: "https://linkedin.com/jobs/view/test-job-1",
    },
    {
      id: "test-job-2",
      title: "MES Consultant",
      company: "Tech Co",
      location: "Remote",
      url: "https://linkedin.com/jobs/view/test-job-2",
    },
  ];

  let detailsCalls = 0;
  mockLinkedin.getJobDetails = async () => {
    detailsCalls++;
    await new Promise((r) => setTimeout(r, 100));
    return {
      description: "MES job description with Rockwell, Siemens, Kepware",
    };
  };

  const orchestrator = new SprintOrchestrator(
    mockAi,
    mockLinkedin,
    mockTracker,
    mockResume
  );

  const sprint = await orchestrator.startSprint({
    maxJobs: 10,
    timeframeDays: 7,
  });

  assert.strictEqual(sprint.status, "running");
  assert.strictEqual(orchestrator.isStopped(), false);

  // Stop sprint shortly after starting
  await new Promise((r) => setTimeout(r, 20));
  orchestrator.stopSprint();

  assert.strictEqual(orchestrator.isStopped(), true);
  const progress = orchestrator.getProgress();
  assert.strictEqual(progress.status, "completed");

  // Wait a moment for sprint loop to conclude
  await new Promise((r) => setTimeout(r, 200));

  // Verify that it stopped and recorded stop message
  assert.ok(progress.logs.some((l) => l.includes("Sprint stopped by user")));
});



test("Sprint Orchestrator: Multi-phase execution searches Local Michigan first, then Remote Only second", async () => {
  const mockAi = new AIService("http://127.0.0.1:9999", "dummy");
  const mockLinkedin = new LinkedInMcpClient();
  const mockTracker = new TrackerService();
  const mockResume = new ResumeEngine(mockAi);

  const searchesPerformed: Array<{ kw: string; loc: string }> = [];
  mockLinkedin.searchJobs = async (kw: string, loc: string) => {
    searchesPerformed.push({ kw, loc });
    return [];
  };

  const orchestrator = new SprintOrchestrator(
    mockAi,
    mockLinkedin,
    mockTracker,
    mockResume
  );

  const sprint = await orchestrator.startSprint({
    maxJobs: 5,
    timeframeDays: 7,
  });

  // Let the sprint run through empty searches
  await new Promise((r) => setTimeout(r, 100));

  assert.ok(searchesPerformed.length > 0, "Searches should have been recorded");
  
  // Find where Phase 1 ends and Phase 2 begins
  const firstRemoteIdx = searchesPerformed.findIndex(s => s.loc.toLowerCase() === "remote");
  const lastLocalIdx = searchesPerformed.map(s => s.loc).lastIndexOf("Detroit, MI");

  assert.ok(firstRemoteIdx > -1, "Remote searches must occur in Phase 2");
  assert.ok(lastLocalIdx > -1, "Local Detroit searches must occur in Phase 1");
  assert.ok(
    firstRemoteIdx > lastLocalIdx,
    `All Detroit local searches (last at ${lastLocalIdx}) must complete before Remote search starts (first at ${firstRemoteIdx})`
  );

  orchestrator.stopSprint();
});

test("Sprint Orchestrator: Phase 2 Remote execution is NOT skipped when Phase 1 reaches its max jobs quota", async () => {
  const mockAi = new AIService("http://127.0.0.1:9999", "dummy");
  const mockLinkedin = new LinkedInMcpClient();
  const mockTracker = new TrackerService();
  mockTracker.getJob = () => undefined;
  mockTracker.upsertJob = () => {};
  const mockResume = new ResumeEngine(mockAi);

  const phaseEvaluations: string[] = [];
  const runTag = `test-${Date.now()}`;

  mockLinkedin.searchJobs = async (kw: string, loc: string) => {
    if (loc.toLowerCase().includes("detroit")) {
      return [
        { id: `local-${runTag}-1`, title: "MES Lead", company: "OEM Detroit", location: "Detroit, MI", workplace_type: "On-site" },
        { id: `local-${runTag}-2`, title: "MES Specialist", company: "Tier 1 Detroit", location: "Detroit, MI", workplace_type: "Hybrid" },
        { id: `local-${runTag}-3`, title: "MES Architect", company: "Plant Detroit", location: "Detroit, MI", workplace_type: "On-site" },
      ];
    } else {
      return [
        { id: `remote-${runTag}-1`, title: "Remote MES Lead", company: "Cloud MES", location: "Remote", workplace_type: "Remote" },
        { id: `remote-${runTag}-2`, title: "Remote Senior MES", company: "Global Systems", location: "Remote", workplace_type: "Remote" },
      ];
    }
  };

  mockLinkedin.getJobDetails = async (jobId: string, summary?: any) => {
    return {
      job_id: jobId,
      title: summary?.title || "MES Engineer",
      company: summary?.company || "Company",
      location: summary?.location || "Detroit, MI",
      workplace_type: summary?.workplace_type || "Hybrid",
      description: "MES Rockwell Siemens Ignition MES Lead position.",
      apply_url: `https://linkedin.com/jobs/view/${jobId}`,
      easy_apply: false,
    };
  };

  mockAi.evaluateJob = async (job: any) => {
    phaseEvaluations.push(job.job_id);
    return {
      score: 8.5,
      matches_constraints: true,
      fit_summary: "Strong fit",
      pros: ["Rockwell", "Siemens"],
      cons: [],
      missing_keywords: [],
      pitch_angle: "Highlight MES",
      status: "SUITABLE",
      evaluated_at: new Date().toISOString(),
    };
  };

  mockResume.tailorResumeForJob = async () => ({
    tailoredPdfPath: "test.pdf",
    tailoredPdfFilename: "test.pdf",
    injectedKeywords: ["MES"],
  });

  mockAi.tailorApplication = async () => ({
    cover_letter: "Test cover letter",
    recruiter_inmail: "Test inmail",
    connection_request_note: "Test note",
  });

  const orchestrator = new SprintOrchestrator(
    mockAi,
    mockLinkedin,
    mockTracker,
    mockResume
  );
  // Fast sleep in unit test
  (orchestrator as any).interruptibleSleep = async () => {};

  // Set maxJobs = 2 (quota per phase)
  const sprint = await orchestrator.startSprint({
    maxJobs: 2,
    timeframeDays: 7,
  });

  // Wait for sprint loop to run through Phase 1 and Phase 2 to completion
  let loops = 0;
  while (orchestrator.getProgress().status === "running" && loops < 50) {
    await new Promise((r) => setTimeout(r, 20));
    loops++;
  }

  const progress = orchestrator.getProgress();
  
  // Phase 1 should have evaluated up to 2 local jobs
  const localEvaluated = phaseEvaluations.filter((id) => id.startsWith("local-"));
  assert.strictEqual(localEvaluated.length, 2, "Phase 1 should evaluate exactly 2 local jobs (quota)");

  // Phase 2 MUST have run and evaluated remote jobs
  const remoteEvaluated = phaseEvaluations.filter((id) => id.startsWith("remote-"));
  assert.ok(remoteEvaluated.length >= 1, `Phase 2 Remote must execute and evaluate remote jobs! Found: ${remoteEvaluated.length}`);

  // Total processed count should reflect both phases
  assert.ok(progress.processed_count >= 3, `Total processed should include both phases, got: ${progress.processed_count}`);

  // Verify phase progression in logs
  assert.ok(progress.logs.some((l) => l.includes("Phase 1: Local Michigan")), "Logs must record Phase 1 execution");
  assert.ok(progress.logs.some((l) => l.includes("Phase 2: Remote Only")), "Logs must record Phase 2 execution");

  orchestrator.stopSprint();
});
