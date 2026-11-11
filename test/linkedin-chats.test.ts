import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ChatService } from "../src/services/chat.js";
import { AIService } from "../src/services/ai.js";
import { CandidateProfile } from "../src/types.js";

const TEST_CHATS_PATH = path.resolve(process.cwd(), "data", "test_linkedin_chats.json");

const mockProfile: CandidateProfile = {
  candidate: {
    name: "Jose Adrian Ruiz Diaz",
    title: "Senior MES Consultant / Manufacturing Integration Lead",
    location: "Rochester Hills, MI 48307",
    experience_years: 16,
  },
  platforms: ["Siemens SIMATIC IT / Opcenter", "GE Proficy Plant Applications", "Rockwell FactoryTalk"],
  skills: ["MES", "SCADA", "Kepware OPC UA", "SAP ERP", "SQL Server"],
  constraints: {
    strictly_remote_or_hybrid_within_miles: 30,
    reject_onsite_outside_michigan: true,
  },
} as any;

test("LinkedIn Chats: ChatService initializes seed conversations and filters by unread and inmail", () => {
  if (fs.existsSync(TEST_CHATS_PATH)) fs.unlinkSync(TEST_CHATS_PATH);

  const service = new ChatService(TEST_CHATS_PATH);
  const allThreads = service.getThreads("all");
  assert.ok(allThreads.length >= 4, "Should initialize at least 4 seed recruiter threads");

  const unreadThreads = service.getThreads("unread");
  assert.ok(unreadThreads.length > 0, "Should have unread conversations");
  for (const t of unreadThreads) {
    assert.strictEqual(t.unread, true);
  }

  const inmailThreads = service.getThreads("inmail");
  assert.ok(inmailThreads.length > 0, "Should have inmail threads");
  for (const t of inmailThreads) {
    assert.strictEqual(t.is_inmail, true);
  }

  // Search filter
  const siemensSearch = service.getThreads("all", "Siemens");
  assert.ok(siemensSearch.length >= 1, "Should find Siemens recruiter thread");
  assert.strictEqual(siemensSearch[0].participant_company, "Siemens");

  if (fs.existsSync(TEST_CHATS_PATH)) fs.unlinkSync(TEST_CHATS_PATH);
});

test("LinkedIn Chats: Getting a thread marks it as read and message addition persists", () => {
  if (fs.existsSync(TEST_CHATS_PATH)) fs.unlinkSync(TEST_CHATS_PATH);

  const service = new ChatService(TEST_CHATS_PATH);
  const thread = service.getThread("thread-siemens-001", true);
  assert.ok(thread, "Thread should exist");
  assert.strictEqual(thread?.unread, false, "Mark as read should set unread to false");

  const newMsg = service.addMessage("thread-siemens-001", {
    sender_name: "Jose Adrian Ruiz Diaz",
    is_from_candidate: true,
    text: "Hi Sarah, thank you for reaching out! I would love to review the JD.",
    status: "sent",
  });

  assert.ok(newMsg.id.startsWith("msg-"));
  assert.strictEqual(newMsg.is_from_candidate, true);

  const reloaded = service.getThread("thread-siemens-001", false);
  assert.strictEqual(reloaded?.last_message, "Hi Sarah, thank you for reaching out! I would love to review the JD.");
  assert.strictEqual(reloaded?.messages.at(-1)?.text, newMsg.text);

  if (fs.existsSync(TEST_CHATS_PATH)) fs.unlinkSync(TEST_CHATS_PATH);
});

test("LinkedIn Chats: AIService generates response drafts for different tones", async () => {
  const aiService = new AIService();

  const history = [
    {
      sender_name: "Sarah Jenkins",
      is_from_candidate: false,
      text: "We have an open Lead MES Solutions Consultant role supporting plant floor digital transformation in Auburn Hills, MI (hybrid 2 days/week). Would you have 15 minutes to connect?",
    },
  ];

  // Test professional tone
  const draftProf = await aiService.generateChatReply({
    threadHistory: history,
    candidateProfile: mockProfile,
    tone: "professional",
  });

  assert.ok(draftProf.success);
  assert.ok(draftProf.draft_reply.length > 20);
  assert.strictEqual(draftProf.tone, "professional");

  // Test compensation tone
  const draftComp = await aiService.generateChatReply({
    threadHistory: history,
    candidateProfile: mockProfile,
    tone: "compensation",
  });

  assert.ok(draftComp.success);
  assert.ok(draftComp.draft_reply.length > 20);
  assert.strictEqual(draftComp.tone, "compensation");

  // Test decline tone
  const draftDecline = await aiService.generateChatReply({
    threadHistory: history,
    candidateProfile: mockProfile,
    tone: "decline",
  });

  assert.ok(draftDecline.success);
  assert.ok(draftDecline.draft_reply.length > 20);
  assert.strictEqual(draftDecline.tone, "decline");
});

