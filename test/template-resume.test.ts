import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { ResumeEngine } from "../src/services/resumeEngine.js";
import { CANONICAL_ADRIAN_RESUME } from "../src/services/canonicalResume.js";
import { extractResumeText } from "../src/services/resumeParser.js";

test("ResumeEngine: generateTemplatePdf compiles multi-page canonical PDF matching AdrianRuiz_Resume.pdf layout", async () => {
  const engine = new ResumeEngine();
  const testOutputPath = path.join(process.cwd(), "assets/resumes/optimized/test_unit_canonical.pdf");

  const generatedPath = await engine.generateTemplatePdf(CANONICAL_ADRIAN_RESUME, testOutputPath);
  assert.ok(fs.existsSync(generatedPath), "Generated PDF must exist on disk");

  const parsed = await extractResumeText(generatedPath);
  assert.ok(parsed.pages && parsed.pages >= 2, `PDF should be multi-page, got: ${parsed.pages}`);
  assert.ok(parsed.text.includes("Jose Adrian Ruiz"), "PDF must contain candidate name");
  assert.ok(parsed.text.includes("Manufacturing Lead Services Specialist"), "PDF must contain subtitle");
  assert.ok(parsed.text.includes("Rochester, Michigan"), "PDF must contain location");
  assert.ok(parsed.text.includes("Engineering Industries eXcellence"), "PDF must contain primary employer");
  assert.ok(parsed.text.includes("GE Vernova"), "PDF must contain GE Vernova");
  assert.ok(parsed.text.includes("Geminet Inc"), "PDF must contain Geminet");
  assert.ok(parsed.text.includes("Halliburton"), "PDF must contain Halliburton");
  assert.ok(parsed.text.includes("Siemens Simatic IT"), "PDF must contain Siemens platform");
  assert.ok(parsed.text.includes("Panasonic Battery Plant"), "PDF must contain project accomplishments");

  // Clean up
  if (fs.existsSync(testOutputPath)) {
    fs.unlinkSync(testOutputPath);
  }
});

test("ResumeEngine: tailorFromTemplate defaults to gemma4:e4b and injects target keywords", async () => {
  const engine = new ResumeEngine();
  const sampleJob = {
    job_id: "test-unit-rockwell",
    title: "Lead MES Automation Architect",
    company: "Automotive Stamping Co",
    location: "Detroit, MI",
    workplace_type: "Hybrid",
    description: "Looking for MES Consultant with Rockwell FactoryTalk, Kepware, and SAP ERP integration.",
  };

  const testOutputPath = path.join(process.cwd(), "assets/resumes/optimized/test_unit_tailored.pdf");

  const result = await engine.tailorFromTemplate({
    job: sampleJob,
    model: "gemma4:e4b",
    outputPath: testOutputPath,
  });

  assert.strictEqual(result.modelUsed, "gemma4:e4b", "Must use requested model gemma4:e4b");
  assert.ok(result.estimatedAtsScore >= 9.0, `ATS score must be >= 9.0, got: ${result.estimatedAtsScore}`);
  assert.ok(result.injectedKeywords.length > 0, "Must have injected keywords");
  assert.ok(fs.existsSync(result.tailoredPdfPath), "Tailored PDF file must exist on disk");

  const parsed = await extractResumeText(result.tailoredPdfPath);
  assert.ok(parsed.text.includes("Jose Adrian Ruiz"), "PDF must contain candidate name");
  assert.ok(parsed.text.length > 1000, "PDF must have rich content");

  // Clean up
  if (fs.existsSync(testOutputPath)) {
    fs.unlinkSync(testOutputPath);
  }
});

