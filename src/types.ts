export interface CandidateProfile {
  candidate: {
    name: string;
    title: string;
    email: string;
    phone: string;
    linkedin: string;
    github: string;
    location: string;
    years_experience: number;
    languages: Array<{ language: string; proficiency: string }>;
    education: Array<{ degree: string; years: string }>;
    certifications: string[];
  };
  work_preferences: {
    work_models: string[];
    target_location: string;
    strict_location_constraint: string;
    salary_expectation: string;
    notice_period: string;
    daily_application_limit: number;
    requires_sponsorship?: boolean;
    visa_sponsorship?: boolean;
    nationwide_us?: boolean;
    open_to_relocation?: boolean;
  };
  skills: {
    mes_platforms: string[];
    automation_protocols: string[];
    enterprise_integration: string[];
    databases_and_tools: string[];
    methodologies: string[];
  };
  experience: Array<{
    company: string;
    title: string;
    period: string;
    location: string;
    highlights: string[];
  }>;
  search_criteria: {
    keywords: string[];
    target_locations: string[];
    title_blacklist: string[];
    company_blacklist: string[];
  };
  ai_scoring_prompt: string;
}

export interface JobDetails {
  job_id: string;
  title: string;
  company: string;
  location: string;
  workplace_type?: "Remote" | "Hybrid" | "On-site" | string;
  posted_time?: string;
  description: string;
  salary?: string;
  apply_url?: string;
  easy_apply?: boolean;
}

export interface JobEvaluation {
  score: number; // 1 to 10
  matches_constraints: boolean;
  salary?: string;
  fit_summary: string;
  pros: string[];
  cons: string[];
  pitch_angle: string;
  status: "SUITABLE" | "REJECTED" | "SKIPPED" | "FILTERED_OUT";
  missing_keywords?: string[];
  evaluated_at: string;
}

export interface TailoredApplication {
  cover_letter: string;
  recruiter_message: string;
  key_selling_points: string[];
  connection_request_note?: string; // Strict <= 300 chars for LinkedIn connection request
  hiring_manager_pitch?: string;
  tailored_resume_path?: string;
  tailored_resume_filename?: string;
  injected_keywords?: string[];
  tailored_title?: string; // Strategic ATS positioning title (e.g., Senior MES & Automation Problem Manager)
  generated_at: string;
  tailored_at?: string;
}

export interface TrackedJob {
  job_id: string;
  user_profile_key?: string;
  title: string;
  tailored_title?: string; // Strategic tailored candidate title matching ATS resume
  company: string;
  location: string;
  workplace_type: string;
  salary?: string;
  apply_url?: string;
  easy_apply: boolean;
  discovered_at: string;
  status: "DISCOVERED" | "EVALUATED" | "SUITABLE" | "REJECTED" | "APPLIED" | "SKIPPED" | "FILTERED_OUT";
  is_favorite?: boolean;
  evaluation?: JobEvaluation;
  tailored?: TailoredApplication;
  tailored_resume_path?: string;
  tailored_resume_filename?: string;
  is_priority_target?: boolean;
  recruiter_connection_note?: string;
  recruiter_reply_received?: boolean;
  applied_at?: string;
  application_stage?: "APPLIED" | "SCREENING" | "INTERVIEW" | "OFFER" | "REJECTED";
  interview_date?: string;
  recruiter_contact?: string;
  notes?: string;
}

export interface TrackerStats {
  total_discovered: number;
  evaluated: number;
  suitable: number;
  applied: number;
  rejected: number;
  skipped: number;
  filtered_out?: number;
  favorites?: number;
  today_applied_count: number;
  today_date: string;
}

export interface TrackerData {
  version: string;
  last_updated: string;
  stats: TrackerStats;
  jobs: TrackedJob[];
}

export interface MissingTagMetric {
  tag: string;
  count: number;
  relevance: "High" | "Medium" | "Low";
  sample_jobs?: string[];
}

export interface PostSprintAnalytics {
  total_jobs_evaluated: number;
  total_filtered_out: number;
  total_suitable: number;
  threshold: number;
  top_missing_tags: MissingTagMetric[];
  summary: string;
  generated_at: string;
}

export interface SprintOptions {
  keywords?: string[];
  locations?: string[];
  maxJobs?: number;
  maxJobsPerPhase?: number;
  totalMaxJobs?: number;
  timeframeDays?: number; // 7 (default), 15, or 30 days
  clearLogs?: boolean;
  profileKey?: string;
  source?: "cron" | "manual";
  runId?: string;
}

export interface SprintExecutionLog {
  id: string;
  profile_key: string;
  user_name: string;
  source: "cron" | "manual";
  started_at: string;
  ended_at?: string;
  duration_seconds?: number;
  status: "RUNNING" | "COMPLETED" | "FAILED" | "STOPPED";
  evaluated_count: number;
  suitable_count: number;
  filtered_count: number;
  target_locations: string[];
  target_keywords: string[];
  timeframe_days: number;
  error_message?: string;
  failure_reason?: string;
  failure_details?: string;
  logs_snippet: string[];
  full_logs?: string[];
}

export interface SprintProgress {
  status: "idle" | "running" | "completed" | "error";
  current_keyword?: string;
  processed_count: number;
  suitable_count: number;
  filtered_count?: number;
  timeframe_days?: number;
  logs: string[];
  analytics?: PostSprintAnalytics;
  started_at?: string;
  completed_at?: string;
  error?: string;
}

