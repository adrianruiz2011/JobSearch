#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pythonScript = path.resolve(__dirname, "linkedin_patchright_login.py");

// Candidates for python with patchright
const pythonCandidates = [
  "/Users/adrian/.cache/uv/archive-v0/Z2Vzh2oUIi0z-ZNQ/bin/python",
  "/Users/adrian/.cache/uv/environments-v2/47834b93bbec0e00/9a8be2c36da91a5d/bin/python",
  "python3",
];

let selectedPython = pythonCandidates.find((p) => fs.existsSync(p)) || "python3";

console.log("=======================================================");
console.log("🚀 Launching LinkedIn Interactive Browser Login");
console.log(`🐍 Python engine: ${selectedPython}`);
console.log("=======================================================\n");

const child = spawn(selectedPython, [pythonScript], {
  stdio: "inherit",
  env: process.env,
});

child.on("exit", (code) => {
  process.exit(code || 0);
});
