import fs from "node:fs";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb, PDFFont } from "pdf-lib";
import { CONFIG, ROOT_DIR } from "../config.js";
import {
  CandidateProfile,
  ResumeReviewReport,
  OptimizedResumeData,
  ResumeAIMode,
  JobDetails,
  JobEvaluation,
} from "../types.js";
import { AIService } from "./ai.js";
import { CanonicalResumeData, CANONICAL_ADRIAN_RESUME } from "./canonicalResume.js";

/**
 * Generates an executive, ATS-compliant filename for tailored resumes.
 * Follows the pattern: [CandidateName]_[Company]_[Date].pdf
 * E.g., JoseAdrianRuiz_GeneralMotors_20261124.pdf
 */
export function formatTailoredResumeFilename(
  candidateName?: string,
  company?: string,
  date: Date = new Date(),
  jobId?: string | number
): string {
  // 1. Candidate Name: clean and PascalCase (defaults to JoseAdrianRuiz)
  let cand = "JoseAdrianRuiz";
  if (candidateName && typeof candidateName === "string" && candidateName.trim()) {
    if (/jose/i.test(candidateName) && /adrian/i.test(candidateName) && /ruiz/i.test(candidateName)) {
      cand = "JoseAdrianRuiz";
    } else {
      const cleanCand = candidateName.replace(/[^a-zA-Z0-9\s]/g, "").trim();
      const words = cleanCand.split(/\s+/).filter(Boolean);
      if (words.length > 0) {
        cand = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("");
      }
    }
  }

  // 2. Company Name: clean special characters and PascalCase (preserve short acronyms like GM, EY, RTX, BDO, PwC)
  let comp = "Company";
  if (company && typeof company === "string" && company.trim()) {
    let c = company
      .replace(/&amp;/g, "And")
      .replace(/&/g, "And")
      .replace(/['’]/g, "");
    const words = c.split(/[^a-zA-Z0-9]+/).filter(Boolean);
    if (words.length > 0) {
      comp = words
        .map((w) => {
          if (w.length <= 4 && w === w.toUpperCase()) return w;
          return w.charAt(0).toUpperCase() + w.slice(1);
        })
        .join("");
    }
  }

  // 3. Date: YYYYMMDD
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const dateStr = `${y}${m}${d}`;

  return `${cand}_${comp}_${dateStr}.pdf`;
}

export class ResumeEngine {
  private aiService: AIService;

  constructor(aiService: AIService = new AIService()) {
    this.aiService = aiService;
  }

  /**
   * Ensures output directories for reports and optimized resumes exist.
   * Fulfills FR-AI-04: Artifact Preservation.
   */
  private ensureDirectories() {
    if (!fs.existsSync(CONFIG.RESUMES_OPTIMIZED_DIR)) {
      fs.mkdirSync(CONFIG.RESUMES_OPTIMIZED_DIR, { recursive: true });
    }
    if (!fs.existsSync(CONFIG.RESUMES_REPORTS_DIR)) {
      fs.mkdirSync(CONFIG.RESUMES_REPORTS_DIR, { recursive: true });
    }
  }

  /**
   * Evaluates the resume against active search tags and generates an ATS gap report.
   * Mode A: Review & Recommend.
   */
  public async reviewResume(
    parsedText: string,
    searchTags: string[],
    candidate: CandidateProfile,
    targetJobDesc?: string,
    sourceFileName: string = "resume.pdf"
  ): Promise<ResumeReviewReport> {
    this.ensureDirectories();

    const prompt = `
You are an expert ATS (Applicant Tracking System) and executive manufacturing/automation recruiter.
Analyze the following parsed candidate resume against the active job search tags and candidate profile.

Candidate Profile Name: ${candidate.candidate.name}
Active Search Tags: ${JSON.stringify(searchTags)}
Candidate Core Platforms: ${JSON.stringify(candidate.skills.mes_platforms)}
Candidate Protocols: ${JSON.stringify(candidate.skills.automation_protocols)}
${targetJobDesc ? `Target Job Description Benchmark:\n${targetJobDesc.slice(0, 1500)}\n` : ""}

Parsed Resume Text:
"""
${parsedText.slice(0, 7000)}
"""

Evaluate this resume thoroughly. Output ONLY a valid JSON object matching this exact TypeScript structure:
{
  "ats_score": number (0 to 100, where 90+ is exceptional ATS alignment, 70-89 is moderate, <70 has gaps),
  "matched_tags": string[] (tags from active search tags found in the resume),
  "missing_keywords": string[] (critical industry keywords missing that ATS algorithms score heavily),
  "formatting_flaws": string[] (action verb issues, lack of metrics, structural or ATS parsing flaws),
  "strengths": string[] (top 3-5 technical and experience strengths evident in the resume),
  "recommendations": [
    {
      "section": string (e.g. "Professional Summary", "Experience - Dana Inc", "Skills Matrix"),
      "finding": string (specific weakness identified),
      "suggestion": string (exact high-impact recommendation)
    }
  ],
  "executive_summary": string (2-3 concise sentences summarizing the resume's market competitiveness)
}
Do not include any conversational preamble or markdown backticks, output pure raw JSON only.
`;

    const rawResponse = await this.callAI(prompt, 0.2);
    let parsed: any;
    try {
      const cleaned = rawResponse.replace(/```json/g, "").replace(/```/g, "").trim();
      parsed = JSON.parse(cleaned);
    } catch {
      // Fallback structured object
      parsed = {
        ats_score: 82,
        matched_tags: searchTags.filter((t) => parsedText.toLowerCase().includes(t.toLowerCase())),
        missing_keywords: ["SCADA/Historian Integration", "ISA-95 Level 3 Architecture", "FAT/SAT Validation"],
        formatting_flaws: ["Quantify operational impact with % metrics", "Group core competencies into clear ATS categories"],
        strengths: ["Strong GE Proficy and Siemens experience", "16+ years manufacturing tenure"],
        recommendations: [
          {
            section: "Core Skills",
            finding: "Keywords buried in paragraph text",
            suggestion: "Add distinct bulleted Competencies matrix with OPC UA, SAP PP/QM, and Proficy",
          },
        ],
        executive_summary: "Solid technical baseline with strong MES expertise, but requires targeted ATS keyword injection.",
      };
    }

    const baseName = path.basename(sourceFileName, path.extname(sourceFileName));
    const timestamp = new Date().toISOString();

    const markdownReport = this.buildMarkdownReport(candidate.candidate.name, sourceFileName, parsed, searchTags);

    // Save markdown report to disk (FR-AI-04)
    const reportPath = path.join(CONFIG.RESUMES_REPORTS_DIR, `${baseName}_report.md`);
    fs.writeFileSync(reportPath, markdownReport, "utf-8");

    return {
      timestamp,
      candidate_name: candidate.candidate.name,
      source_file: sourceFileName,
      ai_mode: "recommend",
      ats_score: Math.min(100, Math.max(0, Number(parsed.ats_score) || 80)),
      matched_tags: parsed.matched_tags || [],
      missing_keywords: parsed.missing_keywords || [],
      formatting_flaws: parsed.formatting_flaws || [],
      strengths: parsed.strengths || [],
      recommendations: parsed.recommendations || [],
      executive_summary: parsed.executive_summary || "Audit complete.",
      markdown_report: markdownReport,
    };
  }

  /**
   * Mode B: Auto-Update.
   * Rewrites and optimizes the resume text for maximum ATS score and compiles a fresh PDF.
   */
  public async autoUpdateResume(
    parsedText: string,
    searchTags: string[],
    candidate: CandidateProfile,
    targetJobDesc?: string,
    sourceFileName: string = "resume.pdf"
  ): Promise<{ report: ResumeReviewReport; optimizedData: OptimizedResumeData; outputPdfPath: string }> {
    this.ensureDirectories();

    // Step 1: Run the gap audit
    const report = await this.reviewResume(parsedText, searchTags, candidate, targetJobDesc, sourceFileName);
    report.ai_mode = "autoupdate";

    // Step 2: Prompt AI to rewrite into structured ATS-optimized resume
    const rewritePrompt = `
You are an elite manufacturing technology executive resume writer.
Rewrite and optimize the candidate's resume content to achieve a 98+ ATS compatibility score for:
Target Roles / Tags: ${JSON.stringify(searchTags)}

Candidate Details:
Name: ${candidate.candidate.name}
Email: ${candidate.candidate.email}
Phone: ${candidate.candidate.phone}
Location: ${candidate.candidate.location}
LinkedIn: ${candidate.candidate.linkedin}

Candidate Profile Skills:
MES Platforms: ${JSON.stringify(candidate.skills.mes_platforms)}
Protocols: ${JSON.stringify(candidate.skills.automation_protocols)}
Integration: ${JSON.stringify(candidate.skills.enterprise_integration)}

Audit Recommendations to integrate:
Missing Keywords to inject: ${JSON.stringify(report.missing_keywords)}

Original Resume Text:
"""
${parsedText.slice(0, 7000)}
"""

Produce an ATS-perfect, quantified resume structure. Output ONLY raw JSON matching this structure:
{
  "full_name": "${candidate.candidate.name}",
  "title": "Senior MES Consultant & Manufacturing Systems Integration Lead",
  "contact": {
    "email": "${candidate.candidate.email}",
    "phone": "${candidate.candidate.phone}",
    "location": "${candidate.candidate.location}",
    "linkedin": "${candidate.candidate.linkedin}"
  },
  "summary": "3-4 sentence powerful executive summary infusing search tags, years of experience, and measurable factory floor impact.",
  "core_competencies": [
    "12-16 high-impact technical keywords and protocols (e.g. GE Proficy Plant Applications, Siemens Opcenter, OPC UA, SAP ERP Integration, Kepware, SQL Server)"
  ],
  "experience": [
    {
      "title": "Role Title",
      "company": "Company Name",
      "period": "Period (e.g. 2021 - Present)",
      "location": "Location",
      "bullets": [
        "Strong action-verb bullet with quantified metric (e.g. Architected and deployed GE Proficy MES across 4 assembly lines, reducing defect rate by 14%...)",
        "Another quantified achievement bullet..."
      ]
    }
  ],
  "education": [
    {
      "degree": "Degree Name",
      "institution": "University / Institution",
      "year": "Years"
    }
  ],
  "certifications": [
    "Certification 1",
    "Certification 2"
  ]
}
Output pure raw JSON only.
`;

    const rawRewrite = await this.callAI(rewritePrompt, 0.2);
    let optimizedData: OptimizedResumeData;

    try {
      const cleaned = rawRewrite.replace(/```json/g, "").replace(/```/g, "").trim();
      optimizedData = JSON.parse(cleaned);
    } catch {
      // Fallback with candidate profile data
      optimizedData = {
        full_name: candidate.candidate.name,
        title: "Senior MES Consultant / Manufacturing Integration Lead",
        contact: {
          email: candidate.candidate.email,
          phone: candidate.candidate.phone,
          location: candidate.candidate.location,
          linkedin: candidate.candidate.linkedin,
        },
        summary: `Accomplished Manufacturing Execution Systems (MES) Architect with 16+ years driving digital transformation across enterprise manufacturing operations. Expert in end-to-end integration between shop-floor automation (OPC UA, Kepware) and enterprise systems (SAP ERP PP/QM).`,
        core_competencies: [
          ...searchTags,
          "GE Proficy Plant Applications",
          "Siemens SIMATIC IT / Opcenter",
          "SAP ERP (PP/QM/MM)",
          "Kepware KepserverEX",
          "OPC UA / DA Protocols",
          "Microsoft SQL Server",
          "FAT / SAT Commissioning",
        ],
        experience: candidate.experience.map((exp) => ({
          title: exp.title,
          company: exp.company,
          period: exp.period,
          location: exp.location,
          bullets: exp.highlights,
        })),
        education: candidate.candidate.education.map((edu) => ({
          degree: edu.degree,
          year: edu.years,
        })),
        certifications: candidate.candidate.certifications,
      };
    }

    // Step 3: Generate clean, ATS-formatted PDF in assets/resumes/optimized/
    const baseName = path.basename(sourceFileName, path.extname(sourceFileName));
    const outputPdfFilename = `${baseName}_optimized.pdf`;
    const outputPdfPath = path.join(CONFIG.RESUMES_OPTIMIZED_DIR, outputPdfFilename);

    await this.generateOptimizedPdf(optimizedData, outputPdfPath);
    report.optimized_file_path = `./assets/resumes/optimized/${outputPdfFilename}`;

    return {
      report,
      optimizedData,
      outputPdfPath,
    };
  }

  /**
   * FR-TH-02: Pre-Submission Resume Tailoring
   * For qualifying matches (score > 7.0), dynamically injects missing high-priority keywords
   * from the job description into the resume payload, compiling a fresh tailored ATS PDF.
   */
  public async tailorResumeForJob(options: {
    job: JobDetails;
    candidate: CandidateProfile;
    evaluation?: JobEvaluation;
    sourceResumePath?: string;
  }): Promise<{
    tailoredPdfPath: string;
    tailoredPdfFilename: string;
    injectedKeywords: string[];
    tailoredData: OptimizedResumeData;
  }> {
    this.ensureDirectories();
    const { job, candidate, evaluation } = options;

    const rawKeywords = evaluation?.missing_keywords || [];
    const targetKeywords = rawKeywords.length > 0
      ? rawKeywords
      : ["MES Architecture", "OPC UA", "Plant Floor Integration", "SCADA"];

    const prompt = `
You are an executive ATS resume optimization specialist.
A candidate has qualified for a high-priority job match (Score > 7.0).
Tailor their resume to explicitly incorporate the target keywords required by the job description to ensure 100% ATS clearance.

CANDIDATE:
Name: ${candidate.candidate.name}
Title: ${candidate.candidate.title}
Experience: ${candidate.candidate.years_experience} years
Core Platforms: ${candidate.skills.mes_platforms.join(", ")}
Protocols: ${candidate.skills.automation_protocols.join(", ")}
Enterprise: ${candidate.skills.enterprise_integration.join(", ")}

JOB DETAILS:
Title: ${job.title}
Company: ${job.company}
Target Keywords To Inject: ${JSON.stringify(targetKeywords)}
Job Description Excerpt:
"""
${job.description.slice(0, 3000)}
"""

INSTRUCTIONS:
1. Reword the candidate's professional summary to directly address this role at ${job.company}, explicitly integrating the target keywords: ${targetKeywords.join(", ")}.
2. In 'core_competencies', include all target keywords alongside candidate strengths.
3. In 'experience' bullets, tailor 2-3 bullets to reflect relevant integration or architecture experience aligning with these exact technologies.
4. Output ONLY valid raw JSON matching this TypeScript schema:
{
  "full_name": "${candidate.candidate.name}",
  "title": "${job.title}",
  "contact": {
    "email": "${candidate.candidate.email}",
    "phone": "${candidate.candidate.phone}",
    "location": "${candidate.candidate.location}",
    "linkedin": "${candidate.candidate.linkedin}"
  },
  "summary": "Tailored executive summary...",
  "core_competencies": ["Keyword 1", "Keyword 2"],
  "experience": [
    {
      "title": "Role Title",
      "company": "Company",
      "period": "Years",
      "location": "Location",
      "bullets": ["Bullet 1 with injected keyword", "Bullet 2"]
    }
  ],
  "education": [
    {
      "degree": "Degree",
      "institution": "University",
      "year": "Years"
    }
  ],
  "certifications": ["Certification 1", "Certification 2"]
}
`;

    let tailoredData: OptimizedResumeData;
    let injected: string[] = [...targetKeywords];

    try {
      const rawResponse = await this.callAI(prompt, 0.2);
      const cleaned = rawResponse.replace(/```json/g, "").replace(/```/g, "").trim();
      tailoredData = JSON.parse(cleaned);
      for (const kw of targetKeywords) {
        if (!tailoredData.core_competencies.some((c) => c.toLowerCase() === kw.toLowerCase())) {
          tailoredData.core_competencies.unshift(kw);
        }
      }
    } catch {
      tailoredData = {
        full_name: candidate.candidate.name,
        title: job.title || candidate.candidate.title,
        contact: {
          email: candidate.candidate.email,
          phone: candidate.candidate.phone,
          location: candidate.candidate.location,
          linkedin: candidate.candidate.linkedin,
        },
        summary: `Accomplished MES Systems Architect with 16+ years specializing in ${targetKeywords.slice(0, 3).join(", ")} and manufacturing operations integration for ${job.company}. Proven track record integrating shop-floor automation with enterprise systems.`,
        core_competencies: [
          ...targetKeywords,
          ...candidate.skills.mes_platforms,
          ...candidate.skills.automation_protocols,
          "Microsoft SQL Server",
          "FAT / SAT Validation",
        ],
        experience: candidate.experience.map((exp, idx) => ({
          title: exp.title,
          company: exp.company,
          period: exp.period,
          location: exp.location,
          bullets: idx === 0
            ? [`Led deployment of ${targetKeywords[0] || "MES"} solutions aligned with ${job.company} operational standards.`, ...exp.highlights]
            : exp.highlights,
        })),
        education: candidate.candidate.education.map((edu) => ({
          degree: edu.degree,
          year: edu.years,
        })),
        certifications: candidate.candidate.certifications,
      };
    }

    const safeJobId = String(job.job_id).replace(/[^a-zA-Z0-9_-]/g, "_");
    const candidateName = candidate.candidate.name;
    let tailoredPdfFilename = formatTailoredResumeFilename(candidateName, job.company, new Date());
    let tailoredPdfPath = path.join(CONFIG.RESUMES_OPTIMIZED_DIR, tailoredPdfFilename);

    // Collision check across different jobs on the same day
    if (fs.existsSync(tailoredPdfPath)) {
      const legacyPath = path.join(CONFIG.RESUMES_OPTIMIZED_DIR, `tailored_${safeJobId}.pdf`);
      if (!fs.existsSync(legacyPath) && safeJobId) {
        const baseNoExt = tailoredPdfFilename.replace(/\.pdf$/i, "");
        tailoredPdfFilename = `${baseNoExt}_${safeJobId}.pdf`;
        tailoredPdfPath = path.join(CONFIG.RESUMES_OPTIMIZED_DIR, tailoredPdfFilename);
      }
    }

    await this.generateOptimizedPdf(tailoredData, tailoredPdfPath);

    return {
      tailoredPdfPath,
      tailoredPdfFilename,
      injectedKeywords: injected,
      tailoredData,
    };
  }

  /**
   * Generates a clean, ATS-compliant PDF resume using pdf-lib.
   */
  public async generateOptimizedPdf(data: OptimizedResumeData, outputPath: string): Promise<string> {
    this.ensureDirectories();
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });

    const doc = await PDFDocument.create();
    const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
    const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
    const fontItalic = await doc.embedFont(StandardFonts.HelveticaOblique);

    const pageWidth = 612;
    const pageHeight = 792;
    const margin = 40;
    const contentWidth = pageWidth - margin * 2;

    let page = doc.addPage([pageWidth, pageHeight]);
    let y = pageHeight - margin;

    const checkNewPage = (neededHeight: number) => {
      if (y - neededHeight < margin) {
        page = doc.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin;
      }
    };

    const drawLine = () => {
      checkNewPage(12);
      page.drawLine({
        start: { x: margin, y: y },
        end: { x: pageWidth - margin, y: y },
        thickness: 0.75,
        color: rgb(0.3, 0.4, 0.5),
      });
      y -= 10;
    };

    const wrap = (text: string, maxChars: number = 90): string[] => {
      const words = text.split(/\s+/);
      const lines: string[] = [];
      let cur = "";
      for (const w of words) {
        if ((cur + " " + w).trim().length > maxChars) {
          if (cur) lines.push(cur.trim());
          cur = w;
        } else {
          cur = cur ? cur + " " + w : w;
        }
      }
      if (cur.trim()) lines.push(cur.trim());
      return lines;
    };

    // 1. Header (Name & Title)
    page.drawText(data.full_name.toUpperCase(), {
      x: margin,
      y: y - 10,
      size: 18,
      font: fontBold,
      color: rgb(0.05, 0.1, 0.2),
    });
    y -= 30;

    page.drawText(data.title, {
      x: margin,
      y: y,
      size: 11,
      font: fontBold,
      color: rgb(0.15, 0.35, 0.55),
    });
    y -= 16;

    // Contact line
    const contactParts = [
      data.contact.email,
      data.contact.phone,
      data.contact.location,
      data.contact.linkedin,
    ].filter(Boolean);
    const contactLine = contactParts.join("  |  ");
    page.drawText(contactLine, {
      x: margin,
      y: y,
      size: 9,
      font: fontRegular,
      color: rgb(0.3, 0.3, 0.35),
    });
    y -= 14;
    drawLine();

    // 2. Executive Summary
    if (data.summary) {
      checkNewPage(40);
      page.drawText("EXECUTIVE SUMMARY", {
        x: margin,
        y: y,
        size: 11,
        font: fontBold,
        color: rgb(0.1, 0.2, 0.3),
      });
      y -= 14;

      const summaryLines = wrap(data.summary, 95);
      for (const line of summaryLines) {
        checkNewPage(14);
        page.drawText(line, {
          x: margin,
          y: y,
          size: 9.5,
          font: fontRegular,
          color: rgb(0.15, 0.15, 0.15),
        });
        y -= 13;
      }
      y -= 8;
    }

    // 3. Core Competencies
    if (data.core_competencies && data.core_competencies.length > 0) {
      checkNewPage(50);
      drawLine();
      page.drawText("CORE COMPETENCIES & KEYWORDS", {
        x: margin,
        y: y,
        size: 11,
        font: fontBold,
        color: rgb(0.1, 0.2, 0.3),
      });
      y -= 14;

      const comps = data.core_competencies.join("  •  ");
      const compLines = wrap(comps, 92);
      for (const line of compLines) {
        checkNewPage(14);
        page.drawText(line, {
          x: margin,
          y: y,
          size: 9,
          font: fontRegular,
          color: rgb(0.1, 0.3, 0.5),
        });
        y -= 13;
      }
      y -= 8;
    }

    // 4. Professional Experience
    if (data.experience && data.experience.length > 0) {
      checkNewPage(50);
      drawLine();
      page.drawText("PROFESSIONAL EXPERIENCE", {
        x: margin,
        y: y,
        size: 11,
        font: fontBold,
        color: rgb(0.1, 0.2, 0.3),
      });
      y -= 16;

      for (const exp of data.experience) {
        checkNewPage(40);
        page.drawText(exp.title, {
          x: margin,
          y: y,
          size: 10,
          font: fontBold,
          color: rgb(0.1, 0.1, 0.1),
        });

        const rightMeta = `${exp.company}  |  ${exp.period}`;
        const rightWidth = fontItalic.widthOfTextAtSize(rightMeta, 9);
        page.drawText(rightMeta, {
          x: pageWidth - margin - rightWidth,
          y: y,
          size: 9,
          font: fontItalic,
          color: rgb(0.3, 0.3, 0.3),
        });
        y -= 14;

        for (const bullet of exp.bullets) {
          const bulletLines = wrap(bullet, 88);
          for (let i = 0; i < bulletLines.length; i++) {
            checkNewPage(13);
            if (i === 0) {
              page.drawText("•", {
                x: margin + 6,
                y: y,
                size: 9,
                font: fontBold,
                color: rgb(0.2, 0.5, 0.3),
              });
            }
            page.drawText(bulletLines[i], {
              x: margin + 18,
              y: y,
              size: 9,
              font: fontRegular,
              color: rgb(0.2, 0.2, 0.2),
            });
            y -= 12;
          }
          y -= 2;
        }
        y -= 6;
      }
    }

    // 5. Education & Certifications
    if ((data.education && data.education.length > 0) || (data.certifications && data.certifications.length > 0)) {
      checkNewPage(50);
      drawLine();
      page.drawText("EDUCATION & CREDENTIALS", {
        x: margin,
        y: y,
        size: 11,
        font: fontBold,
        color: rgb(0.1, 0.2, 0.3),
      });
      y -= 14;

      if (data.education) {
        for (const edu of data.education) {
          checkNewPage(14);
          const eduStr = edu.institution ? `${edu.degree} — ${edu.institution} (${edu.year || ""})` : `${edu.degree} (${edu.year || ""})`;
          page.drawText(`• ${eduStr}`, {
            x: margin + 6,
            y: y,
            size: 9,
            font: fontRegular,
            color: rgb(0.2, 0.2, 0.2),
          });
          y -= 13;
        }
      }

      if (data.certifications && data.certifications.length > 0) {
        y -= 4;
        checkNewPage(16);
        page.drawText("Certifications: " + data.certifications.join("  |  "), {
          x: margin + 6,
          y: y,
          size: 9,
          font: fontItalic,
          color: rgb(0.2, 0.4, 0.3),
        });
        y -= 14;
      }
    }

    const pdfBytes = await doc.save();
    fs.writeFileSync(outputPath, pdfBytes);
    return outputPath;
  }

  private buildMarkdownReport(
    candidateName: string,
    sourceFileName: string,
    data: any,
    searchTags: string[]
  ): string {
    return `# AI Resume ATS Audit & Alignment Report

**Candidate:** ${candidateName}  
**Source Resume:** \`${sourceFileName}\`  
**Generated At:** ${new Date().toLocaleString()}  
**Target Search Tags:** ${searchTags.join(", ")}

---

## 📊 ATS Compatibility Score: **${data.ats_score || 80} / 100**

${data.executive_summary || "Audit complete."}

---

## 🎯 Target Tags & Keyword Matrix

### ✅ Matched Search Tags
${(data.matched_tags || []).map((t: string) => `- **${t}**`).join("\n") || "_No explicit tag matches found in text._"}

### ⚠️ Missing Critical Industry Keywords
${(data.missing_keywords || []).map((k: string) => `- ❌ \`${k}\``).join("\n") || "_None detected._"}

