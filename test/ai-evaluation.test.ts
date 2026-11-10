import test from "node:test";
import assert from "node:assert";
import { AIService } from "../src/services/ai.js";
import { getCandidateProfile } from "../src/services/profile.js";

test("AIService evaluates MES job description against candidate profile", async () => {
  const ai = new AIService("http://10.0.0.226:11435", "qwen3.5:9b");
  const profile = getCandidateProfile();

  const sampleJob = {
    job_id: "test-001",
    title: "Senior MES Systems Engineer",
    company: "Automotive Technology Partners",
    location: "Detroit, MI (Hybrid)",
    workplace_type: "Hybrid",
    description: `
      We are looking for a Senior MES Engineer to lead deployments of GE Proficy Plant Applications
      and Siemens SIMATIC IT across our Michigan stamping and assembly facilities.
      Must have 10+ years experience with industrial automation, Kepware OPC UA, and SAP ERP integration.
      Responsibilities:
      - Coordinate with plant automation and enterprise IT teams.
      - Lead FAT and SAT testing for new manufacturing lines.
      - Develop stored procedures in Microsoft SQL Server.
    `,
  };

  const evaluation = await ai.evaluateJob(sampleJob, profile);
  console.log("Test Evaluation Result:", JSON.stringify(evaluation, null, 2));

  assert.ok(evaluation.score >= 7.0, `Score should be >= 7.0, got ${evaluation.score}`);
  assert.strictEqual(evaluation.matches_constraints, true);
  assert.strictEqual(evaluation.status, "SUITABLE");
  assert.ok(evaluation.pros.length > 0);
  assert.ok(evaluation.pitch_angle.length > 0);
});

test("AIService strictly rejects on-site job outside Detroit metro area", async () => {
  const ai = new AIService("http://10.0.0.226:11435", "qwen3.5:9b");
  const profile = getCandidateProfile();

  const outOfStateJob = {
    job_id: "test-002",
    title: "MES Implementation Specialist",
    company: "Southern Metals Corp",
    location: "Austin, TX",
    workplace_type: "On-site",
    description: `
      On-site MES implementation specialist required in Austin, Texas.
      Candidate must be 100% on site 5 days a week at our Austin plant.
      No remote work permitted.
    `,
  };

  const evaluation = await ai.evaluateJob(outOfStateJob, profile);
  console.log("Out of State Test Evaluation:", JSON.stringify(evaluation, null, 2));

  assert.strictEqual(evaluation.matches_constraints, false);
  assert.strictEqual(evaluation.status, "REJECTED");
  assert.ok(evaluation.score <= 3.0, `Score should be <= 3.0 due to strict location constraint, got ${evaluation.score}`);
});

test("AIService rejects jobs that explicitly deny sponsorship when requires_sponsorship is true", async () => {
  const ai = new AIService("http://10.0.0.226:11435", "qwen3.5:9b");
  const profile = getCandidateProfile();

  const noSponsorshipJob = {
    job_id: "test-003",
    title: "Senior MES Automation Engineer",
    company: "Apex Manufacturing Solutions",
    location: "Detroit, MI",
    workplace_type: "Hybrid",
    description: `
      Lead implementation of Rockwell FactoryTalk and Siemens Opcenter MES solutions.
      10+ years experience required in manufacturing execution systems.
      Requirements:
      - Must be authorized to work in the United States without current or future sponsorship.
      - We cannot sponsor visas now or in the future. US Citizens or Green Card holders only.
    `,
  };

  // Case 1: Candidate requires sponsorship -> Should be REJECTED
  const evaluationWithSponsorshipRequired = await ai.evaluateJob(noSponsorshipJob, profile, {
    requires_sponsorship: true,
  });
  console.log("Sponsorship Required Evaluation:", JSON.stringify(evaluationWithSponsorshipRequired, null, 2));

  assert.strictEqual(evaluationWithSponsorshipRequired.matches_constraints, false);
  assert.strictEqual(evaluationWithSponsorshipRequired.status, "REJECTED");
  assert.ok(evaluationWithSponsorshipRequired.score <= 3.0, "Score must be <= 3.0 when sponsorship is denied");

  // Case 2: Candidate does NOT require sponsorship (toggle is false) -> Should be SUITABLE
  const evaluationWithoutSponsorshipRequired = await ai.evaluateJob(noSponsorshipJob, profile, {
    requires_sponsorship: false,
  });
  console.log("No Sponsorship Constraint Evaluation:", JSON.stringify(evaluationWithoutSponsorshipRequired, null, 2));

  assert.strictEqual(evaluationWithoutSponsorshipRequired.matches_constraints, true);
  assert.ok(evaluationWithoutSponsorshipRequired.score >= 7.0);
  assert.strictEqual(evaluationWithoutSponsorshipRequired.status, "SUITABLE");
});

test("AIService extracts payment / salary from job description if available", () => {
  const ai = new AIService("http://10.0.0.226:11435", "qwen3.5:9b");

  // Annual range with explicit unit
  const sample1 = "Base Salary: $130,000 - $160,000 / year with comprehensive health benefits.";
  const res1 = ai.extractSalaryFromText(sample1);
  assert.ok(res1, "Should extract annual salary range");
  assert.ok(res1?.includes("130,000") && res1?.includes("160,000"));

  // Hourly range
  const sample2 = "Pay Range: $65.00 - $85.00/hr based on MES experience.";
  const res2 = ai.extractSalaryFromText(sample2);
  assert.ok(res2, "Should extract hourly rate");
  assert.ok(res2?.includes("65") && res2?.includes("85"));

  // Compact k notation
  const sample3 = "Compensation: $140k - $175k annual base.";
  const res3 = ai.extractSalaryFromText(sample3);
  assert.ok(res3, "Should extract compact notation salary");
  assert.ok(res3?.toLowerCase().includes("140k") && res3?.toLowerCase().includes("175k"));

  // No salary mentioned
  const sample4 = "Great team culture with growth opportunities.";
  const res4 = ai.extractSalaryFromText(sample4);
  assert.strictEqual(res4, undefined);
});


