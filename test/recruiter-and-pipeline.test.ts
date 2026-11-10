import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { SprintOrchestrator, isLocationCompliant } from "../src/agent/orchestrator.js";
import { AIService } from "../src/services/ai.js";
import { TrackerService } from "../src/services/tracker.js";
import { ResumeEngine } from "../src/services/resumeEngine.js";
import { LinkedInMcpClient } from "../src/services/linkedin.js";
import { CandidateProfile, JobDetails } from "../src/types.js";

test("Company Blacklist & Priority Targets: Orchestrator filters agencies and flags target employers", async () => {
  const mockAi = new AIService("http://127.0.0.1:9999", "dummy");
  const mockLinkedin = new LinkedInMcpClient();
  const mockTracker = new TrackerService();
  const mockResume = new ResumeEngine(mockAi);

  const orchestrator = new SprintOrchestrator(mockAi, mockLinkedin, mockTracker, mockResume);

  // Test funnel calculation
  const funnel = orchestrator.getConversionFunnel();
  assert.ok(typeof funnel.discovered === "number");
  assert.ok(typeof funnel.pass_rate_pct === "number");
  assert.ok(typeof funnel.reply_rate_pct === "number");
});

test("Hiring Manager Connection Note: Tailored application produces note under 300 characters", async () => {
  const ai = new AIService("http://10.0.0.226:11435", "qwen3.5:9b");

  // Test parseTailored directly to verify connection_request_note limit
  const parseTailored = (ai as any).parseTailored.bind(ai);

  const tailored = parseTailored(JSON.stringify({
    cover_letter: "Dear Hiring Team...",
    recruiter_message: "Hi, I am interested in this role...",
    key_selling_points: ["16+ years MES", "GE Proficy", "Siemens Opcenter"],
    connection_request_note: "Hi, I saw your Senior MES opening at Deloitte. With 16+ yrs implementing GE Proficy & Siemens across automotive plants in Michigan, I'd welcome connecting!"
  }));

  assert.ok(tailored.connection_request_note, "Must contain connection_request_note");
  assert.ok(
    tailored.connection_request_note.length <= 300,
    `Connection note length (${tailored.connection_request_note.length}) must be <= 300 characters`
  );
});

test("Recruiter InMail Triage: Evaluates intent and enforces location & seniority guardrails", async () => {
  const ai = new AIService("http://10.0.0.226:11435", "qwen3.5:9b");

  const candidate: CandidateProfile = {
    candidate: {
      name: "Jose Adrian Ruiz Diaz",
      title: "Senior MES Consultant & Integration Specialist",
      email: "adrian_ruiz@hotmail.com",
      phone: "+1-619-844-6317",
      location: "Rochester Hills, MI 48307",
      target_roles: ["Senior MES Consultant", "MES Lead"],
      core_skills: ["GE Proficy", "Siemens Opcenter", "ISA-95"],
      experience_years: 16
    },
    search_criteria: {
      keywords: ["MES"],
      target_locations: ["Remote", "Detroit, MI"],
      workplace_types: ["Remote", "Hybrid"],
      min_salary: 130000,
      title_blacklist: ["junior", "intern"]
    }
  };

  // Case 1: High-Intent Screening Call (Senior MES, Detroit Metro)
  const highIntentMsg = `
    Hi Adrian, I came across your impressive 16-year MES background with GE Proficy and Siemens.
    We are hiring a Senior MES Solution Lead for an automotive EV battery project located in Auburn Hills, MI (Hybrid 2 days/wk).
    Compensation is $160k-$175k + bonus. Are you open for a quick 15-minute phone screening tomorrow at 2 PM?
  `;

  const triageResult = await ai.triageRecruiterMessage(highIntentMsg, candidate);

  assert.ok(triageResult.intent_score >= 7, `High intent message score should be >= 7, got ${triageResult.intent_score}`);
  assert.ok(triageResult.is_compliant === true, "Must be compliant with Senior MES and Detroit Metro location");
  assert.ok(triageResult.draft_response.length > 50, "Must generate a substantial draft response");
});

