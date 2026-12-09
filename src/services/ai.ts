import { CONFIG } from "../config.js";
import {
  CandidateProfile,
  JobDetails,
  JobEvaluation,
  TailoredApplication,
  PostSprintAnalytics,
  MissingTagMetric,
  RecruiterTriageResult,
  UserPreferences,
  AIChatTone,
  AIChatDraftResponse,
} from "../types.js";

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

  public setModel(newModel: string) {
    this.model = newModel;
    CONFIG.AI_MODEL = newModel;
  }

  public getModel(): string {
    return this.model;
  }

  public async getAvailableModels(): Promise<Array<{ name: string; size: number; modified_at: string }>> {
    try {
      const res = await fetch(`${this.serverUrl}/api/tags`, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) return [{ name: this.model, size: 0, modified_at: "" }];
      const data = (await res.json()) as any;
      return (data.models || []).map((m: any) => ({
        name: m.name,
        size: m.size,
        modified_at: m.modified_at,
      }));
    } catch {
      return [{ name: this.model, size: 0, modified_at: "" }];
    }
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

  private async callChat(messages: ChatMessage[], temperature: number = 0.2, modelOverride?: string): Promise<string> {
    const activeModel = modelOverride || this.model;
    const payload = {
      model: activeModel,
      messages,
      stream: false,
      think: false,
      options: {
        temperature,
      },
    };

    let response: Response;
    try {
      response = await fetch(`${this.serverUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(180000),
      });
    } catch (err: any) {
      const cause = err?.cause?.code || err?.cause?.message || err?.message || String(err);
      throw new Error(
        `AI Server unreachable or timed out (${activeModel} @ ${this.serverUrl}): ${cause}. Ensure Ollama is running and has free GPU VRAM.`
      );
    }

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`AI Server Error (${response.status}): ${errText}`);
    }

    const data = (await response.json()) as OllamaChatResponse;
    return data.message?.content || "";
  }

  async evaluateJob(
    job: JobDetails,
    profile: CandidateProfile,
    preferences?: UserPreferences
  ): Promise<JobEvaluation> {
    const sponsorshipRequired = Boolean(
      (preferences?.visa_sponsorship !== undefined
        ? preferences.visa_sponsorship
        : preferences?.requires_sponsorship) ??
      (profile.work_preferences?.visa_sponsorship ?? profile.work_preferences?.requires_sponsorship)
    );

    const isNationwideUS = Boolean(
      preferences?.nationwide_us ||
      preferences?.target_city_state === "United States" ||
      profile.work_preferences?.nationwide_us ||
      (sponsorshipRequired && (!preferences?.work_models || preferences?.work_models.length === 0 || !preferences?.target_city_state || preferences?.target_city_state === "United States"))
    );

    let sponsorshipConstraint = "";
    let sponsorshipCriteria = "";
    if (sponsorshipRequired) {
      sponsorshipConstraint = `3. Visa Sponsorship: The candidate STRICTLY REQUIRES visa sponsorship support (H-1B, TN, or Green Card). The job posting MUST have an explicit, affirmative relationship with visa or immigration sponsorship (e.g. stating "visa sponsorship is available", "immigration sponsorship may be available / considered", "willing to sponsor", "open to H-1B / TN", "sponsorship provided"). If the job description explicitly prohibits visa sponsorship (such as "Must be authorized to work in the United States without current or future sponsorship", "No visa sponsorship available", "We cannot sponsor", "No C2C or sponsorship", "US Citizens or Green Card holders only", "Must possess active security clearance with US citizenship required") OR if the job description has NO mention, relation, or discussion of visa/immigration sponsorship whatsoever, you MUST REJECT this position (matches_constraints MUST be false, score MUST NOT exceed 3.0, and status MUST be "REJECTED"). Only mark matches_constraints as true if the posting provides an affirmative indication that visa or immigration sponsorship is offered or supported.`;
      sponsorshipCriteria = `AND 3) Visa Sponsorship: Job posting must explicitly confirm or indicate visa / immigration sponsorship availability (if the job description has no relation to sponsorship, is silent on sponsorship, or explicitly denies visa sponsorship, matches_constraints MUST be false, score MUST NOT exceed 3.0, and status MUST be "REJECTED").`;
    } else {
      sponsorshipConstraint = `3. Visa Sponsorship: Not required. Candidate does not require visa sponsorship; do NOT reject or penalize this job based on visa sponsorship or citizenship requirements.`;
    }

    const targetMetro = preferences?.target_city_state || "Detroit, MI";
    const rawAllowedModels = preferences?.work_models || profile.work_preferences?.work_models || ["remote", "hybrid", "on-site"];
    const allowedModels = Array.isArray(rawAllowedModels) && rawAllowedModels.length > 0 ? rawAllowedModels : ["remote", "hybrid", "on-site"];
    const allowedModelsDesc = allowedModels.map((m) => m.toLowerCase()).join(", ");
    const isJobRemote = (job.workplace_type || "").toLowerCase().trim() === "remote";

    const locationConstraintDesc = isNationwideUS
      ? `Candidate is open to positions in the United States matching allowed work models (${allowedModelsDesc}). Roles MUST be located in the United States and workplace type must match candidate allowed models. Reject any position located outside the USA or whose workplace type is not allowed.`
      : `Candidate is based in ${targetMetro} area. Allowed work models: ${allowedModelsDesc}.
- 100% REMOTE ROLES: If a position is 100% Remote (Workplace Type: Remote), the candidate will work from home in ${targetMetro} for ANY company located anywhere in the United States. The employer's city/state (e.g. Dallas, TX, San Diego, CA, New York, NY, Boulder, CO, Atlanta, GA, Louisville, KY, etc.) is simply the employer's headquarters; it is FULLY COMPLIANT and MUST NOT be rejected for location mismatch!
- HYBRID / ON-SITE ROLES: If a position requires in-person on-site or hybrid presence, it MUST be located in ${targetMetro} metropolitan area. Reject any hybrid or on-site position located outside ${targetMetro}.`;

    const locationCriteriaDesc = isNationwideUS
      ? `1) Job is located in the United States and workplace type matches candidate allowed work models (${allowedModelsDesc})`
      : `1) Job is 100% Remote (candidate works remotely from home for any US employer regardless of employer headquarters/city), OR 2) Job is on-site/hybrid located in ${targetMetro} metropolitan area`;

    const locationRejectionNote = isNationwideUS
      ? `If the position is located outside the United States OR if its workplace type (${job.workplace_type || "Unspecified"}) is not among candidate allowed work models (${allowedModelsDesc})`
      : `If the position is an ON-SITE or HYBRID role located outside ${targetMetro}, or located outside the United States (CRITICAL: 100% Remote positions with US employers anywhere in the country are fully compliant and MUST NOT be rejected for location mismatch)`;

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
1. Work Model / Location: ${locationConstraintDesc}
2. Title Blacklist: Reject if job title contains any of: ${profile.search_criteria.title_blacklist.join(", ")}
${sponsorshipConstraint ? sponsorshipConstraint + "\n" : ""}
JOB TO EVALUATE:
Job ID: ${job.job_id}
Title: ${job.title}
Company: ${job.company}
Location: ${job.location}
Workplace Type: ${job.workplace_type || "Unspecified"}${isJobRemote ? " (100% Remote Work from Home - Employer city/state is corporate headquarters)" : ""}
Description:
"""
${job.description.slice(0, 4000)}
"""

EVALUATION CRITERIA:
- score: Float from 1.0 to 10.0 representing technical and seniority match.
- matches_constraints: Boolean. True ONLY if: ${locationCriteriaDesc} AND title is not blacklisted ${sponsorshipCriteria}. ${locationRejectionNote} ${sponsorshipRequired ? "OR if the job description has no relation to visa sponsorship or explicitly denies visa sponsorship" : ""}, matches_constraints MUST be false, score MUST NOT exceed 3.0, and status MUST be "REJECTED".
- salary: String or null. If salary, compensation, or hourly pay rate is mentioned in the job description (e.g. "$120,000 - $140,000 / yr", "$65 - $80 / hr", "$150k - $175k", "$130k+", "Competitive"), extract it concisely. If none is mentioned, return null.
- fit_summary: 2-3 sentences explaining the assessment.
- pros: List of 3-5 specific matching skills or experiences.
- cons: List of any gaps, risks, or misalignment.
- missing_keywords: List 2 to 5 high-priority industry tags/keywords/technologies mentioned in the job description that the candidate is missing or could highlight more (e.g. "Siemens Opcenter", "ISA-95", "TISAX", "Ignition SCADA", "DeltaV").
- pitch_angle: Key angle to pitch Adrian's experience to this employer (e.g. Gigafactory, GE Proficy, SAP ERP, Kepware).
- status: "SUITABLE" if matches_constraints is true and score > 7.0. If matches_constraints is true but score <= 7.0, status is "FILTERED_OUT". If matches_constraints is false, status is "REJECTED".

Respond ONLY with valid JSON inside a code fence or as raw JSON in this exact structure:
{
  "score": 8.5,
  "matches_constraints": true,
  "salary": "$120,000 - $140,000 / year",
  "fit_summary": "...",
  "pros": ["...", "..."],
  "cons": ["..."],
  "missing_keywords": ["Siemens Opcenter", "ISA-95", "TISAX"],
  "pitch_angle": "...",
  "status": "SUITABLE"
}
`;

    const raw = await this.callChat([
      { role: "system", content: "You are a precise technical hiring evaluator. You always output valid JSON." },
      { role: "user", content: prompt }
    ], 0.1);

    const evaluation = this.parseEvaluation(raw);
    if (!evaluation.salary) {
      evaluation.salary = this.extractSalaryFromText(job.description);
    }
    return evaluation;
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
4. "connection_request_note": A strict under 300 characters connection invitation note for LinkedIn to the Engineering Director / Hiring Manager (concise, professional, mentions 16+ yrs MES & company).

