import fs from "node:fs";
import * as yaml from "js-yaml";
import { CONFIG } from "../config.js";
import { CandidateProfile } from "../types.js";
import { getActiveUserProfile } from "../configLoader.js";

let cachedProfile: CandidateProfile | null = null;
let lastMtime: number = 0;

export function getCandidateProfile(overrideProfileKey?: string): CandidateProfile {
  if (!fs.existsSync(CONFIG.PROFILE_PATH)) {
    throw new Error(`Profile file not found at ${CONFIG.PROFILE_PATH}`);
  }

  const stat = fs.statSync(CONFIG.PROFILE_PATH);
  let parsed: CandidateProfile;

  if (cachedProfile && stat.mtimeMs === lastMtime) {
    parsed = JSON.parse(JSON.stringify(cachedProfile));
  } else {
    const fileContent = fs.readFileSync(CONFIG.PROFILE_PATH, "utf8");
    cachedProfile = yaml.load(fileContent) as CandidateProfile;
    parsed = JSON.parse(JSON.stringify(cachedProfile));
    lastMtime = stat.mtimeMs;
  }

  // If multi-user perfil.json is configured, dynamically merge active user info
  try {
    if (fs.existsSync(CONFIG.PERFIL_CONFIG_PATH)) {
      const activeUser = getActiveUserProfile(overrideProfileKey);
      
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
        const hasVisaReq = Boolean(prefs.visa_sponsorship ?? prefs.requires_sponsorship);
        const isNationwide = Boolean(
          prefs.nationwide_us ||
          prefs.target_city_state === "United States" ||
          (hasVisaReq && (!prefs.work_models || prefs.work_models.length === 0 || prefs.target_city_state === "United States"))
        );

        if (prefs.remote_only) {
          parsed.work_preferences.target_location = "100% Remote";
          parsed.work_preferences.strict_location_constraint =
            "Candidate requires 100% Remote roles only. Strictly REJECT any position requiring on-site or hybrid presence outside home office.";
          parsed.search_criteria.target_locations = ["Remote"];
        } else if (isNationwide) {
          parsed.work_preferences.nationwide_us = true;
          parsed.work_preferences.target_location = "United States (Any Location / Nationwide with Visa Sponsorship)";
          parsed.work_preferences.strict_location_constraint =
            "Candidate is seeking opportunities at ANY location in the United States (all 50 US States, Remote, Hybrid, or On-site with relocation/sponsorship). Roles MUST be located in the United States and MUST be open to or support visa sponsorship (H-1B, TN, Green Card). Strictly REJECT any role located outside the United States or any role explicitly barring visa sponsorship / requiring US citizenship without sponsorship.";
          parsed.search_criteria.target_locations = ["United States", "Remote"];
        } else {
          const modelListDesc = (parsed.work_preferences.work_models || ["remote", "hybrid"]).join(", ");
          parsed.work_preferences.target_location = `${activeUser.user_metadata?.location || "Rochester Hills, MI"} (${zip}) / ${cityState} or 100% Remote`;
          parsed.work_preferences.strict_location_constraint =
            `Candidate is strictly based in ${cityState} area (${zip}). Allowed work models: ${modelListDesc}. Roles MUST be either 100% REMOTE, or HYBRID / ON-SITE located in ${cityState} metropolitan area. Strictly REJECT any hybrid or on-site position located outside this target region.`;
          parsed.search_criteria.target_locations = ["Remote", cityState];
        }

        if (prefs.daily_application_limit) {
          parsed.work_preferences.daily_application_limit = prefs.daily_application_limit;
        }

        if (prefs.visa_sponsorship !== undefined || prefs.requires_sponsorship !== undefined) {
          const val = Boolean(prefs.visa_sponsorship ?? prefs.requires_sponsorship);
          parsed.work_preferences.requires_sponsorship = val;
          parsed.work_preferences.visa_sponsorship = val;
        }

        if (Array.isArray(prefs.company_blacklist)) {
          parsed.search_criteria.company_blacklist = [...prefs.company_blacklist];
        }
      }
    }
  } catch (err: any) {
    console.warn(`[ProfileService] Note: Using master_profile.yaml directly (${err.message})`);
  }

  return parsed;
}

export * from "../configLoader.js";
