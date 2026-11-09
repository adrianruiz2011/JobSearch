import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG, ROOT_DIR } from "../config.js";
import { AIService } from "../services/ai.js";
import { LinkedInMcpClient } from "../services/linkedin.js";
import { TrackerService } from "../services/tracker.js";
import { getCandidateProfile } from "../services/profile.js";
import { SprintOrchestrator } from "../agent/orchestrator.js";
import { getActiveUserProfile, loadMultiUserConfig, setActiveProfile, updateUserProfile, addTagsToProfile } from "../configLoader.js";
import { extractResumeText } from "../services/resumeParser.js";
import { ResumeEngine } from "../services/resumeEngine.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

const aiService = new AIService();
const resumeEngine = new ResumeEngine(aiService);
const trackerService = new TrackerService();
const linkedinClient = new LinkedInMcpClient();
const orchestrator = new SprintOrchestrator(aiService, linkedinClient, trackerService);

// Serve static frontend files (check dist/ui/public and src/ui/public)
let publicDir = path.resolve(__dirname, "public");
if (!fs.existsSync(publicDir)) {
  publicDir = path.resolve(ROOT_DIR, "src/ui/public");
}
app.use(express.static(publicDir));

// System Status API
app.get("/api/status", async (req, res) => {
  const aiHealth = await aiService.checkHealth();
  let linkedinSession = { setup: "unknown", profile: false, cookies: false };
  try {
    linkedinSession = await linkedinClient.getSessionStatus();
  } catch (err: any) {
    linkedinSession = { setup: "error", error: err.message } as any;
  }

  const trackerData = trackerService.getData();
  const profile = getCandidateProfile();
  let activeProfileInfo: any = null;
  try {
    activeProfileInfo = getActiveUserProfile();
  } catch (err: any) {
    activeProfileInfo = { error: err.message };
  }

  res.json({
    ai: {
      url: CONFIG.AI_SERVER_URL,
      model: aiService.getModel(),
      status: aiHealth.status,
      responseTimeMs: aiHealth.responseTimeMs,
      hardware: "AMD BC-250 APU (Vulkan GPU 100%)",
    },
    linkedin: linkedinSession,
    tracker: trackerData.stats,
    candidate: {
      name: profile.candidate.name,
      title: profile.candidate.title,
      location: profile.candidate.location,
      daily_limit: profile.work_preferences.daily_application_limit,
    },
    active_profile: activeProfileInfo,
    sprint: orchestrator.getProgress(),
  });
});