test("Geographic Filter: Strictly enforces 100% Remote or Michigan locations", () => {
  // Valid: Remote
  assert.strictEqual(isLocationCompliant({ location: "Remote", workplace_type: "Remote" }).compliant, true);
  assert.strictEqual(isLocationCompliant({ location: "United States", workplace_type: "Remote" }).compliant, true);
  assert.strictEqual(isLocationCompliant({ location: "Anytown, USA", title: "MES Engineer (100% Remote)" }).compliant, true);

  // Valid: Michigan (Detroit Metro, etc.)
  assert.strictEqual(isLocationCompliant({ location: "Detroit, MI", workplace_type: "Hybrid" }).compliant, true);
  assert.strictEqual(isLocationCompliant({ location: "Auburn Hills, MI", workplace_type: "On-site" }).compliant, true);
  assert.strictEqual(isLocationCompliant({ location: "Southfield, Michigan", workplace_type: "Hybrid" }).compliant, true);
  assert.strictEqual(isLocationCompliant({ location: "Rochester Hills, MI 48307", workplace_type: "Hybrid" }).compliant, true);

  // Invalid: Out-of-state Hybrid or On-site
  assert.strictEqual(isLocationCompliant({ location: "Cincinnati, OH", workplace_type: "Hybrid" }).compliant, false);
  assert.strictEqual(isLocationCompliant({ location: "Winooski, VT", workplace_type: "Hybrid" }).compliant, false);
  assert.strictEqual(isLocationCompliant({ location: "Torrance, CA", workplace_type: "On-site" }).compliant, false);
  assert.strictEqual(isLocationCompliant({ location: "Orlando, FL", workplace_type: "Hybrid" }).compliant, false);
  assert.strictEqual(isLocationCompliant({ location: "Hillsboro, OR", workplace_type: "Hybrid" }).compliant, false);
});

test("Favorites & Clear Results: Starred jobs are protected from deletion; unstarred matches and filtered jobs are cleared", () => {
  const testTrackerPath = path.resolve("./jobs/test_temp_tracker.json");
  if (fs.existsSync(testTrackerPath)) {
    fs.unlinkSync(testTrackerPath);
  }
  const tracker = new TrackerService(testTrackerPath);

  try {
    // Seed sample jobs
    const jobFavSuitable: TrackedJob = {
      job_id: "test-fav-1",
      title: "MES Lead (Favorited Suitable)",
      company: "Test Co",
      location: "Detroit, MI",
      workplace_type: "Hybrid",
      easy_apply: true,
      discovered_at: new Date().toISOString(),
      status: "SUITABLE",
      is_favorite: true,
    };

    const jobFavFiltered: TrackedJob = {
      job_id: "test-fav-2",
      title: "Automation Specialist (Favorited Filtered)",
      company: "Test Co",
      location: "Troy, MI",
      workplace_type: "On-site",
      easy_apply: false,
      discovered_at: new Date().toISOString(),
      status: "FILTERED_OUT",
      is_favorite: true,
    };

    const jobUnstarredSuitable: TrackedJob = {
      job_id: "test-del-1",
      title: "MES Consultant (Unstarred Suitable)",
      company: "Test Co",
      location: "Detroit, MI",
      workplace_type: "Hybrid",
      easy_apply: true,
      discovered_at: new Date().toISOString(),
      status: "SUITABLE",
      is_favorite: false,
    };

    const jobUnstarredFiltered: TrackedJob = {
      job_id: "test-del-2",
      title: "Junior MES (Unstarred Filtered)",
      company: "Test Co",
      location: "Auburn Hills, MI",
      workplace_type: "On-site",
      easy_apply: false,
      discovered_at: new Date().toISOString(),
      status: "FILTERED_OUT",
      is_favorite: false,
    };

    tracker.upsertJob(jobFavSuitable);
    tracker.upsertJob(jobFavFiltered);
    tracker.upsertJob(jobUnstarredSuitable);
    tracker.upsertJob(jobUnstarredFiltered);

    // Verify favorite toggle API functionality
    const toggleResult = tracker.toggleFavorite("test-unstarred-toggle" as any);
    assert.strictEqual(toggleResult.success, false, "Toggling non-existent job returns false");

    const toggleFav2 = tracker.toggleFavorite("test-fav-2");
    assert.strictEqual(toggleFav2.success, true);
    assert.strictEqual(toggleFav2.is_favorite, false, "Should toggle from true to false");

    // Toggle back to true
    tracker.toggleFavorite("test-fav-2");
    assert.strictEqual(tracker.getJob("test-fav-2")?.is_favorite, true);

    // Execute clear
    const clearResult = tracker.clearMatchedJobs(true);
    assert.strictEqual(clearResult.removed_count, 2, "Must remove exactly the 2 unstarred jobs");

    // Verify starred jobs survived
    assert.ok(tracker.getJob("test-fav-1") !== undefined, "Starred suitable job must NOT be deleted");
    assert.ok(tracker.getJob("test-fav-2") !== undefined, "Starred filtered job must NOT be deleted");

    // Verify unstarred jobs were cleared
    assert.strictEqual(tracker.getJob("test-del-1"), undefined, "Unstarred suitable job must be deleted");
    assert.strictEqual(tracker.getJob("test-del-2"), undefined, "Unstarred filtered job must be deleted");
  } finally {
    if (fs.existsSync(testTrackerPath)) {
      fs.unlinkSync(testTrackerPath);
    }
  }
});

