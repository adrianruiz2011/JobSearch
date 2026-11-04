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