// Profiles API - List and switch active profiles
app.get("/api/profiles", (req, res) => {
  try {
    const config = loadMultiUserConfig();
    res.json({
      active_profile: config.active_profile,
      profiles: Object.keys(config.profiles).map((key) => {
        const p = config.profiles[key];
        return {
          key,
          name: p.user_metadata?.full_name || key,
          email: p.user_metadata?.email,
          tags: p.job_search_tags || [],
          resume_path: p.resume_path,
        };
      }),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/profiles/switch", (req, res) => {
  try {
    const { profile_key } = req.body;
    if (!profile_key) {
      return res.status(400).json({ error: "Missing profile_key in request body." });
    }
    const updated = setActiveProfile(profile_key);
    res.json({
      success: true,
      active_profile: updated.active_profile,
      message: `Active profile switched to ${updated.active_profile}`,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Profile update API - configure preferences, tags, metadata
app.post("/api/profiles/:key/update", (req, res) => {
  try {
    const { key } = req.params;
    const updates = req.body;
    const updated = updateUserProfile(key, updates);
    res.json({
      success: true,
      active_profile: updated.active_profile,
      profile: updated.profiles[key],
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Add search tags to profile API
app.post("/api/profiles/:key/tags/add", (req, res) => {
  try {
    const { key } = req.params;
    let { tags, tag } = req.body;
    if (tag && !tags) {
      tags = [tag];
    }
    if (!Array.isArray(tags) || tags.length === 0) {
      return res.status(400).json({ error: "Missing or invalid 'tags' array in request body." });
    }
    const result = addTagsToProfile(key, tags);
    res.json({
      success: true,
      profile_key: key,
      added_count: result.added_count,
      added_tags: result.added_tags,
      job_search_tags: result.updated_tags,
      message: `Successfully added ${result.added_count} tag(s) to ${key}.`,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// AI Models API - list available models on Ollama server
app.get("/api/ai/models", async (req, res) => {
  try {
    const models = await aiService.getAvailableModels();
    res.json({
      current: aiService.getModel(),
      models,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// AI Model switch API - select active model
app.post("/api/ai/model", (req, res) => {
  try {
    const { model } = req.body;
    if (!model || typeof model !== "string") {
      return res.status(400).json({ error: "Missing or invalid 'model' string in request body." });
    }
    aiService.setModel(model.trim());
    console.log(`[AI Model Switch] Active model updated to: ${model.trim()}`);
    res.json({
      success: true,
      model: aiService.getModel(),
      message: `AI model successfully switched to ${aiService.getModel()}`,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Resume Management API - list, upload, and preview attachments
app.get("/api/resumes", (req, res) => {
  try {
    if (!fs.existsSync(CONFIG.RESUMES_DIR)) {
      fs.mkdirSync(CONFIG.RESUMES_DIR, { recursive: true });
    }
    const files = fs.readdirSync(CONFIG.RESUMES_DIR);
    const resumes = files
      .filter((f) => f.toLowerCase().endsWith(".pdf"))
      .map((f) => {
        const full = path.join(CONFIG.RESUMES_DIR, f);
        const stat = fs.statSync(full);
        return {
          filename: f,
          path: `./assets/resumes/${f}`,
          size_bytes: stat.size,
          size_kb: (stat.size / 1024).toFixed(1),
          modified_at: stat.mtime.toISOString(),
        };
      });
    res.json({ resumes });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/resumes/upload", (req, res) => {
  try {
    const { filename, dataBase64, profileKey } = req.body;
    if (!filename || !dataBase64) {
      return res.status(400).json({ error: "Missing filename or dataBase64 in request body." });
    }

    if (!fs.existsSync(CONFIG.RESUMES_DIR)) {
      fs.mkdirSync(CONFIG.RESUMES_DIR, { recursive: true });
    }

    let cleanName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, "_");
    if (!cleanName.toLowerCase().endsWith(".pdf")) {
      cleanName += ".pdf";
    }

    const base64Clean = dataBase64.replace(/^data:application\/pdf;base64,/, "").replace(/^data:[^;]+;base64,/, "");
    const buffer = Buffer.from(base64Clean, "base64");

    const targetPath = path.join(CONFIG.RESUMES_DIR, cleanName);
    fs.writeFileSync(targetPath, buffer);

    const relativePath = `./assets/resumes/${cleanName}`;

    if (profileKey) {
      try {
        updateUserProfile(profileKey, { resume_path: relativePath });
      } catch (e: any) {
        console.warn(`[ResumeUpload] Warning updating profile ${profileKey}:`, e.message);
      }
    }

    res.json({
      success: true,
      filename: cleanName,
      path: relativePath,
      size_bytes: buffer.length,
      size_kb: (buffer.length / 1024).toFixed(1),
      message: `Resume "${cleanName}" attached successfully.`,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/resumes/download/:filename", (req, res) => {
  try {
    const safeName = path.basename(req.params.filename);
    const fullPath = path.join(CONFIG.RESUMES_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).send("Resume file not found.");
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${safeName}"`);
    fs.createReadStream(fullPath).pipe(res);
  } catch (err: any) {
    res.status(500).send("Error reading file: " + err.message);
  }
});

// AI Resume Review & Auto-Update Engine (FR-AI-01, FR-AI-02, FR-AI-03, FR-AI-04)
app.post("/api/resumes/process", async (req, res) => {
  try {
    const { profileKey, resumePath, mode, targetJobDesc } = req.body;

    const activeUser = getActiveUserProfile(profileKey);
    const candidate = getCandidateProfile();

    const targetRelPath = resumePath || activeUser.resume_path;
    const resolvedPath = path.isAbsolute(targetRelPath)
      ? targetRelPath
      : path.resolve(ROOT_DIR, targetRelPath);

    if (!fs.existsSync(resolvedPath)) {
      return res.status(404).json({
        error: `Resume file not found at: ${targetRelPath}. Please ensure the file is uploaded.`,
      });
    }

    // FR-AI-01: Document Parsing (PDF / DOCX)
    const extracted = await extractResumeText(resolvedPath);

    // FR-AI-03: Execution Mode Handling ("recommend" vs "autoupdate")
    const effectiveMode: "recommend" | "autoupdate" =
      mode || activeUser.preferences?.ai_mode || activeUser.ai_mode || "recommend";

    const searchTags = activeUser.job_search_tags || candidate.search_criteria.keywords;

    if (effectiveMode === "autoupdate") {
      // Mode B: Auto-Update (rewrite & compile fresh ATS PDF in assets/resumes/optimized/)
      const result = await resumeEngine.autoUpdateResume(
        extracted.text,
        searchTags,
        candidate,
        targetJobDesc,
        extracted.filename
      );

      res.json({
        success: true,
        mode: "autoupdate",
        report: result.report,
        optimized_file_path: result.report.optimized_file_path,
        optimized_filename: path.basename(result.outputPdfPath),
        word_count: extracted.wordCount,
        format: extracted.format,
      });
    } else {
      // Mode A: Review & Recommend (generate ATS gap report)
      const report = await resumeEngine.reviewResume(
        extracted.text,
        searchTags,
        candidate,
        targetJobDesc,
        extracted.filename
      );

      res.json({
        success: true,
        mode: "recommend",
        report,
        word_count: extracted.wordCount,
        format: extracted.format,
      });
    }
  } catch (err: any) {
    console.error("[ResumeProcess Error]", err);
    res.status(500).json({ error: err.message });
  }
});

// Serve optimized PDF artifacts (FR-AI-04)
app.get("/api/resumes/optimized/:filename", (req, res) => {
  try {
    const safeName = path.basename(req.params.filename);
    const fullPath = path.join(CONFIG.RESUMES_OPTIMIZED_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).send("Optimized resume file not found.");
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${safeName}"`);
    fs.createReadStream(fullPath).pipe(res);
  } catch (err: any) {
    res.status(500).send("Error reading optimized resume: " + err.message);
  }
});

// Serve generated markdown reports (FR-AI-04)
app.get("/api/resumes/reports/:filename", (req, res) => {
  try {
    const safeName = path.basename(req.params.filename);
    const fullPath = path.join(CONFIG.RESUMES_REPORTS_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).send("Report not found.");
    }
    const content = fs.readFileSync(fullPath, "utf-8");
    res.setHeader("Content-Type", "text/markdown");
    res.send(content);
  } catch (err: any) {
    res.status(500).send("Error reading report: " + err.message);
  }
});

// Profile API
app.get("/api/profile", (req, res) => {
  try {
    const profile = getCandidateProfile();
    res.json(profile);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Jobs list API
app.get("/api/jobs", (req, res) => {
  try {
    const { status, minScore } = req.query;
    const data = trackerService.getData();
    let jobs = data.jobs;

    if (status && status !== "ALL") {
      jobs = jobs.filter((j) => j.status === status);
    }

    if (minScore) {
      const min = parseFloat(minScore as string);
      jobs = jobs.filter((j) => (j.evaluation?.score || 0) >= min);
    }

    res.json({
      stats: data.stats,
      jobs,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Mark job applied API
app.post("/api/jobs/:id/apply", (req, res) => {
  try {
    const { id } = req.params;
    const { notes } = req.body;
    const success = trackerService.markApplied(id, notes);
    res.json({ success, id });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Mark job skipped API
app.post("/api/jobs/:id/skip", (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    const success = trackerService.markSkipped(id, reason);
    res.json({ success, id });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Toggle job favorite status API
app.post("/api/jobs/:id/favorite", (req, res) => {
  try {
    const { id } = req.params;
    const result = trackerService.toggleFavorite(id);
    if (!result.success) {
      return res.status(404).json({ error: "Job not found" });
    }
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Clear matched jobs API
app.post("/api/jobs/clear-matched", (req, res) => {
  try {
    const result = trackerService.clearMatchedJobs();
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Clear all jobs API
app.post("/api/jobs/clear-all", (req, res) => {
  try {
    const result = trackerService.clearAllJobs();
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Sprint control APIs
app.post("/api/sprint/start", async (req, res) => {
  try {
    const { keywords, locations, maxJobs, timeframeDays, clearLogs } = req.body || {};
    const parsedTimeframe = timeframeDays ? parseInt(String(timeframeDays), 10) : 7;
    const progress = await orchestrator.startSprint({
      keywords,
      locations,
      maxJobs,
      timeframeDays: parsedTimeframe,
      clearLogs: clearLogs !== false,
    });
    res.json({ success: true, sprint: progress });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/sprint/clear-logs", (req, res) => {
  try {
    orchestrator.clearLogs();
    res.json({ success: true, message: "Sprint logs cleared" });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/sprint/stop", (req, res) => {
  orchestrator.stopSprint();
  res.json({ success: true, sprint: orchestrator.getProgress() });
});

app.get("/api/sprint/progress", (req, res) => {
  res.json(orchestrator.getProgress());
});

// Post-Sprint Missing Tag Analytics API (FR-TH-03)
app.get("/api/sprint/analytics", (req, res) => {
  try {
    const analytics = orchestrator.getMissingTagAnalytics();
    res.json({ success: true, analytics });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Pipeline Conversion Funnel API
app.get("/api/pipeline/conversion", (req, res) => {
  try {
    const funnel = orchestrator.getConversionFunnel();
    res.json({ success: true, funnel });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Recruiter InMail Triage & Sentiment Scoring API
app.post("/api/recruiter/triage", async (req, res) => {
  try {
    const { message } = req.body || {};
    if (!message || typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ error: "Message text is required" });
    }
    const profile = getCandidateProfile();
    let activeUser = null;
    try {
      activeUser = getActiveUserProfile();
    } catch {}

    const triage = await aiService.triageRecruiterMessage(message, profile, activeUser?.preferences);
    res.json({ success: true, triage });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Record recruiter reply / outreach interaction
app.post("/api/jobs/:id/recruiter-reply", (req, res) => {
  try {
    const { id } = req.params;
    const { notes } = req.body || {};
    const data = trackerService.getData();
    const job = data.jobs.find((j) => j.job_id === id);
    if (!job) {
      return res.status(404).json({ error: "Job not found" });
    }
    job.recruiter_reply_received = true;
    if (notes) job.notes = (job.notes ? job.notes + " | " : "") + notes;
    trackerService.saveData(data);
    res.json({ success: true, id, recruiter_reply_received: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Manual test scoring API
app.post("/api/test/score", async (req, res) => {
  try {
    const { title, company, location, workplace_type, description } = req.body;
    const profile = getCandidateProfile();
    const evaluation = await aiService.evaluateJob(
      {
        job_id: "test-" + Date.now(),
        title: title || "Senior MES Consultant",
        company: company || "Test Company",
        location: location || "Detroit, MI",
        workplace_type: workplace_type || "Hybrid",
        description: description || "",
      },
      profile
    );

    let tailored = null;
    if (evaluation.status === "SUITABLE") {
      tailored = await aiService.tailorApplication(
        {
          job_id: "test-" + Date.now(),
          title: title || "Senior MES Consultant",
          company: company || "Test Company",
          location: location || "Detroit, MI",
          description: description || "",
        },
        profile,
        evaluation
      );
    }

    res.json({ evaluation, tailored });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Fallback to index.html for SPA (Express 5 compatible)
app.use((req, res) => {
  res.sendFile(path.resolve(publicDir, "index.html"));
});

const PORT = CONFIG.PORT;
const HOST = CONFIG.HOST;

app.listen(PORT, HOST, () => {
  console.log(`=======================================================`);
  console.log(`🚀 JobSearch Web UI running at http://${HOST}:${PORT}`);
  console.log(`🧠 AI Inference Server: ${CONFIG.AI_SERVER_URL} (${CONFIG.AI_MODEL})`);
  console.log(`📁 Master Profile: ${CONFIG.PROFILE_PATH}`);
  console.log(`=======================================================`);
});
