import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, "..");

export const CONFIG = {
  PORT: parseInt(process.env.PORT || "3000", 10),
  HOST: process.env.HOST || "0.0.0.0",
  
  // AI Server on Fedora APU (Vulkan GPU)
  AI_SERVER_URL: process.env.AI_SERVER_URL || "http://10.0.0.226:11435",
  AI_MODEL: process.env.AI_MODEL || "qwen3.5:9b",
  
  // File paths
  PROFILE_PATH: path.resolve(ROOT_DIR, process.env.PROFILE_PATH || "jobs/master_profile.yaml"),
  PERFIL_CONFIG_PATH: path.resolve(ROOT_DIR, process.env.PERFIL_CONFIG_PATH || "config/perfil.json"),
  RESUMES_DIR: path.resolve(ROOT_DIR, "assets/resumes"),
  RESUMES_OPTIMIZED_DIR: path.resolve(ROOT_DIR, "assets/resumes/optimized"),
  RESUMES_REPORTS_DIR: path.resolve(ROOT_DIR, "assets/resumes/reports"),
  TRACKER_PATH: path.resolve(ROOT_DIR, process.env.TRACKER_PATH || "jobs/tracker.json"),

  // LinkedIn MCP Execution command
  LINKEDIN_MCP_BIN: process.env.LINKEDIN_MCP_BIN || "uvx",
  LINKEDIN_MCP_PACKAGE: process.env.LINKEDIN_MCP_PACKAGE || "git+https://github.com/stickerdaniel/linkedin-mcp-server.git",

  // Suitability Threshold
  MIN_SCORE_THRESHOLD: parseFloat(process.env.MIN_SCORE_THRESHOLD || "7.0"),
};

