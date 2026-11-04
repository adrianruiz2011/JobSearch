import { CONFIG } from "../config.js";
import { CandidateProfile, JobDetails, JobEvaluation, TailoredApplication } from "../types.js";

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface OllamaChatResponse {
  model: string;
  message: {
    role: string;
    content: string;
  };
  done: boolean;
}

export class AIService {
  private serverUrl: string;
  private model: string;

  constructor(serverUrl: string = CONFIG.AI_SERVER_URL, model: string = CONFIG.AI_MODEL) {
    this.serverUrl = serverUrl.replace(/\/$/, "");
    this.model = model;
  }

  async checkHealth(): Promise<{ status: "ok" | "unreachable"; model: string; responseTimeMs: number }> {
    const start = Date.now();
    try {
      const res = await fetch(`${this.serverUrl}/api/tags`, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) {
        return { status: "unreachable", model: this.model, responseTimeMs: Date.now() - start };
      }
      return { status: "ok", model: this.model, responseTimeMs: Date.now() - start };
    } catch {
      return { status: "unreachable", model: this.model, responseTimeMs: Date.now() - start };
    }
  }

  private async callChat(messages: ChatMessage[], temperature: number = 0.2): Promise<string> {
    const payload = {
      model: this.model,
      messages,
      stream: false,
      think: false,
      options: {
        temperature,
      },
    };

    const response = await fetch(`${this.serverUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`AI Server Error (${response.status}): ${errText}`);
    }

    const data = (await response.json()) as OllamaChatResponse;
    return data.message?.content || "";
  }

  async evaluateJob(job: JobDetails, profile: CandidateProfile): Promise<JobEvaluation> {
    const prompt = `
You are the AI Hiring & Alignment Assessor for:
Candidate: ${profile.candidate.name}
Title: ${profile.candidate.title}
Location: ${profile.candidate.location}
Experience: ${profile.candidate.years_experience} years
Core Platforms: ${profile.skills.mes_platforms.join(", ")}
Protocols: ${profile.skills.automation_protocols.join(", ")}
Enterprise: ${profile.skills.enterprise_integration.join(", ")}
Databases: ${profile.skills.databases_and_tools.join(", ")}

STRICT CANDIDATE HARD CONSTRAINTS:
1. Work Model / Location: ${profile.work_preferences.strict_location_constraint}
2. Title Blacklist: Reject if job title contains any of: ${profile.search_criteria.title_blacklist.join(", ")}

JOB TO EVALUATE:
Job ID: ${job.job_id}
Title: ${job.title}
Company: ${job.company}
Location: ${job.location}
Workplace Type: ${job.workplace_type || "Unspecified"}
Description:
"""
${job.description.slice(0, 4000)}
"""

EVALUATION CRITERIA:
- score: Float from 1.0 to 10.0 representing technical and seniority match.
- matches_constraints: Boolean. True ONLY if location/remote requirements match AND title is not blacklisted. If strictly onsite outside Detroit MI metro area, this MUST be false and score <= 3.0.
- fit_summary: 2-3 sentences explaining the assessment.
- pros: List of 3-5 specific matching skills or experiences.
- cons: List of any gaps, risks, or misalignment.
- pitch_angle: Key angle to pitch Adrian's experience to this employer (e.g. Gigafactory, GE Proficy, SAP ERP, Kepware).
- status: "SUITABLE" if matches_constraints is true and score >= ${CONFIG.MIN_SCORE_THRESHOLD}, otherwise "REJECTED".

Respond ONLY with valid JSON inside a code fence or as raw JSON in this exact structure:
{
  "score": 8.5,
  "matches_constraints": true,
  "fit_summary": "...",
  "pros": ["...", "..."],
  "cons": ["..."],
  "pitch_angle": "...",
  "status": "SUITABLE"
}
`;

    const raw = await this.callChat([
      { role: "system", content: "You are a precise technical hiring evaluator. You always output valid JSON." },
      { role: "user", content: prompt }
    ], 0.1);

    return this.parseEvaluation(raw);
  }

  async tailorApplication(job: JobDetails, profile: CandidateProfile, evaluation?: JobEvaluation): Promise<TailoredApplication> {
    const prompt = `
You are an executive career advisor crafting application materials for ${profile.candidate.name}.
Profile summary:
- Title: ${profile.candidate.title}
- 16+ years in MES, plant-floor OT to enterprise IT integration.
- Key highlights:
  * Engineering Industries eXcellence: EV Battery Gigafactory (Panasonic) end-to-end integration, Stellantis Stamping MES, Ferrero Canada traceability.
  * GE Vernova: GE Proficy suite, SAP ERP BOM/BOP synchronization, Proficy Historian, Node-RED, SQL procedures.
  * Geminet: Siemens SIMATIC IT full lifecycle deployments, Kepware KepserverEX OPC automation.

Job:
Title: ${job.title}
Company: ${job.company}
Location: ${job.location}
Pitch Angle to leverage: ${evaluation?.pitch_angle || "MES and manufacturing IT leadership"}

Description excerpt:
"""
${job.description.slice(0, 3000)}
"""

Generate:
1. "cover_letter": A concise (3 paragraphs, under 300 words), compelling cover letter written in first person ("I am writing..."). No cliché fluff. Highlight tangible MES implementations, battery/automotive plant scale, and SAP/OPC integration.
2. "recruiter_message": A crisp 75-100 word direct message to the hiring manager or recruiter on LinkedIn expressing targeted interest and referencing relevant experience.
3. "key_selling_points": Array of 3 short punchy bullet points tailored to this role.

Respond ONLY with valid JSON in this exact structure:
{
  "cover_letter": "...",
  "recruiter_message": "...",
  "key_selling_points": ["...", "...", "..."]
}
`;

    const raw = await this.callChat([
      { role: "system", content: "You are a professional career writer crafting bespoke, highly-technical applications. You always return valid JSON." },
      { role: "user", content: prompt }
    ], 0.3);

    return this.parseTailored(raw);
  }

  private parseEvaluation(raw: string): JobEvaluation {
    try {
      const cleaned = raw.replace(/^```json\s*/m, "").replace(/\s*```$/m, "").trim();
      const parsed = JSON.parse(cleaned);
      return {
        score: typeof parsed.score === "number" ? parsed.score : 5.0,
        matches_constraints: Boolean(parsed.matches_constraints),
        fit_summary: parsed.fit_summary || "Automated evaluation completed.",
        pros: Array.isArray(parsed.pros) ? parsed.pros : [],
        cons: Array.isArray(parsed.cons) ? parsed.cons : [],
        pitch_angle: parsed.pitch_angle || "Senior MES and industrial IT integration expertise.",
        status: parsed.status === "SUITABLE" ? "SUITABLE" : "REJECTED",
        evaluated_at: new Date().toISOString(),
      };
    } catch {
      return {
        score: 5.0,
        matches_constraints: true,
        fit_summary: raw.slice(0, 300),
        pros: [],
        cons: [],
        pitch_angle: "Senior MES experience",
        status: "REJECTED",
        evaluated_at: new Date().toISOString(),
      };
    }
  }

  private parseTailored(raw: string): TailoredApplication {
    try {
      const cleaned = raw.replace(/^```json\s*/m, "").replace(/\s*```$/m, "").trim();
      const parsed = JSON.parse(cleaned);
      return {
        cover_letter: parsed.cover_letter || "",
        recruiter_message: parsed.recruiter_message || "",
        key_selling_points: Array.isArray(parsed.key_selling_points) ? parsed.key_selling_points : [],
        generated_at: new Date().toISOString(),
      };
    } catch {
      return {
        cover_letter: raw,
        recruiter_message: "",
        key_selling_points: [],
        generated_at: new Date().toISOString(),
      };
    }
  }
}