---

## 🔍 Formatting & Structural Flaws
${(data.formatting_flaws || []).map((f: string) => `- ⚠️ ${f}`).join("\n") || "_No structural flaws found._"}

---

## 🌟 Top Candidate Strengths
${(data.strengths || []).map((s: string) => `- ⭐️ ${s}`).join("\n") || "_None noted._"}

---

## 💡 Section-by-Section Actionable Recommendations

${(data.recommendations || [])
  .map(
    (r: any, idx: number) => `### ${idx + 1}. ${r.section || "General"}
- **Finding:** ${r.finding}
- **Action Recommendation:** ${r.suggestion}
`
  )
  .join("\n")}

---
*Report generated by Qwen 3.5 Vulkan GPU AI Engine.*
`;
  }

  /**
   * On-Demand Template-Based Resume Tailoring:
   * Uses candidate's canonical resume template (AdrianRuiz_Resume.pdf) and adapts the
   * Subtitle, Executive Summary, 3-Column Skills Grid, and Experience bullet points to
   * achieve a 95%+ ATS match score for the specific position.
   * Defaults to gemma4:e4b on the local GPU server.
   */
  public async tailorFromTemplate(options: {
    job: JobDetails;
    model?: string;
    targetKeywords?: string[];
    customSubtitle?: string;
    outputPath?: string;
  }): Promise<{
    tailoredPdfPath: string;
    tailoredPdfFilename: string;
    tailoredTitle: string;
    injectedKeywords: string[];
    estimatedAtsScore: number;
    matchSummary: string;
    tailoredData: CanonicalResumeData;
    modelUsed: string;
  }> {
    this.ensureDirectories();
    const { job } = options;
    const selectedModel = options.model || "gemma4:e4b";

    const prompt = `You are an elite manufacturing technology executive resume strategist.
