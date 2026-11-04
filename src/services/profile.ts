import fs from "node:fs";
import * as yaml from "js-yaml";
import { CONFIG } from "../config.js";
import { CandidateProfile } from "../types.js";

let cachedProfile: CandidateProfile | null = null;
let lastMtime: number = 0;

export function getCandidateProfile(): CandidateProfile {
  if (!fs.existsSync(CONFIG.PROFILE_PATH)) {
    throw new Error(`Profile file not found at ${CONFIG.PROFILE_PATH}`);
  }

  const stat = fs.statSync(CONFIG.PROFILE_PATH);
  if (cachedProfile && stat.mtimeMs === lastMtime) {
    return cachedProfile;
  }

  const fileContent = fs.readFileSync(CONFIG.PROFILE_PATH, "utf8");
  const parsed = yaml.load(fileContent) as CandidateProfile;
  cachedProfile = parsed;
  lastMtime = stat.mtimeMs;
  return parsed;
}
