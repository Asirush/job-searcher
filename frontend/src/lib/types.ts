export type VacancySource = "hh" | "linkedin" | "manual";
export type WorkFormat = "remote" | "hybrid" | "onsite";
export type VacancyStatus =
  | "saved"
  | "tailoring"
  | "applied"
  | "hr_screen"
  | "tech_interview"
  | "final"
  | "offer"
  | "rejected"
  | "ghosted";

export type EventType =
  | "status_change"
  | "note"
  | "interview"
  | "recruiter_message"
  | "hh_sync";

export const VACANCY_STATUSES: VacancyStatus[] = [
  "saved",
  "tailoring",
  "applied",
  "hr_screen",
  "tech_interview",
  "final",
  "offer",
  "rejected",
  "ghosted",
];

export interface OllamaModelInfo {
  name: string;
  size?: number | null;
  modified_at?: string | null;
  digest?: string | null;
}

export interface OllamaHealthResponse {
  connected: boolean;
  base_url: string;
  models: OllamaModelInfo[];
  error?: string | null;
  actionable_hint?: string | null;
}

export interface AppSettings {
  ollama_base_url: string;
  ollama_fast_model: string;
  ollama_writer_model: string;
  hh_configured: boolean;
  hh_user_agent: string;
}

export interface ExperienceItem {
  company: string;
  role: string;
  start_date: string;
  end_date: string;
  location?: string;
  summary?: string;
  highlights: string[];
}

export interface ProjectItem {
  name: string;
  description?: string;
  tech?: string[];
  highlights?: string[];
}

export interface EducationItem {
  institution: string;
  degree?: string;
  field?: string;
  start_year?: string;
  end_year?: string;
}

export interface CertificationItem {
  name: string;
  issuer?: string;
  date?: string;
}

export interface LanguageItem {
  name: string;
  level?: string;
}

export interface MasterProfileJson {
  contact: {
    full_name?: string;
    headline?: string;
    location?: string;
    email?: string;
    phone?: string;
    telegram?: string;
    linkedin?: string;
    github?: string;
    website?: string;
    [key: string]: unknown;
  };
  summary: string;
  experience: ExperienceItem[];
  skills: (string | { category?: string; items?: string[]; name?: string })[];
  projects: ProjectItem[];
  education: EducationItem[];
  certifications: CertificationItem[];
  languages: LanguageItem[];
}

export interface MasterProfile {
  id: number;
  profile_json: MasterProfileJson;
  raw_markdown: string;
  updated_at: string;
}

export interface ExtractedRequirements {
  must_have?: string[];
  nice_to_have?: string[];
  tech_stack?: string[];
  red_flags?: string[];
  gap_analysis?: {
    matched_skills?: string[];
    missing_skills?: string[];
    recommendations?: string[];
    notes?: string[];
  };
}

export interface Vacancy {
  id: string;
  source: VacancySource;
  external_id: string | null;
  url: string | null;
  company: string;
  title: string;
  location: string | null;
  work_format: WorkFormat | null;
  salary_min: number | null;
  salary_max: number | null;
  currency: string | null;
  raw_description: string;
  extracted_requirements: ExtractedRequirements | null;
  match_score: number | null;
  status: VacancyStatus;
  next_followup_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface VacancyEvent {
  id: string;
  vacancy_id: string;
  event_type: EventType;
  title: string;
  body: string | null;
  occurred_at: string;
}

export interface Contact {
  id: string;
  vacancy_id: string;
  name: string;
  role: string | null;
  channel: string | null;
  handle_or_email: string | null;
  notes: string | null;
  created_at: string;
}

export interface CVVersion {
  id: string;
  vacancy_id: string;
  version_number: number;
  model_used: string;
  tailored_content_json: Record<string, unknown> | null;
  tailored_markdown: string;
  cover_letter: string | null;
  gap_analysis_json: {
    matched_skills?: string[];
    missing_skills?: string[];
    notes?: string[];
    recommendations?: string[];
  } | null;
  created_at: string;
}

export interface VacancyDetail extends Vacancy {
  events: VacancyEvent[];
  contacts: Contact[];
  cv_versions: CVVersion[];
}

export interface UpcomingFollowup {
  vacancy_id: string;
  company: string;
  title: string;
  status: VacancyStatus;
  next_followup_at: string;
}

export interface DashboardMetrics {
  total_vacancies: number;
  by_status: Record<string, number>;
  applied_or_beyond: number;
  responses_received: number;
  response_rate: number;
  interview_rate: number;
  upcoming_followups: UpcomingFollowup[];
  recent_events: VacancyEvent[];
}

export interface HHStatus {
  configured: boolean;
  connected: boolean;
  expires_at: string | null;
  hh_user_agent: string;
}

export interface HHResumeSummary {
  id: string;
  title: string;
  updated_at?: string | null;
}

export interface LinkedInImportResult {
  saved: boolean;
  model_used: string;
  profile_json: MasterProfileJson;
  raw_markdown: string;
}