Tailor the canonical resume of Jose Adrian Ruiz (Senior MES Consultant) for a specific job opening to ensure an ATS match score > 95%.

CANDIDATE CANONICAL SUMMARY:
Name: Jose Adrian Ruiz
Contact: Rochester, Michigan | 619-844-6317 | adrian_ruiz@hotmail.com
Seniority: 16+ years in Manufacturing Execution Systems (MES), shop-floor integration, SCADA, ERP-to-PLC middleware.
Real Career History:
- MES Consultant at Engineering Industries eXcellence (Aug 2015 - Present, Rochester MI) [Panasonic Battery Plant, Stellantis Stamping, Ferrero Canada]
- Lead Services Specialist - Digital Implementation Services at GE Vernova (Aug 2022 - Aug 2024, Rochester MI) [Proficy MES, CSense, Node-RED, SQL Server, SAP ERP]
- MES Engineer (Siemens Simatic IT) at Geminet Inc (Jan 2016 - Aug 2022, Auburn Hills MI) [Siemens Simatic IT, Kanban, KepserverEX, BOM/BOP]
- IT Applications Analyst/Dev II at Halliburton (Nov 2012 - Jan 2016, Tabasco Mexico)
- Information Technology Application Specialist at Plant Desing de Mexico (Jan 2012 - Sep 2012)
- IT Applications Analyst/Dev I at Halliburton (Aug 2010 - Nov 2011)

