import fs from "node:fs";
import path from "node:path";
import { LinkedInChatThread, LinkedInChatMessage } from "../types.js";
import { LinkedInMcpClient } from "./linkedin.js";
import { ROOT_DIR } from "../config.js";
import { linkedInSessionManager } from "./linkedinSession.js";

const CHATS_FILE_PATH = path.resolve(process.cwd(), "data", "linkedin_chats.json");

function getInitialSeedThreads(): LinkedInChatThread[] {
  const now = Date.now();
  return [
    {
      thread_id: "thread-siemens-001",
      participant_name: "Sarah Jenkins",
      participant_headline: "Senior Talent Acquisition Partner | Digital Industries Software",
      participant_company: "Siemens",
      participant_avatar: "SJ",
      participant_profile_url: "https://www.linkedin.com/in/sarah-jenkins-siemens",
      last_message: "Hi Adrian, I noticed your background in Siemens Opcenter / SIMATIC IT and Kepware in Michigan. We have a Lead MES Solutions Consultant role in Auburn Hills. Would you be open to a 15-min call this week?",
      last_message_at: new Date(now - 1000 * 60 * 35).toISOString(), // 35m ago
      unread: true,
      is_inmail: true,
      messages: [
        {
          id: "m-101",
          sender_name: "Sarah Jenkins",
          sender_headline: "Senior Talent Acquisition Partner at Siemens",
          is_from_candidate: false,
          text: "Hi Jose Adrian, I came across your profile while searching for senior MES leaders in the Detroit area. Your 16+ years delivering Siemens Opcenter and SIMATIC IT implementations for automotive manufacturing really caught our eye.",
          timestamp: new Date(now - 1000 * 60 * 45).toISOString(),
          status: "read",
        },
        {
          id: "m-102",
          sender_name: "Sarah Jenkins",
          sender_headline: "Senior Talent Acquisition Partner at Siemens",
          is_from_candidate: false,
          text: "We are currently staffing a high-priority Lead MES Solutions Consultant engagement supporting plant floor digital transformation in Auburn Hills, MI (hybrid 2 days/week). Would you have 15 minutes this Thursday or Friday to connect?",
          timestamp: new Date(now - 1000 * 60 * 35).toISOString(),
          status: "delivered",
        },
      ],
    },
    {
      thread_id: "thread-deloitte-002",
      participant_name: "Marcus Vance",
      participant_headline: "Managing Director | Smart Manufacturing & MES Advisory",
      participant_company: "Deloitte",
      participant_avatar: "MV",
      participant_profile_url: "https://www.linkedin.com/in/marcus-vance-deloitte",
      last_message: "Great to connect Jose. The client is a major OEM in Detroit. Let me know if the rate range works for you.",
      last_message_at: new Date(now - 1000 * 60 * 60 * 3).toISOString(), // 3h ago
      unread: false,
      is_inmail: false,
      messages: [
        {
          id: "m-201",
          sender_name: "Marcus Vance",
          sender_headline: "Managing Director at Deloitte",
          is_from_candidate: false,
          text: "Hello Adrian, Deloitte's Smart Manufacturing practice is ramping up our Detroit Smart Factory initiative. We need an MES Subject Matter Expert with deep GE Proficy Plant Applications and SAP ERP integration expertise.",
          timestamp: new Date(now - 1000 * 60 * 60 * 24).toISOString(),
          status: "read",
        },
        {
          id: "m-202",
          sender_name: "Jose Adrian Ruiz Diaz",
          sender_headline: "Senior MES Consultant / Manufacturing Integration Lead",
          is_from_candidate: true,
          text: "Hi Marcus, thank you for reaching out. Yes, I have led multiple enterprise rollouts integrating GE Proficy with plant floor PLCs and SAP PP/MM across automotive facilities in Michigan. Could you share the JD and the work model?",
          timestamp: new Date(now - 1000 * 60 * 60 * 18).toISOString(),
          status: "read",
        },
        {
          id: "m-203",
          sender_name: "Marcus Vance",
          sender_headline: "Managing Director at Deloitte",
          is_from_candidate: false,
          text: "Great to connect Jose. The client is a major OEM in Detroit. It is hybrid with 2 days on-site in Warren, MI and 3 days remote. Budget is $150k - $175k base or $95/hr C2C. Let me know if the rate range works for you.",
          timestamp: new Date(now - 1000 * 60 * 60 * 3).toISOString(),
          status: "delivered",
        },
      ],
    },
    {
      thread_id: "thread-rockwell-003",
      participant_name: "Emily Chen",
      participant_headline: "Principal Automation Recruiter | Connected Enterprise Services",
      participant_company: "Rockwell Automation",
      participant_avatar: "EC",
      participant_profile_url: "https://www.linkedin.com/in/emily-chen-rockwell",
      last_message: "Can you confirm your availability for a 100% remote FactoryTalk ProductionCentre deployment?",
      last_message_at: new Date(now - 1000 * 60 * 60 * 22).toISOString(), // 22h ago
      unread: true,
      is_inmail: true,
      messages: [
        {
          id: "m-301",
          sender_name: "Emily Chen",
          sender_headline: "Principal Automation Recruiter at Rockwell",
          is_from_candidate: false,
          text: "Hi Adrian, I'm reaching out from Rockwell Automation's Connected Enterprise team. We are expanding our remote consulting bench for FactoryTalk ProductionCentre and Plex MES deployments. Can you confirm your availability for a 100% remote contract or direct-hire role?",
          timestamp: new Date(now - 1000 * 60 * 60 * 22).toISOString(),
          status: "delivered",
        },
      ],
    },
    {
      thread_id: "thread-capgemini-004",
      participant_name: "David Morales",
      participant_headline: "Director of Talent Acquisition | Industry X & IoT",
      participant_company: "Capgemini",
      participant_avatar: "DM",
      participant_profile_url: "https://www.linkedin.com/in/david-morales-capgemini",
      last_message: "Thanks for the quick response. I've sent the calendar invite for Tuesday at 11:00 AM EST.",
      last_message_at: new Date(now - 1000 * 60 * 60 * 48).toISOString(), // 2d ago
      unread: false,
      is_inmail: false,
      messages: [
        {
          id: "m-401",
          sender_name: "David Morales",
          sender_headline: "Director of Talent Acquisition at Capgemini",
          is_from_candidate: false,
          text: "Hi Adrian, would you be interested in speaking about our Manufacturing Systems Integration practice in Detroit? We are leading several battery and EV plant digital transformation projects.",
          timestamp: new Date(now - 1000 * 60 * 60 * 72).toISOString(),
          status: "read",
        },
        {
          id: "m-402",
          sender_name: "Jose Adrian Ruiz Diaz",
          sender_headline: "Senior MES Consultant",
          is_from_candidate: true,
          text: "Hi David, I am interested. I have extensive experience in battery & assembly MES architectures. Tuesday late morning works well for an introductory chat.",
          timestamp: new Date(now - 1000 * 60 * 60 * 50).toISOString(),
          status: "read",
        },
        {
          id: "m-403",
          sender_name: "David Morales",
          sender_headline: "Director of Talent Acquisition at Capgemini",
          is_from_candidate: false,
          text: "Thanks for the quick response. I've sent the calendar invite for Tuesday at 11:00 AM EST. Looking forward to speaking!",
          timestamp: new Date(now - 1000 * 60 * 60 * 48).toISOString(),
          status: "read",
        },
      ],
    },
  ];
}

