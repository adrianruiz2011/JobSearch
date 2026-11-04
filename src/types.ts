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
  apply_url?: string;
  easy_apply?: boolean;
}

export interface JobEvaluation {
  score: number; // 1 to 10
  matches_constraints: boolean;
  fit_summary: string;
  pros: string[];
  cons: string[];
  pitch_angle: string;
  status: "SUITABLE" | "REJECTED" | "SKIPPED";
  evaluated_at: string;
}

export interface TailoredApplication {
  cover_letter: string;
  recruiter_message: string;
  key_selling_points: string[];
  generated_at: string;
}

export interface TrackedJob {
  job_id: string;
  title: string;
  company: string;
  location: string;
  workplace_type: string;
  apply_url?: string;
  easy_apply: boolean;
  discovered_at: string;
  status: "DISCOVERED" | "EVALUATED" | "SUITABLE" | "REJECTED" | "APPLIED" | "SKIPPED";
  evaluation?: JobEvaluation;
  tailored?: TailoredApplication;
  applied_at?: string;
  notes?: string;
}

export interface TrackerStats {
  total_discovered: number;
  evaluated: number;
  suitable: number;
  applied: number;
  rejected: number;
  skipped: number;
  today_applied_count: number;
  today_date: string;
}

export interface TrackerData {
  version: string;
  last_updated: string;
  stats: TrackerStats;
  jobs: TrackedJob[];
}

export interface SprintProgress {
  status: "idle" | "running" | "completed" | "error";
  current_keyword?: string;
  processed_count: number;
  suitable_count: number;
  logs: string[];
  started_at?: string;
  completed_at?: string;
  error?: string;
}