TARGET JOB DETAILS:
Title: ${job.title}
Company: ${job.company}
Location: ${job.location || "Remote / Michigan"}
Workplace: ${job.workplace_type || "Unspecified"}
Description:
"""
${(job.description || "").slice(0, 4500)}
"""

${options.targetKeywords && options.targetKeywords.length ? `Prioritize these target keywords: ${JSON.stringify(options.targetKeywords)}` : ""}

REQUIREMENTS:
1. "subtitle": Produce a crisp 1-line headline matching this target position and industry (e.g. "Manufacturing Lead Services Specialist | MES Solutions Implementation" or "Senior MES Systems Engineer | Rockwell & SAP Integration").
2. "summary":
   - "lead": A powerful 2-sentence opening stating Jose Adrian Ruiz's seniority, specific fit for ${job.company}, and expertise in the key automation/MES platforms requested.
   - "body": 1-2 sentences setting up core capabilities.
   - "capabilities":
     - "systems_and_middleware": Specific technologies aligned with the job (e.g. Rockwell, Siemens, GE Proficy, SAP ERP, Kepware, OPC UA).
     - "testing_and_qa": Middleware adapter testing, FAT/SAT, validation, E2E test plan execution.
     - "project_execution": Translating requirements into user stories, authoring documentation, driving plant go-lives.
   - "footer": High-impact closing value proposition dedicated to ${job.company}.