Respond ONLY with valid JSON in this exact structure:
{
  "cover_letter": "...",
  "recruiter_message": "...",
  "key_selling_points": ["...", "...", "..."],
  "connection_request_note": "..."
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

      const score = typeof parsed.score === "number" ? parsed.score : 5.0;
      const matchesConstraints = Boolean(parsed.matches_constraints);

      // FR-TH-01: Threshold gate: score > 7.0 is SUITABLE; score <= 7.0 is FILTERED_OUT; constraint failure is REJECTED
      let status: "SUITABLE" | "REJECTED" | "FILTERED_OUT" = "FILTERED_OUT";
      if (!matchesConstraints) {
        status = "REJECTED";
      } else if (score > 7.0) {
        status = "SUITABLE";
      } else {
        status = "FILTERED_OUT";
      }

      const missingKeywords: string[] = Array.isArray(parsed.missing_keywords)
        ? parsed.missing_keywords.map((k: any) => String(k).trim()).filter(Boolean)
        : [];

      const salary = (typeof parsed.salary === "string" && parsed.salary.trim() && !/^(?:null|none|n\/a|not specified|not disclosed|unspecified)$/i.test(parsed.salary.trim()))
        ? parsed.salary.trim()
        : undefined;

      return {
        score,
        matches_constraints: matchesConstraints,
        salary,
        fit_summary: parsed.fit_summary || "Automated evaluation completed.",
        pros: Array.isArray(parsed.pros) ? parsed.pros : [],
        cons: Array.isArray(parsed.cons) ? parsed.cons : [],
        missing_keywords: missingKeywords,
        pitch_angle: parsed.pitch_angle || "Senior MES and industrial IT integration expertise.",
        status,
        evaluated_at: new Date().toISOString(),
      };
    } catch {
      return {
        score: 5.0,
        matches_constraints: true,
        fit_summary: raw.slice(0, 300),
        pros: [],
        cons: [],
        missing_keywords: [],
        pitch_angle: "Senior MES experience",
        status: "FILTERED_OUT",
        evaluated_at: new Date().toISOString(),
      };
    }
  }

  /**
   * Helper to extract stated compensation or pay rates from job postings
   * using standardized currency and rate range patterns.
   */
  public extractSalaryFromText(text?: string): string | undefined {
    if (!text || typeof text !== "string") return undefined;

    const patterns = [
      // Pattern 1: With explicit time unit (e.g. $120,000 - $150,000 / yr, $65 - $80/hr, $120k - $150k a year)
      /(?:(?:salary|compensation|pay|rate|base pay|pay range)[\s:–—-]*)?(?:(?:USD|\$)\s*\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\$\d{2,3}[kK])\s*(?:-|–|—|to)\s*(?:(?:USD|\$)\s*\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\$\d{2,3}[kK])\s*(?:\/(?:year|yr|hr|hour|annual|annum)|per\s*(?:year|yr|hour|hr|annum)|a\s*(?:year|hour))/i,
      // Pattern 2: Typical annual range (e.g. $120,000 - $160,000 or $120k - $160k)
      /(?:(?:salary|compensation|pay|rate|base pay|pay range)[\s:–—-]*)?(?:(?:USD|\$)\s*\d{2,3}(?:,\d{3})|\$\d{2,3}[kK])\s*(?:-|–|—|to)\s*(?:(?:USD|\$)\s*\d{2,3}(?:,\d{3})|\$\d{2,3}[kK])(?:\s*(?:USD|\$))?/i,
      // Pattern 3: Hourly range (e.g. $50.00 - $85.00 / hr or $50 - $85/hr)
      /(?:(?:salary|compensation|pay|rate|base pay|pay range)[\s:–—-]*)?(?:\$\s*\d{2,3}(?:\.\d{2})?)\s*(?:-|–|—|to)\s*(?:\$\s*\d{2,3}(?:\.\d{2})?)\s*(?:\/(?:hr|hour)|per\s*hour|an\s*hour)/i,
      // Pattern 4: Single value with unit (e.g. $140,000/year or $75/hour or $135k/year)
      /(?:(?:salary|compensation|pay|rate|base pay|pay range)[\s:–—-]*)?(?:(?:USD|\$)\s*\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\$\d{2,3}[kK])\s*(?:\/(?:year|yr|hr|hour|annual|annum)|per\s*(?:year|yr|hour|hr|annum)|a\s*(?:year|hour))/i
    ];

    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match && match[0]) {
        return match[0]
          .replace(/^(?:salary|compensation|pay|rate|base pay|pay range)[\s:–—-]*/i, "")
          .trim();
      }
    }
    return undefined;
  }

  /**
   * FR-TH-03: Post-Sprint Missing Tag Analytics
   * Aggregates all missing industry tags and keywords across filtered/rejected jobs
   * and ranks them by occurrence frequency and relevance.
   */
  public aggregateMissingTags(
    evaluatedJobs: Array<{
      job_id: string;
      title: string;
      company: string;
      status: string;
      evaluation?: JobEvaluation;
    }>
  ): PostSprintAnalytics {
    const filteredJobs = evaluatedJobs.filter(
      (j) => j.status === "FILTERED_OUT" || j.status === "REJECTED" || (j.evaluation && j.evaluation.score <= 7.0)
    );
    const suitableJobs = evaluatedJobs.filter((j) => j.status === "SUITABLE" || (j.evaluation && j.evaluation.score > 7.0));

    const tagCounts: Record<string, { count: number; sample_jobs: string[] }> = {};

    for (const job of filteredJobs) {
      const keywords = job.evaluation?.missing_keywords || [];
      for (const kw of keywords) {
        const normalized = kw.trim();
        if (!normalized) continue;
        if (!tagCounts[normalized]) {
          tagCounts[normalized] = { count: 0, sample_jobs: [] };
        }
        tagCounts[normalized].count += 1;
        if (!tagCounts[normalized].sample_jobs.includes(job.title) && tagCounts[normalized].sample_jobs.length < 3) {
          tagCounts[normalized].sample_jobs.push(`${job.title} (${job.company})`);
        }
      }
    }

    const sortedTags: MissingTagMetric[] = Object.entries(tagCounts)
      .map(([tag, data]) => {
        let relevance: "High" | "Medium" | "Low" = "Low";
        if (data.count >= 3) relevance = "High";
        else if (data.count >= 2) relevance = "Medium";
        return {
          tag,
          count: data.count,
          relevance,
          sample_jobs: data.sample_jobs,
        };
      })
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));

    const topList = sortedTags.slice(0, 10);
    const summary = topList.length > 0
      ? `Top missing tags across ${filteredJobs.length} filtered roles: ${topList.map((t) => `"${t.tag}" (${t.count})`).join(", ")}. Adding these tags to your profile will boost ATS match scores above 7.0.`
      : `No significant keyword gaps identified across ${filteredJobs.length} filtered roles.`;

    return {
      total_jobs_evaluated: evaluatedJobs.length,
      total_filtered_out: filteredJobs.length,
      total_suitable: suitableJobs.length,
      threshold: 7.0,
      top_missing_tags: topList,
      summary,
      generated_at: new Date().toISOString(),
    };
  }

  private parseTailored(raw: string): TailoredApplication {
    try {
      const cleaned = raw.replace(/^```json\s*/m, "").replace(/\s*```$/m, "").trim();
      const parsed = JSON.parse(cleaned);
      return {
        cover_letter: parsed.cover_letter || "",
        recruiter_message: parsed.recruiter_message || "",
        key_selling_points: Array.isArray(parsed.key_selling_points) ? parsed.key_selling_points : [],
        connection_request_note: parsed.connection_request_note || "",
        generated_at: new Date().toISOString(),
      };
    } catch {
      return {
        cover_letter: raw,
        recruiter_message: "",
        key_selling_points: [],
        connection_request_note: "",
        generated_at: new Date().toISOString(),
      };
    }
  }

  /**
   * Recruiter InMail Triage & Sentiment/Intent Scoring
   * Analyzes incoming recruiter messages against candidate constraints (Senior MES, Remote/Detroit Metro)
   * and auto-drafts a guardrailed professional response.
   */
  public async triageRecruiterMessage(
    messageText: string,
    profile: CandidateProfile,
    preferences?: UserPreferences,
    modelOverride?: string
  ): Promise<RecruiterTriageResult> {
    const sponsorshipRequired = Boolean(preferences?.visa_sponsorship ?? preferences?.requires_sponsorship);
    const sponsorshipPrompt = sponsorshipRequired
      ? "3. Visa Sponsorship: The job must be able to provide or support visa sponsorship (H-1B, TN, etc.). If the message states no sponsorship is offered or requires US citizenship without sponsorship, mark is_compliant = false."
      : "";

    const prompt = `
You are an executive talent agent evaluating an inbound recruiter message / InMail for candidate:
Candidate: ${profile.candidate.name} (${profile.candidate.title}, 16+ years MES experience based in Rochester Hills, MI 48307).

CANDIDATE STRICT CONSTRAINTS:
1. Seniority & Focus: Must be Senior MES Consultant, Lead / Solutions Specialist, or Architect. REJECT junior, intern, or entry-level positions.
2. Work Model & Location: Must be 100% REMOTE or HYBRID within 30 miles of Detroit Metro / ZIP 48307. REJECT positions requiring on-site relocation outside Michigan.
${sponsorshipPrompt ? sponsorshipPrompt + "\n" : ""}
RECRUITER MESSAGE:
"""
${messageText.slice(0, 3000)}
"""

Evaluate:
1. intent_score (1 to 10):
   - 8-10: High-Intent Screening Call (mentions phone screen, specific project/client, hiring manager call, salary range, specific MES platform).
   - 5-7: Medium-Intent Inquiry (asking for general availability, resume request).
   - 1-4: Low-Intent Mass Blast / Irrelevant (generic template blast, unrelated tech stack, offshore spam).
2. intent_category: "High-Intent Screening Call" | "Medium-Intent Inquiry" | "Low-Intent Mass Blast" | "Irrelevant / Non-Matching"
3. is_compliant: true if role matches senior/lead MES AND (remote OR Detroit Metro 48307); false otherwise.
4. compliance_notes: array of brief verification notes (e.g. "Compliant: Remote scope", "Violation: Requires on-site in Austin, TX").
5. extracted_role_title: Role mentioned (or "Unspecified").
6. extracted_company: Organization or agency name.
7. extracted_location: Location or work model mentioned.
8. draft_response:
   - If compliant: Professional, enthusiastic reply expressing interest, highlighting 16-year MES track record in GE Proficy & Siemens SIMATIC IT, and offering availability for an introductory call.
   - If non-compliant (e.g. relocation or junior role): Courteous decline thanking them, while clarifying that Adrian is strictly available for Senior MES leadership/consulting roles that are Remote or Detroit Metro hybrid.

Respond ONLY with valid JSON in this exact structure:
{
  "intent_score": 9,
  "intent_category": "High-Intent Screening Call",
  "is_compliant": true,
  "compliance_notes": ["Matches MES Senior Consultant focus", "Offers Remote/Hybrid Detroit scope"],
  "extracted_role_title": "...",
  "extracted_company": "...",
  "extracted_location": "...",
  "draft_response": "..."
}
`;

    const raw = await this.callChat([
      { role: "system", content: "You are an expert executive talent triage specialist. Always respond with valid JSON." },
      { role: "user", content: prompt }
    ], 0.2, modelOverride);

    try {
      const cleaned = raw.replace(/^```json\s*/m, "").replace(/\s*```$/m, "").trim();
      const parsed = JSON.parse(cleaned);
      return {
        intent_score: typeof parsed.intent_score === "number" ? parsed.intent_score : 6,
        intent_category: parsed.intent_category || "Medium-Intent Inquiry",
        is_compliant: Boolean(parsed.is_compliant),
        compliance_notes: Array.isArray(parsed.compliance_notes) ? parsed.compliance_notes : [],
        extracted_role_title: parsed.extracted_role_title || "MES Opportunity",
        extracted_company: parsed.extracted_company || "Recruiter",
        extracted_location: parsed.extracted_location || "Remote / Hybrid",
        draft_response: parsed.draft_response || "Thank you for reaching out. I am currently considering senior MES consulting and manufacturing systems architecture opportunities.",
        analyzed_at: new Date().toISOString(),
      };
    } catch {
      return {
        intent_score: 5,
        intent_category: "Medium-Intent Inquiry",
        is_compliant: true,
        compliance_notes: ["Parsed fallback response"],
        extracted_role_title: "MES Opportunity",
        extracted_company: "Recruiter",
        draft_response: "Thank you for connecting. I am available for senior MES solutions consulting opportunities in Detroit Metro or Remote.",
        analyzed_at: new Date().toISOString(),
      };
    }
  }

  /**
   * Generates a context-aware AI reply for a LinkedIn conversation thread.
   */
  public async generateChatReply(options: {
    threadHistory: Array<{ sender_name: string; is_from_candidate: boolean; text: string; timestamp?: string }>;
    candidateProfile: CandidateProfile;
    preferences?: UserPreferences;
    tone?: AIChatTone;
    customInstruction?: string;
    modelOverride?: string;
  }): Promise<AIChatDraftResponse> {
    const {
      threadHistory,
      candidateProfile,
      preferences,
      tone = "professional",
      customInstruction = "",
      modelOverride,
    } = options;

    const candidate = candidateProfile.candidate;
    const historyFormatted = threadHistory
      .slice(-10) // Focus on last 10 exchanges
      .map((m) => `[${m.is_from_candidate ? candidate.name : m.sender_name || "Recruiter"}]: ${m.text}`)
      .join("\n\n");

    const sponsorshipNote = (preferences?.visa_sponsorship || preferences?.requires_sponsorship)
      ? "Note: Candidate benefits from visa sponsorship (TN / H-1B) if required by the employer."
      : "";

    const toneInstructions: Record<AIChatTone, string> = {
      professional: "Balanced, executive, and concise. Express interest, briefly emphasize relevant MES leadership / integration experience, and suggest discussing further.",
      high_interest: "High enthusiasm and ready to move fast. Explicitly request the full Job Description / scope of work and propose 2-3 times for a brief 15-minute introductory call.",
      compensation: "Polite yet direct compensation inquiry. Inquire regarding the target base salary range or hourly C2C / W2 billing rate before scheduling next steps.",
      confirm_location: "Location and work model verification. Confirm if the role is 100% Remote or Hybrid within Detroit Metro (Rochester Hills, MI area), clarifying non-relocation outside Michigan.",
      decline: "Courteous, relationship-preserving decline. Graciously decline this specific role while welcoming future connections for Senior MES Architecture or Lead Consultant opportunities in Michigan or Remote."
    };

    const prompt = `
You are an executive talent agent drafting a high-converting LinkedIn message reply on behalf of:
Candidate: ${candidate.name} (${candidate.title}, 16+ years of manufacturing execution systems experience, based in Rochester Hills, MI 48307).
Core Platforms: Siemens SIMATIC IT / Opcenter, GE Proficy Plant Applications, Rockwell FactoryTalk, Kepware OPC UA, SAP ERP integrations.
Target Roles: Senior MES Consultant, Lead MES Engineer, MES Architect, Manufacturing Systems Lead.
Target Locations: 100% Remote or Hybrid within Detroit Metro (MI). Non-relocation out of state.
${sponsorshipNote}

SELECTED REPLY GOAL & TONE: "${tone.toUpperCase()}"
Guidance: ${toneInstructions[tone]}

${customInstruction ? `USER'S CUSTOM GUIDANCE / OVERRIDE:\n"${customInstruction}"\n` : ""}

LINKEDIN CONVERSATION HISTORY:
${historyFormatted || "[No prior messages - Initial outreach response]"}

Draft a concise, natural, professional LinkedIn message. Keep it under 150 words. Do NOT include placeholder brackets like [Your Name] or [Phone] — use "${candidate.name}".

Respond ONLY with valid JSON in this exact structure:
{
  "draft_reply": "Hi Sarah, thank you for reaching out...",
  "intent_summary": "Summary of what recruiter is offering/asking",
  "rationale": "Why this response works best for candidate objectives"
}
`;

    const modelToUse = modelOverride || this.getModel();
    const raw = await this.callChat([
      { role: "system", content: "You are an expert executive talent agent. Always respond with valid JSON." },
      { role: "user", content: prompt }
    ], 0.3, modelToUse);

    try {
      const cleaned = raw.replace(/^```json\s*/m, "").replace(/\s*```$/m, "").trim();
      const parsed = JSON.parse(cleaned);
      return {
        success: true,
        draft_reply: parsed.draft_reply || `Hi, thank you for connecting. I am very interested in learning more about this MES role. Could you please share the job description? Best, ${candidate.name}`,
        tone,
        model_used: modelToUse,
        intent_summary: parsed.intent_summary || "Recruiter inquiry regarding MES role",
        rationale: parsed.rationale || "Direct professional acknowledgment aligned with candidate profile",
      };
    } catch {
      return {
        success: true,
        draft_reply: `Hi, thank you for reaching out regarding this opportunity. With over 16 years leading MES and industrial automation architectures across Michigan, I would be interested in reviewing the job description. Please feel free to send it over. Best regards, ${candidate.name}`,
        tone,
        model_used: modelToUse,
        intent_summary: "Inbound recruiter outreach",
        rationale: "Default executive fallback response",
      };
    }
  }
}