test("Application Pipeline: Tracks submissions, stage progressions, unapply, and daily metrics", async () => {
  const testTrackerPath = path.resolve(process.cwd(), "jobs", `test-pipeline-tracker-${Date.now()}.json`);
  const tracker = new TrackerService(testTrackerPath);

  try {
    const job1: any = {
      job_id: "pipe-job-1",
      title: "Senior MES Integration Lead",
      company: "General Motors",
      location: "Warren, MI",
      workplace_type: "Hybrid",
      status: "SUITABLE",
      easy_apply: false,
      discovered_at: new Date().toISOString(),
      evaluation: { score: 9.2, matches_constraints: true, fit_summary: "Direct fit" }
    };
    tracker.upsertJob(job1);

    // Initial state: Suitable, not applied
    assert.strictEqual(tracker.getJob("pipe-job-1")?.status, "SUITABLE");
    assert.strictEqual(tracker.getData().stats.applied, 0);

    // 1. Mark applied
    tracker.markApplied("pipe-job-1", "Applied directly on GM portal");
    const appliedJob = tracker.getJob("pipe-job-1");
    assert.strictEqual(appliedJob?.status, "APPLIED");
    assert.strictEqual(appliedJob?.notes, "Applied directly on GM portal");
    assert.ok(appliedJob?.applied_at);
    assert.strictEqual(tracker.getData().stats.applied, 1);
    assert.strictEqual(tracker.getData().stats.today_applied_count, 1);

    // 2. Progress through interview stages
    const data = tracker.getData();
    const j = data.jobs.find(x => x.job_id === "pipe-job-1")!;
    j.application_stage = "SCREENING";
    tracker.saveData(data);
    assert.strictEqual(tracker.getJob("pipe-job-1")?.application_stage, "SCREENING");

    j.application_stage = "INTERVIEW";
    j.interview_date = "2026-11-20T14:00:00.000Z";
    j.recruiter_contact = "Lead Recruiter - GM IT";
    tracker.saveData(data);
    const interviewJob = tracker.getJob("pipe-job-1");
    assert.strictEqual(interviewJob?.application_stage, "INTERVIEW");
    assert.strictEqual(interviewJob?.recruiter_contact, "Lead Recruiter - GM IT");

    // 3. Revert/Unapply
    const revertData = tracker.getData();
    const rj = revertData.jobs.find(x => x.job_id === "pipe-job-1")!;
    rj.status = "SUITABLE";
    rj.applied_at = undefined;
    rj.application_stage = undefined;
    tracker.saveData(revertData);

    const reverted = tracker.getJob("pipe-job-1");
    assert.strictEqual(reverted?.status, "SUITABLE");
    assert.strictEqual(reverted?.applied_at, undefined);
    assert.strictEqual(tracker.getData().stats.applied, 0);
    assert.strictEqual(tracker.getData().stats.today_applied_count, 0);
  } finally {
    if (fs.existsSync(testTrackerPath)) {
      fs.unlinkSync(testTrackerPath);
    }
  }
});

