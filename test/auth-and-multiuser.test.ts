import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { ROOT_DIR } from "../src/config.js";
import {
  hashSecret,
  verifySecret,
  createInvitation,
  loadInvitations,
  validateInvitation,
  registerUser,
  loginUser,
  getSession,
  deleteSession,
  initializeAdminProfileIfNeeded,
  changeUserSecret,
} from "../src/services/auth.js";
import { getTrackerForProfile, getTrackerPathForProfile } from "../src/services/tracker.js";
import { loadMultiUserConfig } from "../src/configLoader.js";

test("Auth: Password and PIN hashing and verification", () => {
  const pin = "2026";
  const { hash, salt } = hashSecret(pin);
  assert.ok(hash && salt);
  assert.strictEqual(verifySecret(pin, hash, salt), true);
  assert.strictEqual(verifySecret("wrong_pin", hash, salt), false);
});

test("Auth: Admin profile credentials initialization", () => {
  initializeAdminProfileIfNeeded();
  const config = loadMultiUserConfig();
  const primary = config.profiles["primary_user"];
  assert.ok(primary);
  assert.strictEqual(primary.role, "admin");
  assert.ok(primary.auth?.salt);
});

test("Auth: Login with valid and invalid admin PIN", () => {
  const valid = loginUser("primary_user", "2026");
  assert.strictEqual(valid.success, true);
  assert.ok(valid.token);
  assert.strictEqual(valid.role, "admin");

  const session = getSession(valid.token);
  assert.ok(session);
  assert.strictEqual(session.profile_key, "primary_user");

  const invalid = loginUser("primary_user", "wrong_pin_9999");
  assert.strictEqual(invalid.success, false);
  assert.ok(invalid.error);
});

test("Auth: Admin creates invitation, validates, and registers a new user", () => {
  // 1. Create invitation
  const invite = createInvitation("primary_user", "colleague@test.com", "Test Colleague");
  assert.ok(invite.code.startsWith("INV-"));
  assert.strictEqual(invite.used, false);

  // 2. Validate invite
  const check = validateInvitation(invite.code);
  assert.strictEqual(check.valid, true);

  // 3. Register without valid invite
  const badReg = registerUser({
    inviteCode: "INV-INVALID-999",
    fullName: "Bad Actor",
    email: "bad@test.com",
    secret: "1234",
  });
  assert.strictEqual(badReg.success, false);

  // 4. Register with valid invite
  const testEmail = `test_${Date.now()}@example.com`;
  const reg = registerUser({
    inviteCode: invite.code,
    fullName: "Alice Wonder",
    email: testEmail,
    secret: "alice1234",
    targetCity: "Troy, MI",
    targetZip: "48084",
  });

  assert.strictEqual(reg.success, true);
  assert.ok(reg.profileKey);
  assert.ok(reg.token);

  // 5. Try reusing same invite code -> MUST be rejected
  const reuse = registerUser({
    inviteCode: invite.code,
    fullName: "Alice Clone",
    email: "clone@example.com",
    secret: "1234",
  });
  assert.strictEqual(reuse.success, false);
  assert.ok(reuse.error?.includes("already been used"));

  // 6. Login as Alice
  const aliceLogin = loginUser(testEmail, "alice1234");
  assert.strictEqual(aliceLogin.success, true);
  assert.strictEqual(aliceLogin.profileKey, reg.profileKey);

  // 7. Test changeUserSecret
  // Reject incorrect current password
  const badOldPass = changeUserSecret(reg.profileKey!, "wrongpass", "alice5678");
  assert.strictEqual(badOldPass.success, false);
  assert.ok(badOldPass.error?.includes("incorrect"));

  // Reject too short new password (< 4 chars)
  const shortPass = changeUserSecret(reg.profileKey!, "alice1234", "12");
  assert.strictEqual(shortPass.success, false);
  assert.ok(shortPass.error?.includes("at least 4 characters"));

  // Successfully change password
  const changeOk = changeUserSecret(reg.profileKey!, "alice1234", "newAlice2026");
  assert.strictEqual(changeOk.success, true);

  // Old password should fail now
  const oldLogin = loginUser(testEmail, "alice1234");
  assert.strictEqual(oldLogin.success, false);

  // New password should succeed
  const newLogin = loginUser(testEmail, "newAlice2026");
  assert.strictEqual(newLogin.success, true);
});

test("Tracker: Per-user job isolation prevents data leakage between users", () => {
  const userA = "test_user_alpha_" + Date.now();
  const userB = "test_user_beta_" + Date.now();

  const trackerA = getTrackerForProfile(userA);
  const trackerB = getTrackerForProfile(userB);

  // User A adds a job
  trackerA.upsertJob({
    job_id: "job-user-a-101",
    title: "Senior MES Automation Specialist",
    company: "Rockwell Partner A",
    location: "Detroit, MI",
    workplace_type: "Remote",
    status: "SUITABLE",
    discovered_at: new Date().toISOString(),
  });

  // Verify User A sees the job
  assert.ok(trackerA.getJob("job-user-a-101"));
  const dataA = trackerA.getData();
  assert.strictEqual(dataA.jobs.some((j) => j.job_id === "job-user-a-101"), true);

  // Verify User B does NOT see User A's job
  assert.strictEqual(trackerB.getJob("job-user-a-101"), undefined);
  const dataB = trackerB.getData();
  assert.strictEqual(dataB.jobs.some((j) => j.job_id === "job-user-a-101"), false);

  // Clean up test tracker files
  try {
    fs.unlinkSync(getTrackerPathForProfile(userA));
    fs.unlinkSync(getTrackerPathForProfile(userB));
  } catch {}
});

