import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { extractResumeText } from "../src/services/resumeParser.js";
import { ResumeEngine } from "../src/services/resumeEngine.js";
import { getCandidateProfile } from "../src/services/profile.js";
import { CONFIG } from "../src/config.js";

test("FR-AI-01: extractResumeText extracts clean text from PDF", async () => {
  const samplePdfPath = path.resolve("./assets/resumes/latest_resume.pdf");
  assert.ok(fs.existsSync(samplePdfPath), "Sample PDF resume must exist");

  const extracted = await extractResumeText(samplePdfPath);
  assert.strictEqual(extracted.format, "pdf");
  assert.ok(extracted.wordCount > 5, "Should extract multiple words");
  assert.ok(extracted.text.includes("Jose Adrian Ruiz Diaz"), "Should extract candidate name");
  assert.ok(extracted.text.includes("MES"), "Should extract technical keyword");
});

test("FR-AI-04: generateOptimizedPdf compiles fresh PDF in assets/resumes/optimized/", async () => {
  const engine = new ResumeEngine();
  const candidate = getCandidateProfile();

  const testOutputPath = path.join(CONFIG.RESUMES_OPTIMIZED_DIR, "test_optimized_resume.pdf");

  // Record original master resume bytes
  const masterPath = path.resolve("./assets/resumes/latest_resume.pdf");
  const originalBytes = fs.readFileSync(masterPath);

  const testData = {
    full_name: candidate.candidate.name,
    title: "Senior MES Consultant & Manufacturing Systems Integration Lead",
    contact: {
      email: candidate.candidate.email,
      phone: candidate.candidate.phone,
      location: candidate.candidate.location,
      linkedin: candidate.candidate.linkedin,
    },
    summary: "Senior MES Architect with 16+ years of expertise deploying GE Proficy, Siemens Opcenter, and SAP ERP.",
    core_competencies: [
      "Manufacturing Lead Services Specialist",
      "MES Solutions Implementation",
      "GE Proficy Plant Applications",
      "Siemens SIMATIC IT / Opcenter",
      "OPC UA / DA",
      "SAP ERP PP/QM",
    ],
    experience: [
      {
        title: "Senior MES Solution Consultant",
        company: "Industrial Manufacturing Client",
        period: "2021 - Present",
        location: "Detroit, MI",
        bullets: [
          "Led digital transformation and ISA-95 Level 3 architecture across 6 manufacturing plants.",
          "Integrated real-time telemetry from Kepware OPC UA into SAP ERP PP/QM modules.",
        ],
      },
    ],
    education: [
      {
        degree: "Master of Science in Information Technology",
        institution: "University",
        year: "2017",
      },
    ],
    certifications: ["ITIL Foundation", "Linux Administration"],
  };

  const generatedPath = await engine.generateOptimizedPdf(testData, testOutputPath);
  assert.strictEqual(generatedPath, testOutputPath);
  assert.ok(fs.existsSync(testOutputPath), "Optimized PDF must exist on disk");

  const genBytes = fs.readFileSync(testOutputPath);
  assert.ok(genBytes.length > 500, "Generated PDF must contain binary content");
  assert.strictEqual(genBytes.subarray(0, 4).toString(), "%PDF", "Must have valid PDF magic bytes");

  // FR-AI-04 Artifact Preservation Check: master resume must be byte-for-byte identical
  const currentMasterBytes = fs.readFileSync(masterPath);
  assert.strictEqual(
    originalBytes.compare(currentMasterBytes),
    0,
    "Master resume document must remain completely untouched"
  );

  // Clean up test artifact
  if (fs.existsSync(testOutputPath)) {
    fs.unlinkSync(testOutputPath);
  }
});

test("FR-AI-03: reviewResume produces structured ATS gap report (Mode A)", async () => {
  const engine = new ResumeEngine();
  const candidate = getCandidateProfile();
  const sampleText = `
    Jose Adrian Ruiz Diaz
    Rochester Hills, MI | adrian_ruiz@hotmail.com | (619) 844-6317
    Senior MES Consultant with 16 years experience in manufacturing automation.
    Skills: GE Proficy, Siemens SIMATIC IT, SAP ERP, SQL Server, Kepware OPC UA.
    Work History: MES Lead at Automotive OEM stamping plant.
  `;

  const tags = [
    "Manufacturing Lead Services Specialist",
    "MES Solutions Implementation",
    "Digital Implementation Specialist",
    "Automation Engineer",
  ];

  const report = await engine.reviewResume(sampleText, tags, candidate, undefined, "test_resume.pdf");

  assert.strictEqual(report.ai_mode, "recommend");
  assert.ok(typeof report.ats_score === "number");
  assert.ok(report.ats_score >= 0 && report.ats_score <= 100);
  assert.ok(Array.isArray(report.matched_tags));
  assert.ok(Array.isArray(report.missing_keywords));
  assert.ok(Array.isArray(report.recommendations));
  assert.ok(report.markdown_report.includes("ATS Compatibility Score"));

  // Verify report file was saved
  const savedReportPath = path.join(CONFIG.RESUMES_REPORTS_DIR, "test_resume_report.md");
  assert.ok(fs.existsSync(savedReportPath), "Markdown report must be saved to assets/resumes/reports/");

  // Clean up test report
  if (fs.existsSync(savedReportPath)) {
    fs.unlinkSync(savedReportPath);
  }
});

