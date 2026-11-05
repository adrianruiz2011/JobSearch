import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { AIService } from "../src/services/ai.js";
import { ResumeEngine } from "../src/services/resumeEngine.js";
import { getCandidateProfile } from "../src/services/profile.js";
import { JobDetails, JobEvaluation, TrackedJob } from "../src/types.js";
import { CONFIG } from "../config.js";

test("FR-TH-01: Match Score Gate enforces strict > 7.0 threshold for SUITABLE status", async () => {
  const ai = new AIService("http://10.0.0.226:11435", "qwen3.5:9b");

  // Test parseEvaluation logic directly to verify threshold boundaries
  const parseEvaluation = (ai as any).parseEvaluation.bind(ai);

  // Case 1: Score 7.0 (boundary) -> Must be FILTERED_OUT
  const evalBoundary = parseEvaluation(JSON.stringify({
    score: 7.0,
    matches_constraints: true,
    fit_summary: "Adequate match but lacks specific senior leadership experience.",
    pros: ["Basic MES knowledge"],
    cons: ["Lacks 10+ years experience"],
    missing_keywords: ["Siemens Opcenter", "ISA-95"],
    pitch_angle: "General automation candidate",
    status: "FILTERED_OUT"
  }));
  assert.strictEqual(evalBoundary.status, "FILTERED_OUT", "Score of exactly 7.0 must be marked FILTERED_OUT");
  assert.ok(evalBoundary.missing_keywords && evalBoundary.missing_keywords.includes("Siemens Opcenter"));

  // Case 2: Score 6.5 (below threshold) -> Must be FILTERED_OUT
  const evalLow = parseEvaluation(JSON.stringify({
    score: 6.5,
    matches_constraints: true,
    fit_summary: "Junior MES developer role with low technical alignment.",
    pros: ["PLC knowledge"],
    cons: ["Junior role"],
    missing_keywords: ["TISAX", "Ignition SCADA"],
    pitch_angle: "Junior level",
    status: "FILTERED_OUT"
  }));
  assert.strictEqual(evalLow.status, "FILTERED_OUT", "Score below 7.0 must be marked FILTERED_OUT");

  // Case 3: Score 8.5 (above threshold) -> Must be SUITABLE
  const evalHigh = parseEvaluation(JSON.stringify({
    score: 8.5,
    matches_constraints: true,
    fit_summary: "Strong candidate with 16 years MES experience.",
    pros: ["GE Proficy", "Siemens SIMATIC IT"],
    cons: [],
    missing_keywords: ["Kepware"],
    pitch_angle: "Senior MES Architect",
    status: "SUITABLE"
  }));
  assert.strictEqual(evalHigh.status, "SUITABLE", "Score > 7.0 must be marked SUITABLE");

  // Case 4: Out of bounds constraint (location failure) -> Must be REJECTED
  const evalConstraint = parseEvaluation(JSON.stringify({
    score: 2.0,
    matches_constraints: false,
    fit_summary: "On-site job in California violates location rules.",
    pros: [],
    cons: ["Location mismatch"],
    missing_keywords: [],
    status: "REJECTED"
  }));
  assert.strictEqual(evalConstraint.status, "REJECTED", "Constraint mismatch must be REJECTED");
});

test("FR-TH-02: Pre-Submission Resume Tailoring injects target keywords into resume PDF payload", async () => {
  const ai = new AIService("http://10.0.0.226:11435", "qwen3.5:9b");
  const engine = new ResumeEngine(ai);
  const candidate = getCandidateProfile();

  const targetJob: JobDetails = {
    job_id: "test-tailored-001",
    title: "Lead Digital Manufacturing Systems Architect",
    company: "Mobility Tech Solutions",
    location: "Detroit, MI (Hybrid)",
    workplace_type: "Hybrid",
    description: `
      Seeking a Lead Digital Manufacturing Architect in Detroit, MI.
      Mandatory expertise required in Siemens Opcenter, ISA-95 Architecture, and TISAX automotive compliance.
      Candidate will orchestrate shop-floor integration with SAP S/4HANA.
    `,
  };

  const evaluation: JobEvaluation = {
    score: 8.8,
    matches_constraints: true,
    fit_summary: "Excellent senior leadership fit for mobility manufacturing.",
    pros: ["16+ years MES experience", "SAP integration"],
    cons: [],
    missing_keywords: ["Siemens Opcenter", "ISA-95 Architecture", "TISAX Automotive Compliance"],
    pitch_angle: "Enterprise MES digital transformation leader",
    status: "SUITABLE",
    evaluated_at: new Date().toISOString(),
  };

  const result = await engine.tailorResumeForJob({
    job: targetJob,
    candidate,
    evaluation,
  });

  assert.ok(result.tailoredPdfPath, "Must produce a tailored PDF path");
  assert.ok(fs.existsSync(result.tailoredPdfPath), "Tailored PDF file must exist on disk");
  assert.ok(result.tailoredPdfFilename.startsWith("tailored_test-tailored-001"), "Filename must be prefixed with tailored_");
  
  // Verify injected keywords
  assert.ok(result.injectedKeywords.length >= 3);
  assert.ok(result.injectedKeywords.includes("Siemens Opcenter"));
  assert.ok(result.injectedKeywords.includes("ISA-95 Architecture"));
  assert.ok(result.injectedKeywords.includes("TISAX Automotive Compliance"));

  // Verify tailored data payload
  assert.strictEqual(result.tailoredData.full_name, candidate.candidate.name);
  assert.ok(result.tailoredData.core_competencies.some(c => c.toLowerCase().includes("opcenter") || c.toLowerCase().includes("isa-95")));

  // Cleanup test generated PDF
  if (fs.existsSync(result.tailoredPdfPath)) {
    fs.unlinkSync(result.tailoredPdfPath);
  }
});

