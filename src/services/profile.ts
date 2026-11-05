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

      // Bind job_search_tags strictly from active user profile configuration (no hardcoded fallback leakage)
      if (Array.isArray(activeUser.job_search_tags) && activeUser.job_search_tags.length > 0) {
        parsed.search_criteria.keywords = [...activeUser.job_search_tags];
      }

      // Handle preferences
      if (activeUser.preferences) {
        const prefs = activeUser.preferences;
        if (prefs.work_models && Array.isArray(prefs.work_models)) {
          parsed.work_preferences.work_models = prefs.work_models;
        } else if (prefs.remote_only) {
          parsed.work_preferences.work_models = ["remote"];
        }

        const zip = prefs.target_zip || "48307";
        const cityState = prefs.target_city_state || "Detroit, MI";
        const radius = prefs.location_radius_miles || 30;

        if (prefs.remote_only) {
          parsed.work_preferences.target_location = "100% Remote";
          parsed.work_preferences.strict_location_constraint =
            "Candidate requires 100% Remote roles only. Strictly REJECT any position requiring on-site or hybrid presence outside home office.";
          parsed.search_criteria.target_locations = ["Remote"];
        } else if (prefs.nationwide || prefs.work_models?.includes("onsite")) {
          parsed.work_preferences.target_location = `United States (Nationwide) / Home Base: ${activeUser.user_metadata?.location || "Rochester Hills, MI"}`;
          parsed.work_preferences.strict_location_constraint =
            `Candidate is open to Remote, Hybrid, or Onsite roles across the United States. Home base is ${activeUser.user_metadata?.location || "Rochester Hills, MI"} (ZIP: ${zip}), but candidate welcomes high-compatibility MES and manufacturing engineering opportunities nationwide.`;
          parsed.search_criteria.target_locations = ["Remote", "United States", cityState];
        } else {
          parsed.work_preferences.target_location = `${activeUser.user_metadata?.location || "Rochester Hills, MI"} (${zip}) / ${cityState}`;
          parsed.work_preferences.strict_location_constraint =
            `Candidate is strictly based in ${activeUser.user_metadata?.location || "Rochester Hills, MI"} (ZIP: ${zip}). Must be 100% Remote OR Hybrid within a ${radius}-mile radius of ${zip} (${cityState} metropolitan area). Strictly REJECT any position requiring on-site outside this metropolitan radius.`;
          parsed.search_criteria.target_locations = ["Remote", cityState];
        }

        if (prefs.daily_application_limit) {
          parsed.work_preferences.daily_application_limit = prefs.daily_application_limit;
        }
      }
    }
  } catch (err: any) {
    console.warn(`[ProfileService] Note: Using master_profile.yaml directly (${err.message})`);
  }

  return parsed;
}

export * from "../configLoader.js";