export interface QueuedSprint {
  id: string;
  source: "cron" | "manual";
  profileKey: string;
  options: SprintOptions;
  enqueued_at: string;
}

export interface SchedulerConfig {
  enabled: boolean;
  interval_hours: number;
}

export interface SchedulerState extends SchedulerConfig {
  last_run: string | null;
  next_run: string | null;
  last_status: "idle" | "running" | "queued" | "completed" | "error";
  last_message?: string;
  run_count: number;
}

// Multi-User Profile Configuration (config/perfil.json)
export interface UserMetadata {
  full_name: string;
  email: string;
  phone?: string;
  location?: string;
  [key: string]: any;
}

export interface LinkedInAuth {
  username?: string;
  password?: string;
  [key: string]: any;
}

export interface UserPreferences {
  remote_only?: boolean;
  work_models?: Array<"remote" | "hybrid" | "on-site" | string>;
  requires_sponsorship?: boolean;
  visa_sponsorship?: boolean;
  nationwide_us?: boolean;
  open_to_relocation?: boolean;
  location_radius_miles?: number;
  target_zip?: string;
  target_city_state?: string;
  daily_application_limit?: number;
  company_blacklist?: string[];
  priority_targets?: string[];
  favorite_companies?: string[];
  ai_mode?: "recommend" | "autoupdate";
  ai_model?: string;
  [key: string]: any;
}

export interface RecruiterTriageResult {
  intent_score: number; // 1 to 10
  intent_category: "High-Intent Screening Call" | "Medium-Intent Inquiry" | "Low-Intent Mass Blast" | "Irrelevant / Non-Matching";
  is_compliant: boolean; // meets location & seniority constraints
  compliance_notes: string[];
  extracted_role_title?: string;
  extracted_company?: string;
  extracted_location?: string;
  draft_response: string;
  analyzed_at: string;
}

export interface ConversionFunnelStats {
  discovered: number;
  evaluated: number;
  suitable: number; // score > 7.0
  applied: number;
  recruiter_replies: number;
  pass_rate_pct: number; // suitable / evaluated
  apply_rate_pct: number; // applied / suitable
  reply_rate_pct: number; // recruiter_replies / applied
}

export interface UserSecurityAuth {
  pin_hash?: string;
  password_hash?: string;
  salt?: string;
}

export interface UserProfileConfig {
  user_metadata: UserMetadata;
  linkedin_auth?: LinkedInAuth;
  resume_path: string;
  job_search_tags: string[];
  preferences: UserPreferences;
  ai_mode?: "recommend" | "autoupdate";
  role?: "admin" | "user";
  auth?: UserSecurityAuth;
  created_at?: string;
}

export interface UserInvitation {
  code: string;
  created_by: string;
  created_at: string;
  expires_at: string;
  used: boolean;
  used_by?: string;
  used_at?: string;
  email_hint?: string;
  note?: string;
}

export interface UserSession {
  token: string;
  profile_key: string;
  role: "admin" | "user";
  created_at: string;
  expires_at: string;
}

export interface MultiUserProfileConfig {
  active_profile: string;
  profiles: Record<string, UserProfileConfig>;
}

export interface ActiveUserProfile extends UserProfileConfig {
  profile_key: string;
  resolved_resume_path: string;
  resume_exists: boolean;
}

// Resume AI Review & Optimization Types
export type ResumeAIMode = "recommend" | "autoupdate";

export interface ResumeRecommendation {
  section: string;
  finding: string;
  suggestion: string;
}

export interface ResumeReviewReport {
  timestamp: string;
  candidate_name: string;
  source_file: string;
  ai_mode: ResumeAIMode;
  ats_score: number; // 0 - 100
  matched_tags: string[];
  missing_keywords: string[];
  formatting_flaws: string[];
  strengths: string[];
  recommendations: ResumeRecommendation[];
  executive_summary: string;
  optimized_file_path?: string;
  markdown_report: string;
}

export interface OptimizedResumeData {
  full_name: string;
  title: string;
  contact: {
    email: string;
    phone: string;
    location: string;
    linkedin?: string;
  };
  summary: string;
  core_competencies: string[];
  experience: Array<{
    title: string;
    company: string;
    period: string;
    location?: string;
    bullets: string[];
  }>;
  education: Array<{
    degree: string;
    institution?: string;
    year?: string;
  }>;
  certifications: string[];
}

// ==========================================
// LinkedIn Chat & Messaging Types (#chats)
// ==========================================

export interface LinkedInChatMessage {
  id: string;
  sender_name: string;
  sender_headline?: string;
  sender_avatar?: string;
  is_from_candidate: boolean;
  text: string;
  timestamp: string;
  status?: "sent" | "delivered" | "read" | "failed";
}

export interface LinkedInChatThread {
  thread_id: string;
  participant_name: string;
  participant_headline: string;
  participant_company?: string;
  participant_avatar?: string;
  participant_profile_url?: string;
  last_message: string;
  last_message_at: string;
  unread: boolean;
  is_inmail: boolean;
  messages: LinkedInChatMessage[];
  ai_suggested_reply?: string;
  ai_suggested_intent?: string;
}

export type AIChatTone =
  | "professional"
  | "high_interest"
  | "compensation"
  | "confirm_location"
  | "decline";

export interface AIChatDraftRequest {
  thread_id: string;
  tone?: AIChatTone;
  custom_instruction?: string;
  model?: string;
}

export interface AIChatDraftResponse {
  success: boolean;
  draft_reply: string;
  tone: AIChatTone;
  model_used: string;
  intent_summary?: string;
  rationale?: string;
}




