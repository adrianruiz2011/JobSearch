import fs from "node:fs";
import * as yaml from "js-yaml";
import { CONFIG } from "../config.js";
import { CandidateProfile } from "../types.js";
import { getActiveUserProfile } from "../configLoader.js";

let cachedProfile: CandidateProfile | null = null;
let lastMtime: number = 0;

export function getCandidateProfile(): CandidateProfile {
  if (!fs.existsSync(CONFIG.PROFILE_PATH)) {
    throw new Error(`Profile file not found at ${CONFIG.PROFILE_PATH}`);
  }

  const stat = fs.statSync(CONFIG.PROFILE_PATH);
  let parsed: CandidateProfile;

  if (cachedProfile && stat.mtimeMs === lastMtime) {
    parsed = { ...cachedProfile };
  } else {
    const fileContent = fs.readFileSync(CONFIG.PROFILE_PATH, "utf8");
    parsed = yaml.load(fileContent) as CandidateProfile;
    cachedProfile = parsed;
    lastMtime = stat.mtimeMs;
  }

  // If multi-user perfil.json is configured, dynamically merge active user info
  try {
    if (fs.existsSync(CONFIG.PERFIL_CONFIG_PATH)) {
      const activeUser = getActiveUserProfile();
      
      if (activeUser.user_metadata) {
        if (activeUser.user_metadata.full_name) {
          parsed.candidate.name = activeUser.user_metadata.full_name;
        }
        if (activeUser.user_metadata.email) {
          parsed.candidate.email = activeUser.user_metadata.email;
        }
        if (activeUser.user_metadata.phone) {
          parsed.candidate.phone = activeUser.user_metadata.phone;
        }
        if (activeUser.user_metadata.location) {
          parsed.candidate.location = activeUser.user_metadata.location;
        }
      }

      // Bind job_search_tags from config into search_criteria.keywords
      if (Array.isArray(activeUser.job_search_tags) && activeUser.job_search_tags.length > 0) {
        parsed.search_criteria.keywords = [
          ...activeUser.job_search_tags,
          ...parsed.search_criteria.keywords.filter(
            (kw) => !activeUser.job_search_tags.includes(kw)
          ),
        ];
      }

      // Handle preferences
      if (activeUser.preferences) {
        if (activeUser.preferences.remote_only) {
          parsed.work_preferences.work_models = ["remote"];
        }
        if (activeUser.preferences.target_zip) {
          parsed.work_preferences.target_location = `${activeUser.user_metadata.location || "Rochester, MI"} (${activeUser.preferences.target_zip})`;
        }
      }
    }
  } catch (err: any) {
    console.warn(`[ProfileService] Note: Using master_profile.yaml directly (${err.message})`);
  }

  return parsed;
}

export * from "../configLoader.js";
