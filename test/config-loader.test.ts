import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import {
  loadMultiUserConfig,
  getActiveUserProfile,
  getActiveSearchTags,
  resolveResumePath,
  updateUserProfile,
  addTagsToProfile,
} from "../src/configLoader.js";
import { getCandidateProfile } from "../src/services/profile.js";

test("loadMultiUserConfig loads and validates config/perfil.json", () => {
  const config = loadMultiUserConfig();
  assert.ok(config, "Config should load successfully");
  assert.strictEqual(config.active_profile, "primary_user");
  assert.ok(config.profiles.primary_user, "primary_user profile must exist");
  assert.ok(config.profiles.secondary_user, "secondary_user profile must exist");
});

test("loadMultiUserConfig enforces active_profile key verification", () => {
  const tempConfigPath = path.resolve("./config/test_invalid_perfil.json");
  const invalidConfig = {
    active_profile: "non_existent_user",
    profiles: {
      primary_user: {
        user_metadata: { full_name: "Test" },
        linkedin_auth: { username: "u", password: "p" },
        resume_path: "./assets/resumes/latest_resume.pdf",
        job_search_tags: ["Test Tag"],
        preferences: { remote_only: true },
      },
    },
  };

  fs.writeFileSync(tempConfigPath, JSON.stringify(invalidConfig, null, 2));

  try {
    assert.throws(
      () => loadMultiUserConfig(tempConfigPath),
      /Configuration verification failed/
    );
  } finally {
    if (fs.existsSync(tempConfigPath)) {
      fs.unlinkSync(tempConfigPath);
    }
  }
});

test("getActiveUserProfile extracts metadata, credentials, tags, and verifies resume", () => {
  const activeUser = getActiveUserProfile("primary_user");
  assert.strictEqual(activeUser.profile_key, "primary_user");
  assert.strictEqual(activeUser.user_metadata.full_name, "Jose Adrian Ruiz Diaz");
  assert.strictEqual(activeUser.linkedin_auth.username, "adrian_ruiz@hotmail.com");
  assert.ok(Array.isArray(activeUser.job_search_tags));
  assert.ok(activeUser.job_search_tags.includes("Manufacturing Lead Services Specialist"));
  assert.ok(activeUser.job_search_tags.includes("MES Solutions Implementation"));
  
  // Verify resume
  assert.strictEqual(activeUser.resume_exists, true, "Resume PDF must exist on disk");
  assert.ok(activeUser.resolved_resume_path.endsWith(".pdf"));
  assert.ok(activeUser.resolved_resume_path.includes("assets/resumes/"));
});

test("getActiveUserProfile supports secondary_user", () => {
  const secondary = getActiveUserProfile("secondary_user");
  assert.strictEqual(secondary.profile_key, "secondary_user");
  assert.strictEqual(secondary.user_metadata.full_name, "Colleague Name");
  assert.strictEqual(secondary.resume_exists, true);
  assert.ok(secondary.job_search_tags.includes("Project Manager"));
});

test("getActiveSearchTags extracts tags for query engine", () => {
  const tags = getActiveSearchTags("primary_user");
  assert.ok(tags.length >= 4);
  assert.ok(tags.includes("Automation Engineer"));
});

test("getCandidateProfile integrates active user search tags and metadata", () => {
  const candidate = getCandidateProfile();
  assert.strictEqual(candidate.candidate.name, "Jose Adrian Ruiz Diaz");
  assert.ok(candidate.search_criteria.keywords.includes("Manufacturing Lead Services Specialist"));
  assert.ok(candidate.search_criteria.keywords.includes("MES Solutions Implementation"));
});

test("updateUserProfile modifies preferences and location targeting", () => {
  const updated = updateUserProfile("primary_user", {
    preferences: {
      remote_only: false,
      work_models: ["remote", "hybrid"],
      target_zip: "48307",
      target_city_state: "Detroit, MI",
      location_radius_miles: 30,
    },
  });

  assert.strictEqual(updated.profiles.primary_user.preferences.target_zip, "48307");
  assert.deepStrictEqual(updated.profiles.primary_user.preferences.work_models, ["remote", "hybrid"]);
  assert.strictEqual(updated.profiles.primary_user.preferences.location_radius_miles, 30);
});

test("addTagsToProfile appends recommended tags without duplicating existing ones", () => {
  const tempConfigPath = path.resolve("./config/test_add_tags_perfil.json");
  const baseConfig = loadMultiUserConfig();
  fs.writeFileSync(tempConfigPath, JSON.stringify(baseConfig, null, 2), "utf-8");

  try {
    const result = addTagsToProfile("primary_user", [
      "GE Proficy Plant Applications",
      "Siemens SIMATIC IT",
      "Rockwell FactoryTalk",
      "Automation Engineer", // duplicate, should be skipped
    ], tempConfigPath);

    assert.ok(result.updated_tags.includes("GE Proficy Plant Applications"));
    assert.ok(result.updated_tags.includes("Rockwell FactoryTalk"));
    assert.strictEqual(result.added_count, 3); // GE Proficy, Siemens SIMATIC IT, Rockwell FactoryTalk are newly added

    // Calling again with the same tags should return added_count: 0
    const repeat = addTagsToProfile("primary_user", [
      "GE Proficy Plant Applications",
      "Rockwell FactoryTalk",
    ], tempConfigPath);
    assert.strictEqual(repeat.added_count, 0);
  } finally {
    if (fs.existsSync(tempConfigPath)) {
      fs.unlinkSync(tempConfigPath);
    }
  }
});


