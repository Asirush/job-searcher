import type {
  AppSettings,
  Contact,
  CVVersion,
  DashboardMetrics,
  EventType,
  HHResumeSummary,
  HHStatus,
  LinkedInImportResult,
  MasterProfile,
  MasterProfileJson,
  OllamaHealthResponse,
  Vacancy,
  VacancyDetail,
  VacancyEvent,
  VacancySource,
  VacancyStatus,
  WorkFormat,
} from "./types";

// Empty string uses same-origin Next.js runtime proxy (/api/v1/... -> INTERNAL_API_URL),
// allowing the same built image to run on localhost, LAN IPs, or behind reverse proxies.
export const API_BASE = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "") || "";

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      detail = data.detail || JSON.stringify(data);
    } catch {
      const txt = await res.text();
      if (txt) detail = txt;
    }
    throw new Error(detail);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

export const api = {
  // Health & Settings
  getOllamaHealth: () => apiFetch<OllamaHealthResponse>("/api/v1/health/ollama"),
  getSettings: () => apiFetch<AppSettings>("/api/v1/settings"),
  updateSettings: (payload: {
    ollama_fast_model?: string;
    ollama_writer_model?: string;
  }) =>
    apiFetch<AppSettings>("/api/v1/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  // Dashboard
  getDashboardMetrics: () =>
    apiFetch<DashboardMetrics>("/api/v1/dashboard/metrics"),

  // Vacancies
  listVacancies: (params?: {
    status?: string;
    source?: string;
    work_format?: string;
    min_score?: number;
    search?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set("status", params.status);
    if (params?.source) qs.set("source", params.source);
    if (params?.work_format) qs.set("work_format", params.work_format);
    if (params?.min_score != null) qs.set("min_score", String(params.min_score));
    if (params?.search) qs.set("search", params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<Vacancy[]>(`/api/v1/vacancies${suffix}`);
  },
  getVacancy: (id: string) => apiFetch<VacancyDetail>(`/api/v1/vacancies/${id}`),
  createVacancy: (payload: {
    source?: VacancySource;
    external_id?: string | null;
    url?: string | null;
    company: string;
    title: string;
    location?: string | null;
    work_format?: WorkFormat | null;
    salary_min?: number | null;
    salary_max?: number | null;
    currency?: string | null;
    raw_description?: string;
    status?: VacancyStatus;
  }) =>
    apiFetch<Vacancy>("/api/v1/vacancies", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateVacancy: (
    id: string,
    payload: Partial<{
      url: string | null;
      company: string;
      title: string;
      location: string | null;
      work_format: WorkFormat | null;
      salary_min: number | null;
      salary_max: number | null;
      currency: string | null;
      raw_description: string;
      status: VacancyStatus;
      next_followup_at: string | null;
    }>
  ) =>
    apiFetch<Vacancy>(`/api/v1/vacancies/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteVacancy: (id: string) =>
    apiFetch<void>(`/api/v1/vacancies/${id}`, { method: "DELETE" }),

  // Events & Contacts
  createEvent: (
    vacancyId: string,
    payload: { event_type: EventType; title: string; body?: string | null }
  ) =>
    apiFetch<VacancyEvent>(`/api/v1/vacancies/${vacancyId}/events`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteEvent: (eventId: string) =>
    apiFetch<void>(`/api/v1/events/${eventId}`, { method: "DELETE" }),

  createContact: (
    vacancyId: string,
    payload: {
      name: string;
      role?: string | null;
      channel?: string | null;
      handle_or_email?: string | null;
      notes?: string | null;
    }
  ) =>
    apiFetch<Contact>(`/api/v1/vacancies/${vacancyId}/contacts`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteContact: (contactId: string) =>
    apiFetch<void>(`/api/v1/contacts/${contactId}`, { method: "DELETE" }),

  // Master Profile
  getProfile: () => apiFetch<MasterProfile>("/api/v1/profile"),
  updateProfile: (payload: {
    profile_json: MasterProfileJson;
    raw_markdown?: string | null;
  }) =>
    apiFetch<MasterProfile>("/api/v1/profile", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  importLinkedInProfile: (files: File[], preview = true) => {
    const formData = new FormData();
    files.forEach((f) => formData.append("files", f));
    return apiFetch<LinkedInImportResult>(
      `/api/v1/profile/import?preview=${preview ? "true" : "false"}`,
      {
        method: "POST",
        body: formData,
      }
    );
  },

  // AI Pipeline & CV Versions
  analyzeVacancy: (vacancyId: string) =>
    apiFetch<{
      vacancy_id: string;
      model_used: string;
      extracted_requirements: Record<string, unknown>;
      match_score: number;
      gap_analysis: Record<string, unknown>;
    }>(`/api/v1/vacancies/${vacancyId}/analyze`, { method: "POST" }),

  updateCvVersion: (
    cvVersionId: string,
    payload: Partial<{
      tailored_content_json: Record<string, unknown> | null;
      tailored_markdown: string;
      cover_letter: string | null;
    }>
  ) =>
    apiFetch<CVVersion>(`/api/v1/cv-versions/${cvVersionId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteCvVersion: (cvVersionId: string) =>
    apiFetch<void>(`/api/v1/cv-versions/${cvVersionId}`, { method: "DELETE" }),
  cvPdfUrl: (cvVersionId: string, source: "auto" | "markdown" | "json" = "auto") =>
    `${API_BASE}/api/v1/cv-versions/${cvVersionId}/pdf?source=${source}`,

  // HeadHunter OAuth & Sync
  getHHStatus: () => apiFetch<HHStatus>("/api/v1/integrations/hh/status"),
  getHHAuthUrl: () =>
    apiFetch<{ auth_url: string; state: string }>("/api/v1/integrations/hh/auth-url"),
  disconnectHH: () =>
    apiFetch<void>("/api/v1/integrations/hh/disconnect", { method: "DELETE" }),
  importHHVacancy: (urlOrId: string) =>
    apiFetch<{ created: boolean; vacancy: Vacancy }>(
      "/api/v1/integrations/hh/import-vacancy",
      {
        method: "POST",
        body: JSON.stringify({ url_or_id: urlOrId }),
      }
    ),
  syncHHNegotiations: () =>
    apiFetch<{
      synced_count: number;
      created_count: number;
      updated_count: number;
      vacancies: Vacancy[];
    }>("/api/v1/integrations/hh/sync-negotiations", { method: "POST" }),
  listHHResumes: () =>
    apiFetch<HHResumeSummary[]>("/api/v1/integrations/hh/resumes"),
  importHHResume: (resumeId?: string) =>
    apiFetch<MasterProfile>("/api/v1/integrations/hh/import-resume", {
      method: "POST",
      body: JSON.stringify({ resume_id: resumeId ?? null }),
    }),
};

export async function streamTailorCv(
  vacancyId: string,
  handlers: {
    onStart?: (model: string) => void;
    onChunk?: (delta: string) => void;
    onComplete?: (cvVersion: CVVersion) => void;
    onError?: (message: string) => void;
  }
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/vacancies/${vacancyId}/tailor?stream=true`, {
    method: "POST",
    headers: { Accept: "text/event-stream" },
  });

  if (!res.ok || !res.body) {
    const errText = await res.text();
    handlers.onError?.(errText || `HTTP ${res.status}`);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() || "";

    for (const block of blocks) {
      let eventName = "message";
      const dataLines: string[] = [];
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (!dataLines.length) continue;
      try {
        const parsed = JSON.parse(dataLines.join("\n"));
        if (eventName === "start") {
          handlers.onStart?.(parsed.model || "");
        } else if (eventName === "chunk") {
          handlers.onChunk?.(parsed.delta || "");
        } else if (eventName === "complete") {
          handlers.onComplete?.(parsed.cv_version as CVVersion);
        } else if (eventName === "error") {
          handlers.onError?.(parsed.error || "Unknown tailoring error");
        }
      } catch {
        // Ignore partial non-JSON chunks
      }
    }
  }
}