test("FR-TH-03: Post-Sprint Missing Tag Analytics aggregates and ranks missing keywords", () => {
  const ai = new AIService();

  const mockEvaluatedJobs = [
    {
      job_id: "job-101",
      title: "MES Lead Engineer",
      company: "Bosch",
      status: "FILTERED_OUT",
      evaluation: {
        score: 6.8,
        matches_constraints: true,
        fit_summary: "Below threshold score.",
        pros: ["MES knowledge"],
        cons: ["Missing Siemens Opcenter"],
        missing_keywords: ["Siemens Opcenter", "ISA-95", "TISAX"],
        pitch_angle: "Senior MES",
        status: "FILTERED_OUT" as const,
        evaluated_at: new Date().toISOString(),
      },
    },
    {
      job_id: "job-102",
      title: "Automation Controls Specialist",
      company: "Magna",
      status: "FILTERED_OUT",
      evaluation: {
        score: 6.2,
        matches_constraints: true,
        fit_summary: "Missing automotive protocols.",
        pros: ["PLC integration"],
        cons: ["Missing ISA-95"],
        missing_keywords: ["ISA-95", "Siemens Opcenter", "Ignition SCADA"],
        pitch_angle: "Controls",
        status: "FILTERED_OUT" as const,
        evaluated_at: new Date().toISOString(),
      },
    },
    {
      job_id: "job-103",
      title: "Manufacturing Systems Lead",
      company: "Stellantis",
      status: "FILTERED_OUT",
      evaluation: {
        score: 7.0,
        matches_constraints: true,
        fit_summary: "Scores 7.0, filtered out under strict > 7.0 rule.",
        pros: ["MES"],
        cons: ["Missing TISAX"],
        missing_keywords: ["Siemens Opcenter", "TISAX"],
        pitch_angle: "MES Lead",
        status: "FILTERED_OUT" as const,
        evaluated_at: new Date().toISOString(),
      },
    },
    {
      job_id: "job-104",
      title: "Principal MES Architect",
      company: "Ford",
      status: "SUITABLE",
      evaluation: {
        score: 9.2,
        matches_constraints: true,
        fit_summary: "Exceptional match.",
        pros: ["GE Proficy", "Siemens SIMATIC IT"],
        cons: [],
        missing_keywords: ["Kepware"],
        pitch_angle: "Principal Architect",
        status: "SUITABLE" as const,
        evaluated_at: new Date().toISOString(),
      },
    },
  ];

  const analytics = ai.aggregateMissingTags(mockEvaluatedJobs);

  assert.strictEqual(analytics.total_jobs_evaluated, 4);
  assert.strictEqual(analytics.total_filtered_out, 3);
  assert.strictEqual(analytics.total_suitable, 1);
  assert.strictEqual(analytics.threshold, 7.0);

  // Top missing tags should rank Siemens Opcenter (3 counts) #1, ISA-95 (2 counts) #2, TISAX (2 counts) #3
  assert.ok(analytics.top_missing_tags.length >= 3);
  assert.strictEqual(analytics.top_missing_tags[0].tag, "Siemens Opcenter");
  assert.strictEqual(analytics.top_missing_tags[0].count, 3);
  assert.strictEqual(analytics.top_missing_tags[0].relevance, "High");

  const isa95 = analytics.top_missing_tags.find(t => t.tag === "ISA-95");
  assert.ok(isa95 && isa95.count === 2);

  assert.ok(analytics.summary.includes("Siemens Opcenter"));
  assert.ok(analytics.summary.includes("ISA-95"));
});

