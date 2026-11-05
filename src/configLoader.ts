import fs from "node:fs";
import path from "node:path";
import { CONFIG, ROOT_DIR } from "./config.js";
import {
  MultiUserProfileConfig,
  UserProfileConfig,
  ActiveUserProfile,
} from "./types.js";

/**
 * Loads and validates the multi-user profile configuration from config/perfil.json
 */
export function loadMultiUserConfig(configPath: string = CONFIG.PERFIL_CONFIG_PATH): MultiUserProfileConfig {
  if (!fs.existsSync(configPath)) {
    throw new Error(`Profile configuration file not found at: ${configPath}`);
  }

  const raw = fs.readFileSync(configPath, "utf-8");
  let parsed: MultiUserProfileConfig;

  try {
    parsed = JSON.parse(raw);
  } catch (err: any) {
    throw new Error(`Failed to parse ${configPath} as JSON: ${err.message}`);
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error(`Invalid configuration format in ${configPath}: Expected an object.`);
  }

  if (!parsed.profiles || typeof parsed.profiles !== "object" || Object.keys(parsed.profiles).length === 0) {
    throw new Error(`Invalid configuration: "profiles" dictionary is missing or empty in ${configPath}.`);
  }

  // Determine active profile (environment variable can override config key)
  const activeKey = process.env.ACTIVE_PROFILE || parsed.active_profile;

  if (!activeKey) {
    throw new Error(`Invalid configuration: "active_profile" key is not defined in ${configPath}.`);
  }

  // Verification step: active_profile must match one of the profile keys
  const availableKeys = Object.keys(parsed.profiles);
  if (!availableKeys.includes(activeKey)) {
    throw new Error(
      `Configuration verification failed: active_profile "${activeKey}" does not match any profile defined under "profiles" [${availableKeys.join(", ")}].`
    );
  }

  parsed.active_profile = activeKey;
  return parsed;
}

/**
 * Resolves the absolute path to a resume file and checks if it exists.
 */
export function resolveResumePath(resumePath: string): { resolvedPath: string; exists: boolean } {
  const resolved = path.isAbsolute(resumePath)
    ? resumePath
    : path.resolve(ROOT_DIR, resumePath);

  const exists = fs.existsSync(resolved);
  return { resolvedPath: resolved, exists };
}

/**
 * Retrieves the currently active user profile with resolved resume paths and validation flags.
 */
export function getActiveUserProfile(
  overrideProfileKey?: string,
  configPath: string = CONFIG.PERFIL_CONFIG_PATH
): ActiveUserProfile {
  const config = loadMultiUserConfig(configPath);
  const targetKey = overrideProfileKey || config.active_profile;

  const profile = config.profiles[targetKey];
  if (!profile) {
    throw new Error(
      `Profile "${targetKey}" not found in configuration. Available profiles: ${Object.keys(config.profiles).join(", ")}`
    );
  }

  const { resolvedPath, exists } = resolveResumePath(profile.resume_path);

  return {
    ...profile,
    profile_key: targetKey,
    resolved_resume_path: resolvedPath,
    resume_exists: exists,
  };
}

/**
 * Extracts job search tags directly for the active user to bind into the search loop.
 */
export function getActiveSearchTags(
  overrideProfileKey?: string,
  configPath: string = CONFIG.PERFIL_CONFIG_PATH
): string[] {
  try {
    const active = getActiveUserProfile(overrideProfileKey, configPath);
    return Array.isArray(active.job_search_tags) ? active.job_search_tags : [];
  } catch (err: any) {
    console.warn(`[configLoader] Warning extracting search tags: ${err.message}`);
    return [];
  }
}

/**
 * Updates the active profile key in config/perfil.json
 */
export function setActiveProfile(
  newActiveKey: string,
  configPath: string = CONFIG.PERFIL_CONFIG_PATH
): MultiUserProfileConfig {
  const config = loadMultiUserConfig(configPath);
  const availableKeys = Object.keys(config.profiles);

  if (!availableKeys.includes(newActiveKey)) {
    throw new Error(
      `Cannot set active profile to "${newActiveKey}". Available profiles: ${availableKeys.join(", ")}`
    );
  }

  config.active_profile = newActiveKey;
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2), "utf-8");
  return config;
}

/**
 * Updates a user profile's preferences, metadata, search tags, or resume path in config/perfil.json.
 */
export function updateUserProfile(
  profileKey: string,
  updates: Partial<UserProfileConfig>,
  configPath: string = CONFIG.PERFIL_CONFIG_PATH
): MultiUserProfileConfig {
  const config = loadMultiUserConfig(configPath);
  if (!config.profiles[profileKey]) {
    throw new Error(
      `Cannot update profile "${profileKey}". Available profiles: ${Object.keys(config.profiles).join(", ")}`
    );
  }

  const existing = config.profiles[profileKey];

  if (updates.user_metadata) {
    existing.user_metadata = {
      ...existing.user_metadata,
      ...updates.user_metadata,
    };
  }

  if (updates.preferences) {
    existing.preferences = {
      ...existing.preferences,
      ...updates.preferences,
    };
  }

  if (Array.isArray(updates.job_search_tags)) {
    existing.job_search_tags = updates.job_search_tags.map((t) => String(t).trim()).filter(Boolean);
  }

  if (updates.resume_path !== undefined) {
    existing.resume_path = updates.resume_path;
  }

  if (updates.linkedin_auth) {
    existing.linkedin_auth = {
      ...existing.linkedin_auth,
      ...updates.linkedin_auth,
    };
  }

  config.profiles[profileKey] = existing;
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2), "utf-8");
  return config;
}

/**
 * Appends new search tags to a user profile in config/perfil.json without duplicating existing ones.
 */
export function addTagsToProfile(
  profileKey: string,
  newTags: string[],
  configPath: string = CONFIG.PERFIL_CONFIG_PATH
): { updated_tags: string[]; added_count: number; added_tags: string[] } {
  const config = loadMultiUserConfig(configPath);
  if (!config.profiles[profileKey]) {
    throw new Error(
      `Cannot add tags to profile "${profileKey}". Available profiles: ${Object.keys(config.profiles).join(", ")}`
    );
  }

  const existing = config.profiles[profileKey];
  const currentTags: string[] = Array.isArray(existing.job_search_tags)
    ? [...existing.job_search_tags]
    : [];

  const added: string[] = [];
  for (const rawTag of newTags) {
    const trimmed = String(rawTag || "").trim();
    if (!trimmed) continue;
    const exists = currentTags.some((t) => t.toLowerCase() === trimmed.toLowerCase());
    if (!exists) {
      currentTags.push(trimmed);
      added.push(trimmed);
    }
  }

  existing.job_search_tags = currentTags;
  config.profiles[profileKey] = existing;
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2), "utf-8");

  return {
    updated_tags: currentTags,
    added_count: added.length,
    added_tags: added,
  };
}