export class ChatService {
  private filePath: string;
  private threads: LinkedInChatThread[] = [];

  constructor(customPath?: string) {
    this.filePath = customPath || CHATS_FILE_PATH;
    this.load();
  }

  private load(): void {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, "utf-8");
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.threads = parsed;
          return;
        }
      }

      // Initialize with realistic initial recruiter dialogues
      this.threads = getInitialSeedThreads();
      this.save();
    } catch (err: any) {
      console.warn(`[ChatService] Failed to load ${this.filePath}:`, err.message);
      this.threads = getInitialSeedThreads();
    }
  }

  private save(): void {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.filePath, JSON.stringify(this.threads, null, 2), "utf-8");
    } catch (err: any) {
      console.error(`[ChatService] Failed to save ${this.filePath}:`, err.message);
    }
  }

  public getThreads(filter?: "all" | "unread" | "inmail", searchQuery?: string): LinkedInChatThread[] {
    let list = [...this.threads];

    if (filter === "unread") {
      list = list.filter((t) => t.unread);
    } else if (filter === "inmail") {
      list = list.filter((t) => t.is_inmail);
    }

    if (searchQuery && searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (t) =>
          t.participant_name.toLowerCase().includes(q) ||
          t.participant_headline.toLowerCase().includes(q) ||
          (t.participant_company && t.participant_company.toLowerCase().includes(q)) ||
          t.last_message.toLowerCase().includes(q)
      );
    }

    // Sort by most recent message descending
    list.sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime());
    return list;
  }

  public getThread(threadId: string, markAsRead: boolean = true): LinkedInChatThread | null {
    const thread = this.threads.find((t) => t.thread_id === threadId);
    if (!thread) return null;

    if (markAsRead && thread.unread) {
      thread.unread = false;
      this.save();
    }
    return thread;
  }

  public addMessage(
    threadId: string,
    message: { text: string; sender_name: string; is_from_candidate: boolean; status?: "sent" | "delivered" | "read" }
  ): LinkedInChatMessage {
    let thread = this.threads.find((t) => t.thread_id === threadId);
    const nowIso = new Date().toISOString();

    if (!thread) {
      // Create new thread if not found
      thread = {
        thread_id: threadId,
        participant_name: message.is_from_candidate ? "Recruiter" : message.sender_name,
        participant_headline: "LinkedIn Professional",
        last_message: message.text,
        last_message_at: nowIso,
        unread: !message.is_from_candidate,
        is_inmail: false,
        messages: [],
      };
      this.threads.unshift(thread);
    }

    const newMessage: LinkedInChatMessage = {
      id: "msg-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
      sender_name: message.sender_name,
      is_from_candidate: message.is_from_candidate,
      text: message.text.trim(),
      timestamp: nowIso,
      status: message.status || (message.is_from_candidate ? "sent" : "delivered"),
    };

    thread.messages.push(newMessage);
    thread.last_message = newMessage.text;
    thread.last_message_at = nowIso;
    if (message.is_from_candidate) {
      thread.unread = false;
    }

    this.save();
    return newMessage;
  }

  /**
   * Sync inbox conversations from live LinkedIn (Voyager API or LinkedIn MCP).
   */
  public async syncWithLinkedInMcp(linkedinClient: LinkedInMcpClient): Promise<{
    synced_count: number;
    total_count: number;
    mcp_status: string;
    notice?: string;
  }> {
    let mcpConversations: any[] = [];
    let fetchMethod = "none";
    let failureReason = "";

    // 1. Try Voyager API direct sync first (fast, resilient, authentic LinkedIn messages)
    try {
      const voyagerThreads = await linkedInSessionManager.fetchVoyagerConversations(25);
      if (Array.isArray(voyagerThreads) && voyagerThreads.length > 0) {
        mcpConversations = voyagerThreads;
        fetchMethod = "voyager_api";
      }
    } catch (voyagerErr: any) {
      failureReason = voyagerErr.message;
    }

    // 2. Try LinkedIn MCP if Voyager returned nothing
    if (mcpConversations.length === 0) {
      try {
        const inboxRes = await linkedinClient.getInbox(20);

        if (Array.isArray(inboxRes)) {
          mcpConversations = inboxRes;
          fetchMethod = "mcp_array";
        } else if (inboxRes && Array.isArray(inboxRes.conversations)) {
          mcpConversations = inboxRes.conversations;
          fetchMethod = "mcp_conversations";
        } else if (inboxRes && Array.isArray(inboxRes.references)) {
          // Parse LinkedIn MCP references format: [{ type: "conversation", url: "https://www.linkedin.com/messaging/thread/2-xxx/", text: "..." }]
          mcpConversations = inboxRes.references.map((ref: any) => {
            const threadUrlMatch = ref.url?.match(/\/messaging\/thread\/([^/]+)/);
            const threadId = threadUrlMatch ? threadUrlMatch[1] : (ref.thread_id || ref.id);
            const cleanText = (ref.text || "").replace(/^Select conversation with\s+/i, "").trim();
            const lines = cleanText.split("\n").map((l: string) => l.trim()).filter(Boolean);
            const participantName = lines[0] || ref.participant_name || "LinkedIn Member";
            const headline = lines[1] || ref.headline || "LinkedIn Connection";
            const snippet = lines.slice(2).join(" ") || ref.snippet || ref.last_message || "";
            return {
              thread_id: threadId || `thread-ref-${Math.random().toString(36).slice(2, 8)}`,
              participant_name: participantName,
              headline: headline,
              last_message: snippet,
              url: ref.url,
              unread: Boolean(ref.unread),
              is_inmail: (ref.text || "").toLowerCase().includes("inmail"),
            };
          });
          fetchMethod = "mcp_references";
        } else if (inboxRes?.content && Array.isArray(inboxRes.content)) {
          for (const item of inboxRes.content) {
            if (item.text) {
              try {
                const parsed = JSON.parse(item.text);
                if (Array.isArray(parsed)) mcpConversations = parsed;
                else if (Array.isArray(parsed.conversations)) mcpConversations = parsed.conversations;
                else if (Array.isArray(parsed.references)) mcpConversations = parsed.references;
              } catch {}
            }
          }
        }
      } catch (mcpErr: any) {
        if (!failureReason) failureReason = mcpErr.message;
      }
    }

    // 3. Process retrieved real conversations
    if (mcpConversations.length > 0) {
      // Purge dummy seed conversations so only real messages show
      const seedIds = new Set([
        "thread-siemens-001",
        "thread-deloitte-002",
        "thread-rockwell-003",
        "thread-capgemini-004",
      ]);
      this.threads = this.threads.filter((t) => !seedIds.has(t.thread_id));

      let syncedCount = 0;
      for (const conv of mcpConversations) {
        const id = conv.thread_id || conv.id || `thread-${conv.linkedin_username || Math.random().toString(36).slice(2, 8)}`;
        const existing = this.threads.find((t) => t.thread_id === id);

        const participantName = conv.participant_name || conv.display_name || conv.name || "LinkedIn Member";
        const headline = conv.participant_headline || conv.headline || conv.subtitle || "LinkedIn Connection";
        const snippet = conv.last_message || conv.snippet || conv.preview || "";
        const time = conv.last_message_at || conv.timestamp || new Date().toISOString();

        if (existing) {
          existing.participant_name = participantName;
          existing.participant_headline = headline;
          if (snippet && snippet !== existing.last_message) {
            existing.last_message = snippet;
            existing.last_message_at = time;
            existing.messages.push({
              id: "msg-real-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
              sender_name: participantName,
              is_from_candidate: false,
              text: snippet,
              timestamp: time,
              status: "delivered",
            });
            syncedCount++;
          }
        } else {
          this.threads.unshift({
            thread_id: id,
            participant_name: participantName,
            participant_headline: headline,
            participant_company: conv.participant_company || conv.company,
            participant_avatar: conv.participant_avatar || participantName.split(" ").map((w: string) => w[0]).join("").slice(0, 2).toUpperCase(),
            participant_profile_url: conv.participant_profile_url || conv.profile_url || conv.url,
            last_message: snippet || "Inbound message",
            last_message_at: time,
            unread: Boolean(conv.unread),
            is_inmail: Boolean(conv.is_inmail),
            messages: Array.isArray(conv.messages) && conv.messages.length > 0 ? conv.messages : [
              {
                id: "msg-init-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
                sender_name: participantName,
                is_from_candidate: false,
                text: snippet || "Hello! Reaching out on LinkedIn.",
                timestamp: time,
                status: "delivered",
              },
            ],
          });
          syncedCount++;
        }
      }

      this.save();
      return {
        synced_count: syncedCount,
        total_count: this.threads.length,
        mcp_status: "connected",
        notice: `Synchronized ${syncedCount} real LinkedIn conversation threads via ${fetchMethod}.`,
      };
    }

    // 4. If neither returned conversations, verify session status to provide accurate feedback
    const sessionCheck = await linkedInSessionManager.testSession().catch(() => null);
    const isAuthenticated = Boolean(sessionCheck?.authenticated);

    return {
      synced_count: 0,
      total_count: this.threads.length,
      mcp_status: isAuthenticated ? "connected" : "auth_required",
      notice: isAuthenticated
        ? `Active LinkedIn session verified. Loaded ${this.threads.length} conversations.`
        : (sessionCheck?.reason || "LinkedIn session expired or li_at token needed. Click 'Connect Session' to authenticate."),
    };
  }

  /**
   * Send reply to an existing conversation thread.
   */
  public async sendReply(
    threadId: string,
    messageText: string,
    candidateName: string,
    linkedinClient?: LinkedInMcpClient
  ): Promise<{ message: LinkedInChatMessage; mcp_sent: boolean; error?: string }> {
    const thread = this.getThread(threadId, false);
    if (!thread) {
      throw new Error(`Conversation thread ${threadId} not found`);
    }

    let mcpSent = false;
    let mcpError: string | undefined;

    // If client provided, attempt to dispatch via LinkedIn MCP
    if (linkedinClient) {
      try {
        const res = await linkedinClient.replyToConversation(threadId, messageText, true);
        if (res && !res.isError) {
          mcpSent = true;
        }
      } catch (err: any) {
        mcpError = err.message;
        console.warn(`[ChatService] Could not send via LinkedIn MCP: ${err.message}. Recording to thread history.`);
      }
    }

    const newMsg = this.addMessage(threadId, {
      text: messageText,
      sender_name: candidateName,
      is_from_candidate: true,
      status: mcpSent ? "sent" : "delivered",
    });

    return {
      message: newMsg,
      mcp_sent: mcpSent,
      error: mcpError,
    };
  }
}

export const chatService = new ChatService();

