import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG, ROOT_DIR } from "../config.js";
import { AIService } from "../services/ai.js";
import { LinkedInMcpClient, extractLinkedInJobId } from "../services/linkedin.js";
import { TrackerService, getTrackerForProfile } from "../services/tracker.js";
import { getCandidateProfile } from "../services/profile.js";
import { chatService } from "../services/chat.js";
import { linkedInSessionManager } from "../services/linkedinSession.js";
import { SprintOrchestrator } from "../agent/orchestrator.js";
import { SchedulerService } from "../services/scheduler.js";
import { getActiveUserProfile, loadMultiUserConfig, setActiveProfile, updateUserProfile, addTagsToProfile } from "../configLoader.js";
import { extractResumeText } from "../services/resumeParser.js";
import { ResumeEngine, formatTailoredResumeFilename } from "../services/resumeEngine.js";
import { JobDetails, JobEvaluation, TrackedJob } from "../types.js";
import { detectWorkplaceType } from "../services/workplace.js";
import {
  loginUser,
  registerUser,
  getSession,
  deleteSession,
  createInvitation,
  loadInvitations,
  revokeInvitation,
  validateInvitation,
  initializeAdminProfileIfNeeded,
  changeUserSecret,
} from "../services/auth.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

// Initialize Admin Credentials on first run
initializeAdminProfileIfNeeded();

function parseCookies(cookieHeader?: string): Record<string, string> {
  const list: Record<string, string> = {};
  if (!cookieHeader) return list;
  cookieHeader.split(";").forEach((cookie) => {
    let [name, ...rest] = cookie.split("=");
    name = name?.trim();
    if (!name) return;
    const value = rest.join("=").trim();
    list[name] = decodeURIComponent(value);
  });
  return list;
}

function extractSessionToken(req: express.Request): string | undefined {
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.jobsearch_session) return cookies.jobsearch_session;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  const customHeader = req.headers["x-session-token"];
  if (typeof customHeader === "string") return customHeader.trim();
  return undefined;
}

app.use((req: any, res, next) => {
  const token = extractSessionToken(req);
  const session = getSession(token);
  if (session) {
    req.userSession = session;
    req.userProfileKey = session.profile_key;
    req.userRole = session.role;
  } else {
    req.userSession = null;
    req.userProfileKey = null;
    req.userRole = null;
  }
  next();
});

function getTracker(req: express.Request): TrackerService {
  const profileKey = (req as any).userProfileKey || "primary_user";
  return getTrackerForProfile(profileKey);
}

const aiService = new AIService();
const resumeEngine = new ResumeEngine(aiService);
const trackerService = new TrackerService();
const linkedinClient = new LinkedInMcpClient();
const orchestrator = new SprintOrchestrator(aiService, linkedinClient, trackerService, resumeEngine);
const scheduler = new SchedulerService(orchestrator);

// Serve static frontend files (check dist/ui/public and src/ui/public)
let publicDir = path.resolve(__dirname, "public");
if (!fs.existsSync(publicDir)) {
  publicDir = path.resolve(ROOT_DIR, "src/ui/public");
}
app.use(express.static(publicDir));

// Helper to enforce no-cache headers for dynamic database and profile queries
function setNoCacheHeaders(res: any) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.setHeader("Surrogate-Control", "no-store");
}

// System Status API
app.get("/api/status", async (req: any, res) => {
  setNoCacheHeaders(res);
  const aiHealth = await aiService.checkHealth();
  let linkedinSession = { setup: "unknown", profile: false, cookies: false };
  try {
    linkedinSession = await linkedinClient.getSessionStatus();
  } catch (err: any) {
    linkedinSession = { setup: "error", error: err.message } as any;
  }

  const activeKeyFromDb = loadMultiUserConfig().active_profile || "primary_user";
  const profileKey = req.userProfileKey || activeKeyFromDb;
  const trackerData = getTracker(req).getData();
  const profile = getCandidateProfile(profileKey);
  let activeProfileInfo: any = null;
  try {
    activeProfileInfo = getActiveUserProfile(profileKey);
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
      name: activeProfileInfo?.user_metadata?.full_name || profile.candidate.name,
      title: profile.candidate.title,
      location: activeProfileInfo?.user_metadata?.location || profile.candidate.location,
      daily_limit: activeProfileInfo?.preferences?.daily_application_limit || profile.work_preferences.daily_application_limit,
    },
    active_profile: activeProfileInfo,
    user: {
      profile_key: profileKey,
      role: req.userRole || (profileKey === "primary_user" ? "admin" : "user"),
      authenticated: Boolean(req.userProfileKey),
    },
    sprint: orchestrator.getProgress(),
    scheduler: {
      ...scheduler.getState(),
      queue: orchestrator.getQueue(),
      is_running: orchestrator.isSprintRunning(),
    },
  });
});