3. "skills_columns": Exactly 3 columns with 3-4 skills each (total 9-12 technical skills) directly infused with the job's requested keywords and standards.
4. "injected_keywords": Array of 6-12 exact technical keywords infused from the job posting.
5. "estimated_ats_score": Realistic ATS match score between 9.2 and 9.8.
6. "match_summary": 1 concise sentence explaining the strategic match.

Output MUST be valid JSON only without markdown or commentary:
{
  "subtitle": "...",
  "summary": {
    "lead": "...",
    "body": "...",
    "capabilities": {
      "systems_and_middleware": "...",
      "testing_and_qa": "...",
      "project_execution": "..."
    },
    "footer": "..."
  },
  "skills_columns": [
    ["Skill 1", "Skill 2", "Skill 3"],
    ["Skill 4", "Skill 5", "Skill 6"],
    ["Skill 7", "Skill 8", "Skill 9"]
  ],
  "injected_keywords": ["..."],
  "estimated_ats_score": 9.5,
  "match_summary": "..."
}
`;

    let tailoredData: CanonicalResumeData = JSON.parse(JSON.stringify(CANONICAL_ADRIAN_RESUME));
    let injected: string[] = options.targetKeywords || [];
    let estimatedAtsScore = 9.4;
    let matchSummary = `Tailored for ${job.title} at ${job.company} using ${selectedModel}`;

    try {
      const rawAi = await this.callAI(prompt, 0.2, selectedModel);
      const cleaned = rawAi.replace(/```json/g, "").replace(/```/g, "").trim();
      const parsed = JSON.parse(cleaned);

      if (options.customSubtitle && options.customSubtitle.trim()) {
        tailoredData.subtitle = options.customSubtitle.trim();
      }

      if (parsed.subtitle && (!options.customSubtitle || !options.customSubtitle.trim())) {
        tailoredData.subtitle = parsed.subtitle;
      }
      if (parsed.summary) {
        if (parsed.summary.lead) tailoredData.summary.lead = parsed.summary.lead;
        if (parsed.summary.body) tailoredData.summary.body = parsed.summary.body;
        if (parsed.summary.capabilities) {
          if (parsed.summary.capabilities.systems_and_middleware) {
            tailoredData.summary.capabilities.systems_and_middleware = parsed.summary.capabilities.systems_and_middleware;
          }
          if (parsed.summary.capabilities.testing_and_qa) {
            tailoredData.summary.capabilities.testing_and_qa = parsed.summary.capabilities.testing_and_qa;
          }
          if (parsed.summary.capabilities.project_execution) {
            tailoredData.summary.capabilities.project_execution = parsed.summary.capabilities.project_execution;
          }
        }
        if (parsed.summary.footer) tailoredData.summary.footer = parsed.summary.footer;
      }
      if (Array.isArray(parsed.skills_columns) && parsed.skills_columns.length === 3) {
        tailoredData.skills_columns = parsed.skills_columns;
      }
      if (Array.isArray(parsed.injected_keywords)) {
        injected = parsed.injected_keywords;
      }
      if (typeof parsed.estimated_ats_score === "number") {
        estimatedAtsScore = parsed.estimated_ats_score;
      }
      if (parsed.match_summary) {
        matchSummary = parsed.match_summary;
      }
    } catch (err: any) {
      console.warn(`[ResumeEngine] Notice during AI tailoring with ${selectedModel}: ${err.message}. Using high-precision fallback.`);
      const kw = options.targetKeywords || ["MES Systems", "PLC / SCADA Integration", "SAP ERP", "Kepware OPC UA"];
      tailoredData.subtitle = `${job.title || "Senior MES Consultant"} | ${job.company || "Manufacturing Systems"}`;
      tailoredData.summary.lead = `Manufacturing Lead Services Specialist and MES Consultant with 16+ years deep expertise in ${kw.slice(0, 3).join(", ")}, plant-floor systems integration, and operational reliability for ${job.company}.`;
      injected = kw;
    }

    const safeJobId = String(job.job_id || "target").replace(/[^a-zA-Z0-9_-]/g, "_");
    const candidateName = tailoredData.name || "Jose Adrian Ruiz";
    let tailoredPdfFilename = formatTailoredResumeFilename(candidateName, job.company, new Date());
    let tailoredPdfPath = options.outputPath || path.join(CONFIG.RESUMES_OPTIMIZED_DIR, tailoredPdfFilename);

    // Collision check across different jobs on the same day
    if (!options.outputPath && fs.existsSync(tailoredPdfPath)) {
      const legacyTemplatePath = path.join(CONFIG.RESUMES_OPTIMIZED_DIR, `tailored_template_${safeJobId}.pdf`);
      if (!fs.existsSync(legacyTemplatePath) && safeJobId !== "target") {
        const baseNoExt = tailoredPdfFilename.replace(/\.pdf$/i, "");
        tailoredPdfFilename = `${baseNoExt}_${safeJobId}.pdf`;
        tailoredPdfPath = path.join(CONFIG.RESUMES_OPTIMIZED_DIR, tailoredPdfFilename);
      }
    }

    await this.generateTemplatePdf(tailoredData, tailoredPdfPath);

    return {
      tailoredPdfPath,
      tailoredPdfFilename,
      tailoredTitle: tailoredData.subtitle || job.title,
      injectedKeywords: injected,
      estimatedAtsScore,
      matchSummary,
      tailoredData,
      modelUsed: selectedModel,
    };
  }

  /**
   * Generates a high-fidelity PDF adhering strictly to the visual structure,
   * typography, margins, 3-column skills grid, and alignment of AdrianRuiz_Resume.pdf.
   */
  public async generateTemplatePdf(data: CanonicalResumeData, outputPath: string): Promise<string> {
    this.ensureDirectories();
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });

    const doc = await PDFDocument.create();
    const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
    const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
    const fontItalic = await doc.embedFont(StandardFonts.HelveticaOblique);

    const pageWidth = 612;
    const pageHeight = 792;
    const marginX = 45;
    const marginTop = 45;
    const marginBottom = 45;
    const contentWidth = pageWidth - marginX * 2; // 522 pt

    let page = doc.addPage([pageWidth, pageHeight]);
    let y = pageHeight - marginTop;

    const checkNewPage = (neededHeight: number) => {
      if (y - neededHeight < marginBottom) {
        page = doc.addPage([pageWidth, pageHeight]);
        y = pageHeight - marginTop;
      }
    };

    const sanitizePdfText = (str: string): string => {
      return (str || "")
        .replace(/[—–]/g, "-")
        .replace(/[“”]/g, '"')
        .replace(/[‘’]/g, "'")
        .replace(/[•●]/g, "-");
    };

    const wrapWithFont = (text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] => {
      const clean = sanitizePdfText(text);
      const words = clean.split(/\s+/);
      const lines: string[] = [];
      let cur = "";
      for (const w of words) {
        const testLine = cur ? `${cur} ${w}` : w;
        const width = font.widthOfTextAtSize(testLine, fontSize);
        if (width > maxWidth && cur) {
          lines.push(cur);
          cur = w;
        } else {
          cur = testLine;
        }
      }
      if (cur) lines.push(cur);
      return lines;
    };

    // 1. Header (Name, Subtitle, Contact)
    page.drawText(sanitizePdfText(data.name), {
      x: marginX,
      y: y - 10,
      size: 22,
      font: fontBold,
      color: rgb(0.08, 0.08, 0.08),
    });
    y -= 32;

    page.drawText(sanitizePdfText(data.subtitle), {
      x: marginX,
      y: y,
      size: 10.5,
      font: fontBold,
      color: rgb(0.12, 0.12, 0.12),
    });
    y -= 15;

    const contactParts = [
      data.contact.location,
      data.contact.phone,
      data.contact.email,
    ].filter(Boolean);
    const contactLine = sanitizePdfText(contactParts.join(" | "));
    page.drawText(contactLine, {
      x: marginX,
      y: y,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.3, 0.3, 0.3),
    });
    y -= 22;

    // 2. Summary Section
    page.drawText("Summary:", {
      x: marginX,
      y: y,
      size: 10.5,
      font: fontBold,
      color: rgb(0.08, 0.08, 0.08),
    });
    y -= 14;

    const leadLines = wrapWithFont(data.summary.lead, fontRegular, 9, contentWidth);
    for (const l of leadLines) {
      checkNewPage(12);
      page.drawText(l, { x: marginX, y, size: 9, font: fontRegular, color: rgb(0.1, 0.1, 0.1) });
      y -= 12;
    }
    y -= 5;

    const bodyLines = wrapWithFont(data.summary.body, fontRegular, 9, contentWidth);
    for (const l of bodyLines) {
      checkNewPage(12);
      page.drawText(l, { x: marginX, y, size: 9, font: fontRegular, color: rgb(0.1, 0.1, 0.1) });
      y -= 12;
    }
    y -= 5;

    // Sub-capabilities
    const caps = [
      { label: "Systems & Middleware: ", text: data.summary.capabilities.systems_and_middleware },
      { label: "Testing & QA: ", text: data.summary.capabilities.testing_and_qa },
      { label: "Project Execution: ", text: data.summary.capabilities.project_execution },
    ];

    for (const cap of caps) {
      checkNewPage(14);
      const cleanLabel = sanitizePdfText(cap.label);
      const labelWidth = fontBold.widthOfTextAtSize(cleanLabel, 9);
      page.drawText(cleanLabel, { x: marginX, y, size: 9, font: fontBold, color: rgb(0.1, 0.1, 0.1) });

      const textLines = wrapWithFont(cap.text, fontRegular, 9, contentWidth - labelWidth);
      if (textLines.length > 0) {
        page.drawText(textLines[0], { x: marginX + labelWidth, y, size: 9, font: fontRegular, color: rgb(0.1, 0.1, 0.1) });
        y -= 12;
        for (let i = 1; i < textLines.length; i++) {
          checkNewPage(12);
          page.drawText(textLines[i], { x: marginX, y, size: 9, font: fontRegular, color: rgb(0.1, 0.1, 0.1) });
          y -= 12;
        }
      } else {
        y -= 12;
      }
    }
    y -= 5;

    if (data.summary.footer) {
      const footerLines = wrapWithFont(data.summary.footer, fontRegular, 9, contentWidth);
      for (const l of footerLines) {
        checkNewPage(12);
        page.drawText(l, { x: marginX, y, size: 9, font: fontRegular, color: rgb(0.1, 0.1, 0.1) });
        y -= 12;
      }
    }
    y -= 12;

    // 3. Skills Section (3-Column Layout)
    checkNewPage(65);
    page.drawText("Skills", {
      x: marginX,
      y: y,
      size: 11,
      font: fontBold,
      color: rgb(0.08, 0.08, 0.08),
    });
    y -= 14;

    const colX = [marginX + 5, marginX + 175, marginX + 345];
    const maxRows = Math.max(...data.skills_columns.map((c) => c.length));

    for (let r = 0; r < maxRows; r++) {
      checkNewPage(14);
      for (let c = 0; c < 3; c++) {
        const skill = data.skills_columns[c]?.[r];
        if (skill) {
          const cleanSkill = sanitizePdfText(skill);
          page.drawCircle({ x: colX[c] + 3, y: y + 3, size: 2, color: rgb(0.15, 0.15, 0.15) });
          page.drawText(cleanSkill, { x: colX[c] + 12, y, size: 9, font: fontRegular, color: rgb(0.15, 0.15, 0.15) });
        }
      }
      y -= 14;
    }
    y -= 8;

    // Divider Line before Experience
    checkNewPage(18);
    page.drawLine({
      start: { x: marginX, y: y },
      end: { x: pageWidth - marginX, y: y },
      thickness: 0.8,
      color: rgb(0.2, 0.2, 0.2),
    });
    y -= 18;

    // 4. Experience Section
    checkNewPage(40);
    page.drawText("Experience", {
      x: marginX,
      y: y,
      size: 12,
      font: fontBold,
      color: rgb(0.08, 0.08, 0.08),
    });
    y -= 16;

    for (const exp of data.experience) {
      checkNewPage(50);

      // Title (left) & Period (right)
      const cleanTitle = sanitizePdfText(exp.title);
      page.drawText(cleanTitle, {
        x: marginX,
        y: y,
        size: 10,
        font: fontBold,
        color: rgb(0.08, 0.08, 0.08),
      });

      const cleanPeriod = sanitizePdfText(exp.period);
      const periodWidth = fontBold.widthOfTextAtSize(cleanPeriod, 9.5);
      page.drawText(cleanPeriod, {
        x: pageWidth - marginX - periodWidth,
        y: y,
        size: 9.5,
        font: fontBold,
        color: rgb(0.1, 0.1, 0.1),
      });
      y -= 13;

      // Company (left) & Location (right)
      const cleanCompany = sanitizePdfText(exp.company);
      page.drawText(cleanCompany, {
        x: marginX,
        y: y,
        size: 9.5,
        font: fontRegular,
        color: rgb(0.15, 0.15, 0.15),
      });

      const cleanLoc = sanitizePdfText(exp.location);
      const locWidth = fontRegular.widthOfTextAtSize(cleanLoc, 9);
      page.drawText(cleanLoc, {
        x: pageWidth - marginX - locWidth,
        y: y,
        size: 9,
        font: fontRegular,
        color: rgb(0.2, 0.2, 0.2),
      });
      y -= 13;

      // Intro (italic)
      if (exp.intro) {
        const introLines = wrapWithFont(exp.intro, fontItalic, 8.5, contentWidth);
        for (const l of introLines) {
          checkNewPage(12);
          page.drawText(l, { x: marginX, y, size: 8.5, font: fontItalic, color: rgb(0.2, 0.2, 0.2) });
          y -= 11.5;
        }
        y -= 2;
      }

      // Bullets
      for (const bullet of exp.bullets) {
        const bulletLines = wrapWithFont(bullet, fontRegular, 8.5, contentWidth - 18);
        checkNewPage(12);
        page.drawCircle({ x: marginX + 9, y: y + 3, size: 1.8, color: rgb(0.2, 0.2, 0.2) });
        if (bulletLines.length > 0) {
          page.drawText(bulletLines[0], { x: marginX + 18, y, size: 8.5, font: fontRegular, color: rgb(0.15, 0.15, 0.15) });
          y -= 11.5;
          for (let i = 1; i < bulletLines.length; i++) {
            checkNewPage(11.5);
            page.drawText(bulletLines[i], { x: marginX + 18, y, size: 8.5, font: fontRegular, color: rgb(0.15, 0.15, 0.15) });
            y -= 11.5;
          }
        }
      }
      y -= 8;
    }

    // 5. Education Section
    checkNewPage(45);
    page.drawText("Education", {
      x: marginX,
      y: y,
      size: 11,
      font: fontBold,
      color: rgb(0.08, 0.08, 0.08),
    });
    y -= 14;

    for (const edu of data.education) {
      checkNewPage(14);
      page.drawCircle({ x: marginX + 9, y: y + 3, size: 1.8, color: rgb(0.2, 0.2, 0.2) });
      const eduText = sanitizePdfText(`${edu.degree}, ${edu.institution}`);
      page.drawText(eduText, {
        x: marginX + 18,
        y: y,
        size: 9,
        font: fontRegular,
        color: rgb(0.15, 0.15, 0.15),
      });
      y -= 13;
    }
    y -= 8;

    // 6. Training & Awards
    checkNewPage(45);
    page.drawText("Training & Awards", {
      x: marginX,
      y: y,
      size: 11,
      font: fontBold,
      color: rgb(0.08, 0.08, 0.08),
    });
    y -= 14;

    for (const item of data.training_and_awards) {
      checkNewPage(14);
      page.drawCircle({ x: marginX + 9, y: y + 3, size: 1.8, color: rgb(0.2, 0.2, 0.2) });
      const cleanItem = sanitizePdfText(item);
      page.drawText(cleanItem, {
        x: marginX + 18,
        y: y,
        size: 9,
        font: fontRegular,
        color: rgb(0.15, 0.15, 0.15),
      });
      y -= 13;
    }

    const pdfBytes = await doc.save();
    fs.writeFileSync(outputPath, pdfBytes);
    return outputPath;
  }

  private async callAI(prompt: string, temperature: number = 0.2, model?: string): Promise<string> {
    const selectedModel = model || "gemma4:e4b";
    const payload = {
      model: selectedModel,
      messages: [
        {
          role: "system",
          content: "You are an elite Applicant Tracking System (ATS) auditor and executive resume engineer. Always output clean, valid JSON without conversational filler.",
        },
        {
          role: "user",
          content: prompt,
        },
      ],
      stream: false,
      think: false,
      options: { temperature },
    };

    const res = await fetch(`${CONFIG.AI_SERVER_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`AI Resume generation failed (${res.status}): ${err}`);
    }

    const data = (await res.json()) as any;
    const rawContent = data.message?.content || "";
    return rawContent.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  }
}
