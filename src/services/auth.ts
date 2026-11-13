import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ROOT_DIR, CONFIG } from "../config.js";
import {
  UserProfileConfig,
  UserInvitation,
  UserSession,
  MultiUserProfileConfig,
} from "../types.js";
import { loadMultiUserConfig, updateUserProfile } from "../configLoader.js";
import { getTrackerForProfile } from "./tracker.js";

const DATA_DIR = path.resolve(ROOT_DIR, "data");
const INVITATIONS_FILE = path.join(DATA_DIR, "invitations.json");
const SESSIONS_FILE = path.join(DATA_DIR, "sessions.json");

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(INVITATIONS_FILE)) {
    fs.writeFileSync(INVITATIONS_FILE, JSON.stringify([], null, 2), "utf-8");
  }
  if (!fs.existsSync(SESSIONS_FILE)) {
    fs.writeFileSync(SESSIONS_FILE, JSON.stringify({}, null, 2), "utf-8");
  }
}

// -------------------------------------------------------------
// Cryptographic Password / PIN Hashing
// -------------------------------------------------------------
export function hashSecret(secret: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(secret, salt, 64);
  return { hash: derived.toString("hex"), salt };
}

export function verifySecret(secret: string, storedHash: string, salt: string): boolean {
  try {
    const derived = crypto.scryptSync(secret, salt, 64);
    const storedBuf = Buffer.from(storedHash, "hex");
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

// -------------------------------------------------------------
// Invitations Management
// -------------------------------------------------------------
export function loadInvitations(): UserInvitation[] {
  ensureDataDir();
  try {
    const raw = fs.readFileSync(INVITATIONS_FILE, "utf-8");
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function saveInvitations(invites: UserInvitation[]): void {
  ensureDataDir();
  fs.writeFileSync(INVITATIONS_FILE, JSON.stringify(invites, null, 2), "utf-8");
}

export function createInvitation(
  adminProfileKey: string,
  emailHint?: string,
  note?: string,
  expiresInDays: number = 7
): UserInvitation {
  const invites = loadInvitations();
  const randomPart1 = crypto.randomBytes(2).toString("hex").toUpperCase();
  const randomPart2 = crypto.randomBytes(2).toString("hex").toUpperCase();
  const code = `INV-${randomPart1}-${randomPart2}`;

  const now = new Date();
  const expires = new Date(now.getTime() + expiresInDays * 24 * 60 * 60 * 1000);

  const newInvite: UserInvitation = {
    code,
    created_by: adminProfileKey,
    created_at: now.toISOString(),
    expires_at: expires.toISOString(),
    used: false,
    email_hint: emailHint ? emailHint.trim().toLowerCase() : undefined,
    note: note ? note.trim() : undefined,
  };

  invites.unshift(newInvite);
  saveInvitations(invites);
  return newInvite;
}

export function validateInvitation(code: string): { valid: boolean; reason?: string; invitation?: UserInvitation } {
  const cleanCode = String(code || "").trim().toUpperCase();
  if (!cleanCode) return { valid: false, reason: "Invitation code is required." };

  const invites = loadInvitations();
  const invite = invites.find((i) => i.code.toUpperCase() === cleanCode);

  if (!invite) {
    return { valid: false, reason: "Invalid invitation code. Please request an invite from the administrator." };
  }

  if (invite.used) {
    return { valid: false, reason: `This invitation code has already been used by @${invite.used_by || "another user"}.` };
  }

  const now = new Date();
  if (new Date(invite.expires_at) < now) {
    return { valid: false, reason: "This invitation code has expired. Please request a new invite." };
  }

  return { valid: true, invitation: invite };
}

export function revokeInvitation(code: string): boolean {
  const cleanCode = String(code || "").trim().toUpperCase();
  const invites = loadInvitations();
  const index = invites.findIndex((i) => i.code.toUpperCase() === cleanCode);
  if (index === -1) return false;

  invites.splice(index, 1);
  saveInvitations(invites);
  return true;
}

// -------------------------------------------------------------
// Sessions Management
// -------------------------------------------------------------
let sessionsCache: Record<string, UserSession> | null = null;

function loadSessions(): Record<string, UserSession> {
  if (sessionsCache) return sessionsCache;
  ensureDataDir();
  try {
    const raw = fs.readFileSync(SESSIONS_FILE, "utf-8");
    sessionsCache = JSON.parse(raw);
  } catch {
    sessionsCache = {};
  }
  return sessionsCache || {};
}

function saveSessions(sessions: Record<string, UserSession>): void {
  sessionsCache = sessions;
  ensureDataDir();
  fs.writeFileSync(SESSIONS_FILE, JSON.stringify(sessions, null, 2), "utf-8");
}

export function createSession(profileKey: string, role: "admin" | "user" = "user", daysValid: number = 30): UserSession {
  const sessions = loadSessions();
  const token = crypto.randomBytes(32).toString("hex");
  const now = new Date();
  const expires = new Date(now.getTime() + daysValid * 24 * 60 * 60 * 1000);

  const session: UserSession = {
    token,
    profile_key: profileKey,
    role,
    created_at: now.toISOString(),
    expires_at: expires.toISOString(),
  };

  sessions[token] = session;
  saveSessions(sessions);
  return session;
}

export function getSession(token?: string): UserSession | null {
  if (!token) return null;
  const sessions = loadSessions();
  const session = sessions[token];
  if (!session) return null;

  if (new Date(session.expires_at) < new Date()) {
    delete sessions[token];
    saveSessions(sessions);
    return null;
  }

  return session;
}

export function deleteSession(token?: string): void {
  if (!token) return;
  const sessions = loadSessions();
  if (sessions[token]) {
    delete sessions[token];
    saveSessions(sessions);
  }
}

// -------------------------------------------------------------
// User Authentication & Registration Core
// -------------------------------------------------------------
export function initializeAdminProfileIfNeeded(): void {
  try {
    const config = loadMultiUserConfig();
    const primary = config.profiles["primary_user"];
    if (primary) {
      let needsSave = false;
      if (!primary.role) {
        primary.role = "admin";
        needsSave = true;
      }
      if (!primary.auth || (!primary.auth.password_hash && !primary.auth.pin_hash)) {
        // Default PIN: 2026 for primary admin
        const hashed = hashSecret("2026");
        primary.auth = {
          pin_hash: hashed.hash,
          password_hash: hashed.hash,
          salt: hashed.salt,
        };
        needsSave = true;
        console.log('[Auth] Initialized default admin credentials for "primary_user" (PIN: 2026).');
      }
      if (needsSave) {
        fs.writeFileSync(CONFIG.PERFIL_CONFIG_PATH, JSON.stringify(config, null, 2), "utf-8");
      }
    }
  } catch (err: any) {
    console.warn("[Auth] Warning checking admin credentials:", err.message);
  }
}

export function loginUser(
  identifier: string,
  secret: string
): { success: boolean; token?: string; profileKey?: string; role?: "admin" | "user"; error?: string } {
  initializeAdminProfileIfNeeded();
  const cleanId = String(identifier || "").trim().toLowerCase();
  const cleanSecret = String(secret || "").trim();

  if (!cleanId || !cleanSecret) {
    return { success: false, error: "Email or username and PIN/password are required." };
  }

  const config = loadMultiUserConfig();
  let matchedKey: string | null = null;
  let matchedProfile: UserProfileConfig | null = null;

  for (const [key, profile] of Object.entries(config.profiles)) {
    if (
      key.toLowerCase() === cleanId ||
      profile.user_metadata?.email?.toLowerCase() === cleanId
    ) {
      matchedKey = key;
      matchedProfile = profile;
      break;
    }
  }

  if (!matchedKey || !matchedProfile) {
    return { success: false, error: "Invalid credentials. User profile not found." };
  }

  // Check auth credentials
  const auth = matchedProfile.auth;
  if (!auth || !auth.salt || (!auth.password_hash && !auth.pin_hash)) {
    return {
      success: false,
      error: "Profile does not have credentials configured. Please contact the administrator.",
    };
  }

  const hashToCheck = auth.password_hash || auth.pin_hash!;
  const isValid = verifySecret(cleanSecret, hashToCheck, auth.salt);

  if (!isValid) {
    return { success: false, error: "Incorrect PIN or password." };
  }

  const role = matchedProfile.role || (matchedKey === "primary_user" ? "admin" : "user");
  const session = createSession(matchedKey, role);

  return {
    success: true,
    token: session.token,
    profileKey: matchedKey,
    role,
  };
}

export function registerUser(params: {
  inviteCode: string;
  fullName: string;
  email: string;
  secret: string; // PIN or password
  targetCity?: string;
  targetZip?: string;
}): { success: boolean; token?: string; profileKey?: string; error?: string } {
  initializeAdminProfileIfNeeded();

  const { inviteCode, fullName, email, secret, targetCity, targetZip } = params;

  // 1. Validate Invitation Code
  const validation = validateInvitation(inviteCode);
  if (!validation.valid || !validation.invitation) {
    return { success: false, error: validation.reason || "Invalid invitation code." };
  }

  const cleanName = String(fullName || "").trim();
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanSecret = String(secret || "").trim();

  if (!cleanName) return { success: false, error: "Full name is required." };
  if (!cleanEmail || !cleanEmail.includes("@")) return { success: false, error: "Valid email address is required." };
  if (!cleanSecret || cleanSecret.length < 4) return { success: false, error: "PIN or password must be at least 4 characters." };

  const config = loadMultiUserConfig();

  // Check if email already registered
  for (const [key, profile] of Object.entries(config.profiles)) {
    if (profile.user_metadata?.email?.toLowerCase() === cleanEmail) {
      return { success: false, error: `Email "${cleanEmail}" is already registered. Please sign in instead.` };
    }
  }

  // Generate unique profileKey from email prefix
  let baseKey = cleanEmail.split("@")[0].replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase();
  if (!baseKey) baseKey = "user";
  let finalKey = baseKey;
  let counter = 1;
  while (config.profiles[finalKey]) {
    finalKey = `${baseKey}_${counter++}`;
  }

  // 2. Hash Credentials
  const { hash, salt } = hashSecret(cleanSecret);

  // 3. Create isolated user profile
  const newUserProfile: UserProfileConfig = {
    user_metadata: {
      full_name: cleanName,
      email: cleanEmail,
      phone: "",
      location: `${targetCity || "Detroit, MI"} ${targetZip || "48307"}`.trim(),
    },
    auth: {
      pin_hash: hash,
      password_hash: hash,
      salt,
    },
    role: "user",
    resume_path: "./assets/resumes/default_resume.pdf",
    job_search_tags: [
      "Manufacturing Services Specialist",
      "MES Implementation",
      "Automation Engineer",
    ],
    preferences: {
      remote_only: false,
      work_models: ["remote", "hybrid"],
      visa_sponsorship: false,
      requires_sponsorship: false,
      target_zip: targetZip || "48307",
      target_city_state: targetCity || "Detroit, MI",
      location_radius_miles: 30,
      daily_application_limit: 20,
    },
    created_at: new Date().toISOString(),
  };

  config.profiles[finalKey] = newUserProfile;
  fs.writeFileSync(CONFIG.PERFIL_CONFIG_PATH, JSON.stringify(config, null, 2), "utf-8");

  // 4. Initialize User's isolated tracker database
  getTrackerForProfile(finalKey);

  // 5. Mark invitation as used
  const invites = loadInvitations();
  const inviteEntry = invites.find((i) => i.code.toUpperCase() === inviteCode.trim().toUpperCase());
  if (inviteEntry) {
    inviteEntry.used = true;
    inviteEntry.used_by = finalKey;
    inviteEntry.used_at = new Date().toISOString();
    saveInvitations(invites);
  }

  // 6. Create active session
  const session = createSession(finalKey, "user");

  return {
    success: true,
    token: session.token,
    profileKey: finalKey,
  };
}

// -------------------------------------------------------------
// Change Password / PIN Functionality
// -------------------------------------------------------------
export function changeUserSecret(
  profileKey: string,
  currentSecret: string,
  newSecret: string
): { success: boolean; error?: string } {
  initializeAdminProfileIfNeeded();

  const cleanKey = String(profileKey || "").trim();
  const cleanCurrent = String(currentSecret || "").trim();
  const cleanNew = String(newSecret || "").trim();

  if (!cleanKey) {
    return { success: false, error: "Profile key is required." };
  }
  if (!cleanCurrent) {
    return { success: false, error: "Current PIN or password is required." };
  }
  if (!cleanNew || cleanNew.length < 4) {
    return { success: false, error: "New PIN or password must be at least 4 characters." };
  }

  const config = loadMultiUserConfig();
  const profile = config.profiles[cleanKey];
  if (!profile) {
    return { success: false, error: `User profile "${cleanKey}" not found.` };
  }

  const auth = profile.auth;
  if (!auth || !auth.salt || (!auth.password_hash && !auth.pin_hash)) {
    return { success: false, error: "Profile does not have credentials configured." };
  }

  const hashToCheck = auth.password_hash || auth.pin_hash!;
  const isValid = verifySecret(cleanCurrent, hashToCheck, auth.salt);
  if (!isValid) {
    return { success: false, error: "Current PIN or password is incorrect." };
  }

  const { hash, salt } = hashSecret(cleanNew);
  profile.auth = {
    pin_hash: hash,
    password_hash: hash,
    salt,
  };

  fs.writeFileSync(CONFIG.PERFIL_CONFIG_PATH, JSON.stringify(config, null, 2), "utf-8");
  return { success: true };
}

