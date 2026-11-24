import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { formatTailoredResumeFilename } from "../dist/services/resumeEngine.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const OPTIMIZED_DIR = path.resolve(ROOT_DIR, "assets/resumes/optimized");

console.log("=== Migrating Tailored Resume Filenames ===\n");

const trackerFiles = [
  path.resolve(ROOT_DIR, "jobs/tracker.json"),
  path.resolve(ROOT_DIR, "jobs/trackers/primary_user.json"),
];

for (const tf of trackerFiles) {
  if (!fs.existsSync(tf)) continue;
  console.log(`Processing ${tf}...`);
  try {
    const raw = fs.readFileSync(tf, "utf8");
    const data = JSON.parse(raw);
    let modified = false;

    for (const job of data.jobs || []) {
      const hasTailored = Boolean(job.tailored?.tailored_resume_filename || job.tailored_resume_path);
      if (!hasTailored) continue;

      const currentFilename = job.tailored?.tailored_resume_filename || (job.tailored_resume_path ? path.basename(job.tailored_resume_path) : "");
      if (currentFilename.startsWith("tailored_template_") || currentFilename.startsWith("tailored_")) {
        const candidateName = "Jose Adrian Ruiz";
        const date = job.tailored?.tailored_at || job.tailored?.generated_at ? new Date(job.tailored.tailored_at || job.tailored.generated_at) : new Date();
        const newFilename = formatTailoredResumeFilename(candidateName, job.company, date);
        const newPath = path.join(OPTIMIZED_DIR, newFilename);

        console.log(`- Job ${job.job_id || job.id} (${job.company}): ${currentFilename} -> ${newFilename}`);

        // If old file exists on disk, copy to new filename so both work
        const oldPath = job.tailored?.tailored_resume_path || job.tailored_resume_path;
        if (oldPath && fs.existsSync(oldPath)) {
          if (!fs.existsSync(newPath)) {
            fs.copyFileSync(oldPath, newPath);
            console.log(`  Copied physical PDF file to: ${newPath}`);
          }
        }

        job.tailored_resume_filename = newFilename;
        job.tailored_resume_path = newPath;
        if (job.tailored) {
          job.tailored.tailored_resume_filename = newFilename;
          job.tailored.tailored_resume_path = newPath;
        }
        modified = true;
      }
    }

    if (modified) {
      fs.writeFileSync(tf, JSON.stringify(data, null, 2), "utf8");
      console.log(`✅ Saved updated tracker: ${tf}\n`);
    } else {
      console.log(`ℹ️ No legacy filenames needed migration in ${tf}\n`);
    }
  } catch (err) {
    console.error(`Error processing ${tf}:`, err.message);
  }
}

console.log("Migration completed.");