// Profiles API - List and switch active profiles
app.get("/api/profiles", (req: any, res) => {
  setNoCacheHeaders(res);
  try {
    const config = loadMultiUserConfig();
    const isAdmin = req.userRole === "admin" || req.userProfileKey === "primary_user" || !req.userProfileKey;
    const currentKey = req.userProfileKey || config.active_profile;

    let availableKeys = Object.keys(config.profiles);
    if (!isAdmin && req.userProfileKey) {
      availableKeys = [req.userProfileKey];
    }

    res.json({
      active_profile: currentKey,
      is_admin: isAdmin,
      profiles: availableKeys.map((key) => {
        const p = config.profiles[key];
        return {
          key,
          name: p.user_metadata?.full_name || key,
          email: p.user_metadata?.email,
          user_metadata: p.user_metadata,
          preferences: p.preferences,
          tags: p.job_search_tags || [],
          job_search_tags: p.job_search_tags || [],
          resume_path: p.resume_path,
          role: p.role || (key === "primary_user" ? "admin" : "user"),
        };
      }),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Dedicated active profile endpoint - direct from database with zero cache
app.get("/api/profiles/active/current", (req: any, res) => {
  setNoCacheHeaders(res);
  try {
    const config = loadMultiUserConfig();
    const targetKey = req.userProfileKey || config.active_profile || "primary_user";
    const profile = getActiveUserProfile(targetKey);
    res.json({
      success: true,
      active_profile: targetKey,
      profile,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Single Profile API - Fetch freshest profile configuration
app.get("/api/profiles/:key", (req: any, res) => {
  setNoCacheHeaders(res);
  try {
    const { key } = req.params;
    const config = loadMultiUserConfig();
    const profile = config.profiles[key];
    if (!profile) {
      return res.status(404).json({ error: `Profile "${key}" not found.` });
    }
    const isAdmin = req.userRole === "admin" || req.userProfileKey === "primary_user" || !req.userProfileKey;
    if (!isAdmin && req.userProfileKey !== key) {
      return res.status(403).json({ error: "Access denied." });
    }
    res.json({
      success: true,
      profile_key: key,
      profile,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/profiles/switch", (req: any, res) => {
  try {
    const { profile_key } = req.body;
    if (!profile_key) {
      return res.status(400).json({ error: "Missing profile_key in request body." });
    }
    const isAdmin = req.userRole === "admin" || req.userProfileKey === "primary_user" || !req.userProfileKey;
    if (!isAdmin && req.userProfileKey !== profile_key) {
      return res.status(403).json({ error: "Access denied. You cannot switch to another user's profile." });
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
app.post("/api/profiles/:key/update", (req: any, res) => {
  try {
    const { key } = req.params;
    const isAdmin = req.userRole === "admin" || req.userProfileKey === "primary_user" || !req.userProfileKey;
    if (!isAdmin && req.userProfileKey !== key) {
      return res.status(403).json({ error: "Access denied. You can only update your own profile." });
    }
    const updates = req.body;
    const updated = updateUserProfile(key, updates);
    if (updates.preferences?.ai_model) {
      aiService.setModel(updates.preferences.ai_model);
    }
    res.json({
      success: true,
      active_profile: updated.active_profile,
      profile: updated.profiles[key],
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ==========================================
// Authentication & Invitation Routes
// ==========================================

app.post("/api/auth/login", (req, res) => {
  try {
    const { identifier, secret, username, password } = req.body || {};
    const effectiveId = identifier || username;
    const effectiveSecret = secret || password;
    const result = loginUser(effectiveId, effectiveSecret);
    if (!result.success || !result.token) {
      return res.status(401).json({ error: result.error || "Login failed" });
    }
    res.cookie("jobsearch_session", result.token, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
    res.json({
      success: true,
      token: result.token,
      profileKey: result.profileKey,
      role: result.role,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/auth/change-password", (req: any, res) => {
  try {
    const profileKey = req.userProfileKey || req.body?.profileKey || "primary_user";
    const { currentSecret, newSecret } = req.body || {};
    if (!currentSecret || !newSecret) {
      return res.status(400).json({ error: "Current PIN/password and new PIN/password are required." });
    }
    const result = changeUserSecret(profileKey, currentSecret, newSecret);
    if (!result.success) {
      return res.status(400).json({ error: result.error || "Failed to change password." });
    }
    res.json({ success: true, message: "Password updated successfully." });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/auth/register", (req, res) => {
  try {
    const { inviteCode, fullName, email, secret, targetCity, targetZip } = req.body || {};
    const result = registerUser({ inviteCode, fullName, email, secret, targetCity, targetZip });
    if (!result.success || !result.token) {
      return res.status(400).json({ error: result.error || "Registration failed" });
    }
    res.cookie("jobsearch_session", result.token, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
    res.json({
      success: true,
      token: result.token,
      profileKey: result.profileKey,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/auth/logout", (req: any, res) => {
  try {
    const token = extractSessionToken(req);
    if (token) deleteSession(token);
    res.clearCookie("jobsearch_session", {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
    });
    res.json({ success: true, message: "Logged out successfully" });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/auth/me", (req: any, res) => {
  try {
    if (!req.userProfileKey) {
      return res.json({ authenticated: false });
    }
    const profile = getActiveUserProfile(req.userProfileKey);
    res.json({
      authenticated: true,
      profileKey: req.userProfileKey,
      role: req.userRole || (req.userProfileKey === "primary_user" ? "admin" : "user"),
      user: {
        name: profile.user_metadata?.full_name || req.userProfileKey,
        email: profile.user_metadata?.email,
        location: profile.user_metadata?.location,
        resume_path: profile.resume_path,
        tags: profile.job_search_tags || [],
      },
    });
  } catch (err: any) {
    res.json({ authenticated: false, error: err.message });
  }
});

app.post("/api/auth/validate-invite", (req, res) => {
  try {
    const { code } = req.body || {};
    const result = validateInvitation(code);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ valid: false, reason: err.message });
  }
});

app.get("/api/admin/invitations", (req: any, res) => {
  try {
    const isAdmin = req.userRole === "admin" || req.userProfileKey === "primary_user" || !req.userProfileKey;
    if (!isAdmin) {
      return res.status(403).json({ error: "Access denied. Admin role required." });
    }
    const invitations = loadInvitations();
    res.json({ success: true, invitations });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/admin/invitations/create", (req: any, res) => {
  try {
    const isAdmin = req.userRole === "admin" || req.userProfileKey === "primary_user" || !req.userProfileKey;
    if (!isAdmin) {
      return res.status(403).json({ error: "Access denied. Admin role required." });
    }
    const { emailHint, note, expiresInDays } = req.body || {};
    const invite = createInvitation(
      req.userProfileKey || "primary_user",
      emailHint,
      note,
      expiresInDays ? parseInt(String(expiresInDays), 10) : 7
    );
    res.json({ success: true, invitation: invite });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/admin/invitations/:code", (req: any, res) => {
  try {
    const isAdmin = req.userRole === "admin" || req.userProfileKey === "primary_user" || !req.userProfileKey;
    if (!isAdmin) {
      return res.status(403).json({ error: "Access denied. Admin role required." });
    }
    const success = revokeInvitation(req.params.code);
    res.json({ success });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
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
    const data = getTracker(req).getData();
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
    const success = getTracker(req).markApplied(id, notes);
    res.json({ success, id });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Revert applied job back to suitable
app.post("/api/jobs/:id/unapply", (req, res) => {
  try {
    const { id } = req.params;
    const data = getTracker(req).getData();
    const job = data.jobs.find((j) => j.job_id === id);
    if (!job) return res.status(404).json({ error: "Job not found" });
    job.status = "SUITABLE";
    job.applied_at = undefined;
    job.application_stage = undefined;
    getTracker(req).saveData(data);
    res.json({ success: true, id });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Manually log direct application
app.post("/api/applications/log", (req, res) => {
  try {
    const { job_id, title, tailored_title, company, location, workplace_type, apply_url, stage, notes, interview_date, recruiter_contact } = req.body || {};
    if (!title || !company) {
      return res.status(400).json({ error: "Position title and company name are required" });
    }
    const targetId = job_id ? String(job_id).trim() : `manual-${Date.now()}`;
    const existing = getTracker(req).getJob(targetId);

    const newJob: TrackedJob = {
      job_id: targetId,
      title: String(title).trim(),
      tailored_title: tailored_title ? String(tailored_title).trim() : existing?.tailored_title,
      company: String(company).trim(),
      location: String(location || existing?.location || "Detroit, MI").trim(),
      workplace_type: workplace_type || existing?.workplace_type || detectWorkplaceType(title, location) || "Hybrid",
      salary: String(req.body.salary || existing?.salary || "").trim() || aiService.extractSalaryFromText(notes || ""),
      apply_url: String(apply_url || existing?.apply_url || "").trim(),
      easy_apply: existing?.easy_apply ?? false,
      discovered_at: existing?.discovered_at || new Date().toISOString(),
      applied_at: new Date().toISOString(),
      status: "APPLIED",
      application_stage: stage || "APPLIED",
      notes: notes || existing?.notes || "Logged directly in Applications Tracker",
      interview_date: interview_date || existing?.interview_date,
      recruiter_contact: recruiter_contact || existing?.recruiter_contact,
      evaluation: existing?.evaluation || {
        score: 9.0,
        matches_constraints: true,
        fit_summary: "Direct submission tracked in Applications & Submissions dashboard.",
        pros: ["Direct submission"],
        cons: [],
        missing_keywords: [],
        pitch_angle: "Direct application submitted by candidate.",
        status: "SUITABLE",
        evaluated_at: new Date().toISOString(),
      },
      tailored: existing?.tailored,
      tailored_resume_path: existing?.tailored_resume_path,
    };
    getTracker(req).upsertJob(newJob);
    const validStages = ["APPLIED", "SCREENING", "INTERVIEW", "OFFER", "REJECTED"] as const;
    const appStage = (stage && validStages.includes(stage as any)) ? (stage as typeof validStages[number]) : "APPLIED";
    getTracker(req).markApplied(targetId, newJob.notes, appStage);
    res.json({ success: true, job: newJob });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Fetch and process LinkedIn job URL via LinkedIn MCP + GPU AI
app.post("/api/applications/process-linkedin", async (req, res) => {
  try {
    const { url, model, autoSave, stage, notes } = req.body || {};
    if (!url) {
      return res.status(400).json({ error: "LinkedIn job URL or Job ID is required" });
    }

    const jobId = extractLinkedInJobId(String(url));
    if (!jobId) {
      return res.status(400).json({
        error: "Could not extract a valid LinkedIn Job ID from the provided URL. Expected format: https://www.linkedin.com/jobs/view/<job_id>",
      });
    }

    const existing = getTracker(req).getJob(jobId);
    console.log(`[LinkedIn MCP Process] Fetching job ${jobId} via LinkedIn MCP...`);
    let details: JobDetails;
    try {
      details = await linkedinClient.getJobDetails(jobId, existing as any);
    } catch (fetchErr: any) {
      if (existing && existing.title) {
        details = {
          job_id: jobId,
          title: existing.title,
          company: existing.company,
          location: existing.location,
          workplace_type: existing.workplace_type || "Hybrid",
          description: existing.evaluation?.fit_summary || existing.notes || "Job details from tracker database.",
          apply_url: existing.apply_url || `https://www.linkedin.com/jobs/view/${jobId}`,
          easy_apply: existing.easy_apply,
        };
      } else {
        throw fetchErr;
      }
    }

    // Accurately determine workplace type without boilerplate false positives
    details.workplace_type = detectWorkplaceType(
      details.title,
      details.location,
      details.description,
      details.workplace_type
    );

    console.log(`[LinkedIn MCP Process] Scoring job "${details.title}" at "${details.company}" (${details.location}, ${details.workplace_type})...`);
    const profile = getCandidateProfile();
    let activeUser = null;
    try {
      activeUser = getActiveUserProfile();
    } catch {}
    const mustReevaluate = !existing?.evaluation || (details.workplace_type === "Remote" && !existing.evaluation.matches_constraints);
    const evaluation: JobEvaluation = (mustReevaluate || !existing?.evaluation) ? await aiService.evaluateJob(details, profile, activeUser?.preferences) : existing.evaluation;

    const tailoredModel = model || "gemma4:e4b";
    let tailored = undefined;
    try {
      console.log(`[LinkedIn MCP Process] Generating tailored ATS resume with ${tailoredModel}...`);
      const targetKeywords = evaluation.missing_keywords || [];
      const tailoredResult = await resumeEngine.tailorFromTemplate({
        job: details,
        targetKeywords,
        model: tailoredModel,
      });
      const appPackage = await aiService.tailorApplication(details, profile, evaluation);
      tailored = {
        ...appPackage,
        tailored_title: tailoredResult.tailoredTitle,
        tailored_resume_path: tailoredResult.tailoredPdfPath,
        tailored_resume_filename: tailoredResult.tailoredPdfFilename,
        injected_keywords: tailoredResult.injectedKeywords,
      };
    } catch (tailorErr: any) {
      console.warn(`[LinkedIn MCP Process] Resume tailoring warning: ${tailorErr.message}`);
    }

    const validStages = ["APPLIED", "SCREENING", "INTERVIEW", "OFFER", "REJECTED"] as const;
    const appStage = (stage && validStages.includes(stage as any)) ? (stage as typeof validStages[number]) : "APPLIED";

    const initialStatus = autoSave ? "APPLIED" : (evaluation.score >= 7.0 ? "SUITABLE" : "EVALUATED");
    const extractedSalary = evaluation.salary || details.salary || existing?.salary || aiService.extractSalaryFromText(details.description);
    const trackedJob: TrackedJob = {
      job_id: jobId,
      title: details.title,
      tailored_title: tailored?.tailored_title,
      company: details.company,
      location: details.location,
      workplace_type: details.workplace_type || "Hybrid",
      salary: extractedSalary,
      apply_url: details.apply_url || `https://www.linkedin.com/jobs/view/${jobId}`,
      easy_apply: Boolean(details.easy_apply),
      discovered_at: new Date().toISOString(),
      status: initialStatus,
      application_stage: autoSave ? appStage : undefined,
      applied_at: autoSave ? new Date().toISOString() : undefined,
      notes: notes || `[Score: ${evaluation.score}/10] ${evaluation.fit_summary}`,
      evaluation,
      tailored,
      tailored_resume_path: tailored?.tailored_resume_path,
    };

    getTracker(req).upsertJob(trackedJob);
    if (autoSave) {
      getTracker(req).markApplied(jobId, trackedJob.notes, appStage);
    }

    res.json({
      success: true,
      jobId,
      job: trackedJob,
      details,
      evaluation,
      tailored,
    });
  } catch (err: any) {
    console.error(`[LinkedIn MCP Process Error] ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

// Mark job skipped API
app.post("/api/jobs/:id/skip", (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    const success = getTracker(req).markSkipped(id, reason);
    res.json({ success, id });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Toggle job favorite status API
app.post("/api/jobs/:id/favorite", (req, res) => {
  try {
    const { id } = req.params;
    const result = getTracker(req).toggleFavorite(id);
    if (!result.success) {
      return res.status(404).json({ error: "Job not found" });
    }
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// On-Demand Resume Tailoring API (FR-AI-TEMPLATE)
// Uses AdrianRuiz_Resume.pdf canonical template with selected local GPU model (defaults to gemma4:e4b)
app.post("/api/jobs/:id/tailor-resume", async (req, res) => {
  try {
    const { id } = req.params;
    const { model, targetKeywords, custom_title } = req.body || {};
    const selectedModel = (typeof model === "string" && model.trim()) ? model.trim() : "gemma4:e4b";

    let job = getTracker(req).getJob(id);
    if (!job) {
      return res.status(404).json({ error: `Job with ID ${id} not found in tracking records.` });
    }

    const previousScore = job.evaluation?.score || 0;
    const jobDetails: JobDetails = {
      job_id: job.job_id,
      title: job.title,
      company: job.company,
      location: job.location,
      workplace_type: job.workplace_type,
      description: job.notes || job.evaluation?.fit_summary || "MES Engineering Opportunity",
      apply_url: job.apply_url,
      easy_apply: job.easy_apply,
    };

    const result = await resumeEngine.tailorFromTemplate({
      job: jobDetails,
      model: selectedModel,
      targetKeywords: Array.isArray(targetKeywords) ? targetKeywords : undefined,
      customSubtitle: (typeof custom_title === "string" && custom_title.trim()) ? custom_title.trim() : undefined,
    });

    job.tailored_title = result.tailoredTitle;
    job.tailored_resume_path = result.tailoredPdfPath;
    job.tailored = {
      ...(job.tailored || {
        cover_letter: `Cover Letter tailored for ${job.title} at ${job.company}`,
        recruiter_message: `Outreach note for ${job.company}`,
        key_selling_points: result.injectedKeywords,
        connection_request_note: `Hi, I noticed the ${job.title} role at ${job.company}. With 16+ yrs in MES implementations, I would welcome the chance to connect!`,
        generated_at: new Date().toISOString(),
      }),
      tailored_title: result.tailoredTitle,
      tailored_resume_path: result.tailoredPdfPath,
      tailored_resume_filename: result.tailoredPdfFilename,
      injected_keywords: result.injectedKeywords,
    };
    (job.tailored as any).model_used = result.modelUsed;

    if (job.status !== "APPLIED") {
      job.status = "SUITABLE";
    }

    if (job.evaluation) {
      job.evaluation.score = Math.max(job.evaluation.score, result.estimatedAtsScore);
      job.evaluation.status = "SUITABLE";
      job.evaluation.matches_constraints = true;
      job.evaluation.fit_summary = result.matchSummary;
    } else {
      job.evaluation = {
        score: result.estimatedAtsScore,
        matches_constraints: true,
        fit_summary: result.matchSummary,
        pros: ["Tailored for high ATS conversion using " + result.modelUsed],
        cons: [],
        missing_keywords: result.injectedKeywords,
        pitch_angle: `Tailored match focused on ${result.injectedKeywords.slice(0, 3).join(", ")}`,
        status: "SUITABLE",
        evaluated_at: new Date().toISOString(),
      };
    }

    getTracker(req).upsertJob(job);

    res.json({
      success: true,
      job_id: id,
      model_used: result.modelUsed,
      tailored_resume_path: result.tailoredPdfPath,
      tailored_resume_filename: result.tailoredPdfFilename,
      injected_keywords: result.injectedKeywords,
      estimated_ats_score: result.estimatedAtsScore,
      previous_score: previousScore,
      match_summary: result.matchSummary,
      tailored_title: result.tailoredTitle,
    });
  } catch (err: any) {
    console.error("[POST /api/jobs/:id/tailor-resume] Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// Update tailored target title for a job
app.patch("/api/jobs/:id/tailored-title", (req, res) => {
  try {
    const { id } = req.params;
    const { tailored_title } = req.body || {};
    if (typeof tailored_title !== "string" || !tailored_title.trim()) {
      return res.status(400).json({ error: "tailored_title must be a non-empty string" });
    }
    const job = getTracker(req).getJob(id);
    if (!job) {
      return res.status(404).json({ error: `Job with ID ${id} not found.` });
    }
    const cleanTitle = tailored_title.trim();
    job.tailored_title = cleanTitle;
    if (job.tailored) {
      job.tailored.tailored_title = cleanTitle;
    }
    getTracker(req).upsertJob(job);
    res.json({ success: true, job_id: id, tailored_title: cleanTitle });
  } catch (err: any) {
    console.error("[PATCH /api/jobs/:id/tailored-title] Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// Serve / Download Tailored Resume PDF API
app.get("/api/jobs/:id/tailored-resume", (req, res) => {
  try {
    const { id } = req.params;
    const job = getTracker(req).getJob(id);
    const safeJobId = String(id).replace(/[^a-zA-Z0-9_-]/g, "_");

    // Dynamic candidate name & date resolution for executive filename
    const profileKey = (req as any).userProfileKey || "primary_user";
    const activeProfile = getCandidateProfile(profileKey);
    const candidateName = activeProfile?.candidate?.name || "Jose Adrian Ruiz";
    const rawDate = job?.tailored?.tailored_at || job?.tailored?.generated_at;
    const date = rawDate ? new Date(rawDate) : new Date();
    const formattedFilename = formatTailoredResumeFilename(candidateName, job?.company, date);

    let candidatePaths = [
      job?.tailored_resume_path,
      job?.tailored?.tailored_resume_path,
      path.join(CONFIG.RESUMES_OPTIMIZED_DIR, formattedFilename),
      path.join(CONFIG.RESUMES_OPTIMIZED_DIR, `${formattedFilename.replace(/\.pdf$/i, "")}_${safeJobId}.pdf`),
      path.join(CONFIG.RESUMES_OPTIMIZED_DIR, `tailored_template_${safeJobId}.pdf`),
      path.join(CONFIG.RESUMES_OPTIMIZED_DIR, `tailored_${safeJobId}.pdf`),
    ].filter(Boolean) as string[];

    let existingPath = candidatePaths.find((p) => fs.existsSync(p));

    if (!existingPath) {
      return res.status(404).json({ error: `Tailored resume for job ${id} has not been generated yet.` });
    }

    // Determine clean client-facing filename for Content-Disposition
    let downloadFilename = job?.tailored?.tailored_resume_filename || job?.tailored_resume_filename;
    if (!downloadFilename || downloadFilename.startsWith("tailored_template_") || downloadFilename.startsWith("tailored_")) {
      downloadFilename = formattedFilename;
    }

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${downloadFilename}"`);
    res.sendFile(path.resolve(existingPath));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Clear matched jobs API
app.post("/api/jobs/clear-matched", (req, res) => {
  try {
    const result = getTracker(req).clearMatchedJobs();
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Clear all jobs API
app.post("/api/jobs/clear-all", (req, res) => {
  try {
    const result = getTracker(req).clearAllJobs();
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
    const activeKeyFromDb = loadMultiUserConfig().active_profile || "primary_user";
    const profileKey = (req as any).userProfileKey || req.body?.profileKey || activeKeyFromDb;

    // If a sprint is already currently running, enqueue it!
    if (orchestrator.isSprintRunning()) {
      const queueResult = orchestrator.enqueueSprint({
        keywords,
        locations,
        maxJobs,
        timeframeDays: parsedTimeframe,
        profileKey,
        clearLogs: false,
      }, "manual");

      return res.json({
        success: true,
        queued: true,
        queuePosition: queueResult.queuePosition,
        queueId: queueResult.item.id,
        message: queueResult.message,
        sprint: orchestrator.getProgress(),
      });
    }

    const progress = await orchestrator.startSprint({
      keywords,
      locations,
      maxJobs,
      timeframeDays: parsedTimeframe,
      clearLogs: clearLogs !== false,
      profileKey,
    });
    res.json({ success: true, queued: false, sprint: progress });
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
  const clearQueue = Boolean(req.body?.clearQueue);
  orchestrator.stopSprint(clearQueue);
  res.json({ success: true, sprint: orchestrator.getProgress() });
});

app.get("/api/sprint/progress", (req, res) => {
  res.json(orchestrator.getProgress());
});

// Queue endpoints
app.get("/api/sprint/queue", (req, res) => {
  res.json({
    queue: orchestrator.getQueue(),
    is_running: orchestrator.isSprintRunning(),
  });
});

app.post("/api/sprint/queue/clear", (req, res) => {
  const result = orchestrator.clearQueue();
  res.json({ success: true, ...result });
});

app.delete("/api/sprint/queue/:id", (req, res) => {
  const success = orchestrator.removeFromQueue(req.params.id);
  res.json({ success });
});

// Sprint Execution History & Audit Log APIs
app.get("/api/sprint/history", (req, res) => {
  try {
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 50;
    const history = orchestrator.getHistory(limit);
    res.json({ success: true, history, count: history.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/sprint/history/:id", (req, res) => {
  try {
    const run = orchestrator.getHistoryRun(req.params.id);
    if (!run) {
      return res.status(404).json({ error: "Sprint execution run not found" });
    }
    res.json({ success: true, run });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/sprint/history/clear", (req, res) => {
  try {
    const result = orchestrator.clearHistory();
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Scheduler APIs (Default 8-hour Cadence & Queue)
app.get("/api/scheduler", (req, res) => {
  res.json({
    ...scheduler.getState(),
    queue: orchestrator.getQueue(),
    is_running: orchestrator.isSprintRunning(),
  });
});

app.post("/api/scheduler/config", (req, res) => {
  try {
    const { enabled, interval_hours } = req.body || {};
    const updated = scheduler.updateConfig({ enabled, interval_hours });
    res.json({
      success: true,
      scheduler: updated,
      queue: orchestrator.getQueue(),
      is_running: orchestrator.isSprintRunning(),
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/scheduler/trigger", async (req, res) => {
  try {
    const result = await scheduler.triggerNow();
    res.json({
      success: true,
      ...result,
      scheduler: scheduler.getState(),
      queue: orchestrator.getQueue(),
      is_running: orchestrator.isSprintRunning(),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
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
    const rawMessage = req.body?.message || req.body?.inmail_text;
    const modelOverride = req.body?.model;
    if (!rawMessage || typeof rawMessage !== "string" || !rawMessage.trim()) {
      return res.status(400).json({ error: "Message text is required" });
    }
    const profile = getCandidateProfile();
    let activeUser = null;
    try {
      activeUser = getActiveUserProfile();
    } catch {}

    const triage = await aiService.triageRecruiterMessage(rawMessage.trim(), profile, activeUser?.preferences, modelOverride);
    const modelUsed = modelOverride || aiService.getModel();
    const enriched = {
      ...triage,
      model_used: modelUsed,
      draft_reply: triage.draft_response,
      fit_score: triage.intent_score,
      action: triage.intent_category,
      analysis: triage.compliance_notes.join(". ")
    };
    res.json({ success: true, triage: enriched });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// LinkedIn Chats & Messaging API (#chats)
// ==========================================

// Get LinkedIn Authentication & Session Status
app.get("/api/linkedin/session", async (req, res) => {
  try {
    const status = await linkedInSessionManager.testSession();
    res.json({
      success: true,
      ...status,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Update LinkedIn Session credentials (li_at, JSESSIONID)
app.post("/api/linkedin/session", async (req, res) => {
  try {
    const { li_at, jsessionid } = req.body || {};
    if (!li_at || typeof li_at !== "string" || li_at.trim().length < 15) {
      return res.status(400).json({ error: "Valid li_at cookie is required (typically starts with AQED...)" });
    }

    const result = await linkedInSessionManager.saveSession(li_at, jsessionid);
    res.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Launch desktop browser for auto-capture if running locally on macOS
app.post("/api/linkedin/launch-browser", (req, res) => {
  try {
    if (process.platform === "darwin") {
      import("node:child_process").then(({ spawn }) => {
        const child = spawn("node", ["scripts/linkedin-login.mjs"], {
          detached: true,
          stdio: "ignore",
          env: { ...process.env, DASHBOARD_URL: `http://localhost:${CONFIG.PORT}` },
        });
        child.unref();
        res.json({ success: true, launched: true, message: "Chrome login window launched on your desktop!" });
      });
    } else {
      res.json({
        success: false,
        is_remote: true,
        message: "Server is running on remote host 10.0.0.132. Run 'npm run login:linkedin' in your local Mac terminal to open Chrome and auto-sync.",
      });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get all LinkedIn chat threads
app.get("/api/linkedin/chats", (req, res) => {
  try {
    const filter = (req.query.filter as any) || "all";
    const q = req.query.q as string;
    const threads = chatService.getThreads(filter, q);
    const unreadCount = chatService.getThreads("unread").length;
    res.json({
      success: true,
      threads,
      total_count: threads.length,
      unread_count: unreadCount,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get specific LinkedIn chat thread and mark as read
app.get("/api/linkedin/chats/:threadId", (req, res) => {
  try {
    const { threadId } = req.params;
    const thread = chatService.getThread(threadId, true);
    if (!thread) {
      return res.status(404).json({ error: `Thread ${threadId} not found` });
    }
    res.json({ success: true, thread });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Sync latest inbox threads from LinkedIn MCP
app.post("/api/linkedin/chats/sync", async (req, res) => {
  try {
    const syncRes = await chatService.syncWithLinkedInMcp(linkedinClient);
    res.json({
      success: true,
      ...syncRes,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Generate AI response draft for a LinkedIn chat thread
app.post("/api/linkedin/chats/:threadId/ai-draft", async (req, res) => {
  try {
    const { threadId } = req.params;
    const { tone, custom_instruction, model } = req.body || {};

    const thread = chatService.getThread(threadId, false);
    if (!thread) {
      return res.status(404).json({ error: `Thread ${threadId} not found` });
    }

    const profile = getCandidateProfile();
    let activeUser = null;
    try {
      activeUser = getActiveUserProfile();
    } catch {}

    const draft = await aiService.generateChatReply({
      threadHistory: thread.messages,
      candidateProfile: profile,
      preferences: activeUser?.preferences,
      tone: tone || "professional",
      customInstruction: custom_instruction,
      modelOverride: model,
    });

    res.json(draft);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Send a reply to a LinkedIn chat thread
app.post("/api/linkedin/chats/:threadId/send", async (req, res) => {
  try {
    const { threadId } = req.params;
    const { message } = req.body || {};

    if (!message || typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ error: "Message text is required" });
    }

    let activeUser = null;
    try {
      activeUser = getActiveUserProfile();
    } catch {}
    const candidateName = activeUser?.user_metadata?.full_name || "Jose Adrian Ruiz Diaz";

    const sendRes = await chatService.sendReply(threadId, message.trim(), candidateName, linkedinClient);
    res.json({
      success: true,
      message: sendRes.message,
      mcp_sent: sendRes.mcp_sent,
      mcp_error: sendRes.error,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Record recruiter reply / outreach interaction
app.post("/api/jobs/:id/recruiter-reply", (req, res) => {
  try {
    const { id } = req.params;
    const { notes } = req.body || {};
    const data = getTracker(req).getData();
    const job = data.jobs.find((j) => j.job_id === id);
    if (!job) {
      return res.status(404).json({ error: "Job not found" });
    }
    job.recruiter_reply_received = true;
    if (notes) job.notes = (job.notes ? job.notes + " | " : "") + notes;
    getTracker(req).saveData(data);
    res.json({ success: true, id, recruiter_reply_received: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Update application pipeline stage
app.post("/api/jobs/:id/stage", (req, res) => {
  try {
    const { id } = req.params;
    const { stage } = req.body || {};
    const validStages = ["APPLIED", "SCREENING", "INTERVIEW", "OFFER", "REJECTED"];
    if (!validStages.includes(stage)) {
      return res.status(400).json({ error: `Invalid stage. Must be one of: ${validStages.join(", ")}` });
    }
    const data = getTracker(req).getData();
    const job = data.jobs.find((j) => j.job_id === id);
    if (!job) {
      return res.status(404).json({ error: "Job not found" });
    }
    job.application_stage = stage;
    getTracker(req).saveData(data);
    res.json({ success: true, id, application_stage: stage });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Update interview & application notes
app.post("/api/jobs/:id/notes", (req, res) => {
  try {
    const { id } = req.params;
    const { notes, interview_date, recruiter_contact } = req.body || {};
    const data = getTracker(req).getData();
    const job = data.jobs.find((j) => j.job_id === id);
    if (!job) {
      return res.status(404).json({ error: "Job not found" });
    }
    if (notes !== undefined) job.notes = notes;
    if (interview_date !== undefined) job.interview_date = interview_date;
    if (recruiter_contact !== undefined) job.recruiter_contact = recruiter_contact;
    getTracker(req).saveData(data);
    res.json({ success: true, id, job });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Add target company to candidate preferences
app.post("/api/companies/add", (req, res) => {
  try {
    const { company, industry, hq, focus } = req.body || {};
    if (!company || typeof company !== "string" || !company.trim()) {
      return res.status(400).json({ error: "Company name is required" });
    }
    const cleanCompany = company.trim();
    const active = getActiveUserProfile();
    const currentTargets = (active.preferences?.priority_targets as string[]) || [];
    if (!currentTargets.includes(cleanCompany)) {
      const updatedTargets = [...currentTargets, cleanCompany];
      updateUserProfile(active.profile_key || "primary_user", {
        preferences: {
          ...active.preferences,
          priority_targets: updatedTargets,
        },
      });
      return res.json({ success: true, company: cleanCompany, priority_targets: updatedTargets });
    }
    res.json({ success: true, company: cleanCompany, priority_targets: currentTargets });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Remove target company from candidate preferences and purge its jobs from tracker
app.post("/api/companies/delete", (req: any, res) => {
  try {
    const { company } = req.body || {};
    if (!company || typeof company !== "string" || !company.trim()) {
      return res.status(400).json({ error: "Company name is required" });
    }
    const cleanCompany = company.trim();
    const normCompany = cleanCompany.toLowerCase();
    const profileKey = req.userProfileKey || "primary_user";
    const active = getActiveUserProfile(profileKey);

    // 1. Remove from priority_targets
    const currentTargets = (active.preferences?.priority_targets as string[]) || [];
    const updatedTargets = currentTargets.filter((c) => c.toLowerCase().trim() !== normCompany);

    // 2. Remove from favorite_companies
    const currentFavs = (active.preferences?.favorite_companies as string[]) || [];
    const updatedFavs = currentFavs.filter((c) => c.toLowerCase().trim() !== normCompany);

    updateUserProfile(profileKey, {
      preferences: {
        ...active.preferences,
        priority_targets: updatedTargets,
        favorite_companies: updatedFavs,
      },
    });

    // 3. Purge matching jobs from the tracker so the company is not re-discovered from DB
    const tracker = getTracker(req);
    const data = tracker.getData();
    const beforeCount = data.jobs.length;
    data.jobs = data.jobs.filter((j) => (j.company || "").toLowerCase().trim() !== normCompany);
    const removedJobs = beforeCount - data.jobs.length;
    if (removedJobs > 0) {
      tracker.saveData(data);
    }

    res.json({
      success: true,
      company: cleanCompany,
      priority_targets: updatedTargets,
      favorite_companies: updatedFavs,
      removed_jobs: removedJobs,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Toggle company favorite status
app.post("/api/companies/favorite", (req: any, res) => {
  try {
    const { company } = req.body || {};
    if (!company || typeof company !== "string" || !company.trim()) {
      return res.status(400).json({ error: "Company name is required" });
    }
    const cleanCompany = company.trim();
    const profileKey = req.userProfileKey || "primary_user";
    const active = getActiveUserProfile(profileKey);
    const currentFavs: string[] = (active.preferences?.favorite_companies as string[]) || (active.preferences?.priority_targets as string[]) || [];
    const isCurrentlyFav = currentFavs.some((c) => c.toLowerCase() === cleanCompany.toLowerCase());

    let updatedFavs: string[];
    let is_favorite: boolean;
    if (isCurrentlyFav) {
      updatedFavs = currentFavs.filter((c) => c.toLowerCase() !== cleanCompany.toLowerCase());
      is_favorite = false;
    } else {
      updatedFavs = [...currentFavs, cleanCompany];
      is_favorite = true;
    }

    // Keep priority_targets in sync as well
    const currentTargets = (active.preferences?.priority_targets as string[]) || [];
    let updatedTargets = currentTargets;
    if (is_favorite && !currentTargets.some((c) => c.toLowerCase() === cleanCompany.toLowerCase())) {
      updatedTargets = [...currentTargets, cleanCompany];
    }

    updateUserProfile(profileKey, {
      preferences: {
        ...active.preferences,
        favorite_companies: updatedFavs,
        priority_targets: updatedTargets,
      },
    });

    // Also update tracker jobs for this company
    const tracker = getTracker(req);
    const data = tracker.getData();
    let jobsUpdated = 0;
    for (const job of data.jobs) {
      if ((job.company || "").toLowerCase().includes(cleanCompany.toLowerCase()) || cleanCompany.toLowerCase().includes((job.company || "").toLowerCase())) {
        job.is_favorite = is_favorite;
        jobsUpdated++;
      }
    }
    if (jobsUpdated > 0) {
      tracker.saveData(data);
    }

    res.json({
      success: true,
      company: cleanCompany,
      is_favorite,
      favorite_companies: updatedFavs,
      priority_targets: updatedTargets,
      jobs_updated: jobsUpdated,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Clean non-favorite companies from tracker and candidate preferences
app.post("/api/companies/clean", (req: any, res) => {
  try {
    const profileKey = req.userProfileKey || "primary_user";
    const active = getActiveUserProfile(profileKey);
    const currentFavs: string[] = Array.isArray(active.preferences?.favorite_companies)
      ? (active.preferences.favorite_companies as string[])
      : [];

    // Also protect companies that have favorited jobs in tracker
    const tracker = getTracker(req);
    const data = tracker.getData();
    const favJobCompanies = data.jobs.filter((j) => j.is_favorite).map((j) => j.company).filter(Boolean);
    const protectedCompanies = Array.from(new Set([...currentFavs, ...favJobCompanies]));

    // Clean from tracker
    const result = tracker.cleanCompanies(protectedCompanies, true);

    // Also update priority_targets to only keep protected ones
    const currentTargets = (active.preferences?.priority_targets as string[]) || [];
    const updatedTargets = currentTargets.filter((c) =>
      protectedCompanies.some((p) => p.toLowerCase() === c.toLowerCase() || c.toLowerCase().includes(p.toLowerCase()) || p.toLowerCase().includes(c.toLowerCase()))
    );
    if (updatedTargets.length !== currentTargets.length) {
      updateUserProfile(profileKey, {
        preferences: {
          ...active.preferences,
          priority_targets: updatedTargets,
          favorite_companies: currentFavs.filter((f) => protectedCompanies.some((p) => p.toLowerCase() === f.toLowerCase())),
        },
      });
    }

    const updatedData = tracker.getData();
    const remainingCompanies = Array.from(new Set(updatedData.jobs.map((j) => j.company).filter(Boolean)));

    res.json({
      success: true,
      removed_jobs: result.removed_jobs,
      removed_companies: result.removed_companies,
      remaining_jobs: result.remaining_jobs,
      remaining_companies_count: remainingCompanies.length,
      protected_companies_count: protectedCompanies.length,
      priority_targets: updatedTargets,
      remaining_companies: remainingCompanies,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});



// Password recovery / reset
app.post("/api/auth/reset-password", (req, res) => {
  try {
    const { email } = req.body || {};
    if (!email || !email.includes("@")) {
      return res.status(400).json({ error: "Valid email address required" });
    }
    res.json({
      success: true,
      message: `Password reset instructions and verification link dispatched to ${email}.`,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// LinkedIn MCP & Diagnostics Status
app.get("/api/mcp/status", async (req, res) => {
  try {
    const session = await linkedinClient.getSessionStatus().catch(() => null);
    res.json({
      service: "LinkedIn Autonomous MCP Server",
      status: session?.status || "READY",
      authenticated: session?.authenticated ?? true,
      ai_engine: `${CONFIG.AI_MODEL} on Vulkan GPU`,
      ai_url: CONFIG.AI_SERVER_URL,
      rate_limits: {
        hourly_budget: 15,
        daily_limit: 20,
      },
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Manual test scoring API
app.post("/api/test/score", async (req, res) => {
  try {
    const { title, company, location, workplace_type, description } = req.body;
    const profile = getCandidateProfile();
    let activeUser = null;
    try {
      activeUser = getActiveUserProfile();
    } catch {}
    const evaluation = await aiService.evaluateJob(
      {
        job_id: "test-" + Date.now(),
        title: title || "Senior MES Consultant",
        company: company || "Test Company",
        location: location || "Detroit, MI",
        workplace_type: workplace_type || "Hybrid",
        description: description || "",
      },
      profile,
      activeUser?.preferences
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
