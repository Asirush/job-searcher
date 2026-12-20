"use client";

import * as React from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  Plus,
  Save,
  Sparkles,
  Trash2,
  UserPlus,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { CvDiffViewer } from "@/components/CvDiffViewer";
import { api, streamTailorCv } from "@/lib/api";
import {
  VACANCY_STATUSES,
  type CVVersion,
  type EventType,
  type VacancyDetail,
  type VacancyStatus,
} from "@/lib/types";
import {
  cn,
  formatDateTime,
  formatSalary,
  scoreBadgeClass,
  STATUS_META,
} from "@/lib/utils";

export default function VacancyWorkspacePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const vacancyId = params?.id;

  const [vacancy, setVacancy] = React.useState<VacancyDetail | null>(null);
  const [masterMarkdown, setMasterMarkdown] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  // Left pane tabs
  const [leftTab, setLeftTab] = React.useState<
    "jd" | "timeline" | "contacts"
  >("jd");

  // Right pane state
  const [selectedCvId, setSelectedCvId] = React.useState<string | null>(null);
  const [rightTab, setRightTab] = React.useState<
    "diff" | "markdown" | "json" | "cover"
  >("diff");
  const [editMarkdown, setEditMarkdown] = React.useState("");
  const [editJsonStr, setEditJsonStr] = React.useState("");
  const [editCoverLetter, setEditCoverLetter] = React.useState("");
  const [savingCv, setSavingCv] = React.useState(false);
  const [copiedCover, setCopiedCover] = React.useState(false);

  // AI pipeline state
  const [analyzing, setAnalyzing] = React.useState(false);
  const [tailoring, setTailoring] = React.useState(false);
  const [streamModel, setStreamModel] = React.useState("");
  const [streamBuffer, setStreamBuffer] = React.useState("");

  // Event & Contact forms
  const [eventType, setEventType] = React.useState<EventType>("note");
  const [eventTitle, setEventTitle] = React.useState("");
  const [eventBody, setEventBody] = React.useState("");

  const [contactName, setContactName] = React.useState("");
  const [contactRole, setContactRole] = React.useState("");
  const [contactChannel, setContactChannel] = React.useState("Telegram");
  const [contactHandle, setContactHandle] = React.useState("");

  const syncSelectedCv = React.useCallback(
    (versions: CVVersion[], preferredId?: string | null) => {
      if (!versions.length) {
        setSelectedCvId(null);
        setEditMarkdown("");
        setEditJsonStr("");
        setEditCoverLetter("");
        return;
      }
      const chosen =
        versions.find((v) => v.id === preferredId) || versions[0];
      setSelectedCvId(chosen.id);
      setEditMarkdown(chosen.tailored_markdown || "");
      setEditJsonStr(
        chosen.tailored_content_json
          ? JSON.stringify(chosen.tailored_content_json, null, 2)
          : ""
      );
      setEditCoverLetter(chosen.cover_letter || "");
    },
    []
  );

  const loadWorkspace = React.useCallback(
    async (preferredCvId?: string | null) => {
      if (!vacancyId) return;
      setLoading(true);
      setError(null);
      try {
        const [vacData, profData] = await Promise.all([
          api.getVacancy(vacancyId),
          api.getProfile(),
        ]);
        setVacancy(vacData);
        setMasterMarkdown(profData.raw_markdown || "");
        syncSelectedCv(vacData.cv_versions, preferredCvId ?? selectedCvId);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load vacancy"
        );
      } finally {
        setLoading(false);
      }
    },
    [vacancyId, selectedCvId, syncSelectedCv]
  );

  React.useEffect(() => {
    loadWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vacancyId]);

  const selectedCv = React.useMemo(
    () => vacancy?.cv_versions.find((c) => c.id === selectedCvId) || null,
    [vacancy, selectedCvId]
  );

  const handleStatusChange = async (newStatus: VacancyStatus) => {
    if (!vacancy) return;
    try {
      await api.updateVacancy(vacancy.id, { status: newStatus });
      await loadWorkspace(selectedCvId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update status");
    }
  };

  const handleFollowupChange = async (value: string) => {
    if (!vacancy) return;
    try {
      const iso = value ? new Date(value).toISOString() : null;
      await api.updateVacancy(vacancy.id, { next_followup_at: iso });
      await loadWorkspace(selectedCvId);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update follow-up"
      );
    }
  };

  const handleDeleteVacancy = async () => {
    if (!vacancy) return;
    if (!window.confirm(`Delete "${vacancy.title}" at ${vacancy.company}?`)) {
      return;
    }
    try {
      await api.deleteVacancy(vacancy.id);
      router.push("/pipeline");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete vacancy");
    }
  };

  const handleAnalyze = async () => {
    if (!vacancy) return;
    setAnalyzing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.analyzeVacancy(vacancy.id);
      setNotice(
        `JD analyzed with ${res.model_used} — Match score: ${res.match_score}%`
      );
      await loadWorkspace(selectedCvId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "JD analysis failed");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleTailorStream = async () => {
    if (!vacancy) return;
    setTailoring(true);
    setError(null);
    setNotice(null);
    setStreamBuffer("");
    setStreamModel("");

    await streamTailorCv(vacancy.id, {
      onStart: (model) => setStreamModel(model),
      onChunk: (delta) => setStreamBuffer((prev) => prev + delta),
      onComplete: async (cvVersion) => {
        setTailoring(false);
        setNotice(
          `Created tailored CV v${cvVersion.version_number} using ${cvVersion.model_used}. Master CV was not modified.`
        );
        await loadWorkspace(cvVersion.id);
      },
      onError: (message) => {
        setTailoring(false);
        setError(message);
      },
    });
  };

  const handleSaveCvEdits = async () => {
    if (!selectedCv) return;
    setSavingCv(true);
    setError(null);
    setNotice(null);
    try {
      let parsedJson: Record<string, unknown> | null | undefined = undefined;
      if (editJsonStr.trim()) {
        parsedJson = JSON.parse(editJsonStr);
      }
      await api.updateCvVersion(selectedCv.id, {
        tailored_markdown: editMarkdown,
        tailored_content_json: parsedJson,
        cover_letter: editCoverLetter,
      });
      setNotice(`Saved changes to CV v${selectedCv.version_number}.`);
      await loadWorkspace(selectedCv.id);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save CV changes (check JSON syntax)."
      );
    } finally {
      setSavingCv(false);
    }
  };

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vacancy || !eventTitle.trim()) return;
    try {
      await api.createEvent(vacancy.id, {
        event_type: eventType,
        title: eventTitle.trim(),
        body: eventBody.trim() || null,
      });
      setEventTitle("");
      setEventBody("");
      await loadWorkspace(selectedCvId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to log event");
    }
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vacancy || !contactName.trim()) return;
    try {
      await api.createContact(vacancy.id, {
        name: contactName.trim(),
        role: contactRole.trim() || null,
        channel: contactChannel.trim() || null,
        handle_or_email: contactHandle.trim() || null,
      });
      setContactName("");
      setContactRole("");
      setContactHandle("");
      await loadWorkspace(selectedCvId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add contact");
    }
  };

  if (loading && !vacancy) {
    return (
      <div className="space-y-4">
        <div className="h-12 w-2/3 animate-pulse rounded bg-muted" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="h-[540px] animate-pulse rounded-xl bg-muted" />
          <div className="h-[540px] animate-pulse rounded-xl bg-muted" />
        </div>
      </div>
    );
  }

  if (!vacancy) {
    return (
      <div className="space-y-3">
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error || "Vacancy not found."}
        </div>
        <Link href="/pipeline" className="text-sm font-medium underline">
          ← Back to Pipeline
        </Link>
      </div>
    );
  }

  const reqs = vacancy.extracted_requirements;
  const gap = selectedCv?.gap_analysis_json || reqs?.gap_analysis;
  const followupLocalValue = vacancy.next_followup_at
    ? new Date(vacancy.next_followup_at).toISOString().slice(0, 16)
    : "";

  return (
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
        <div className="space-y-1">
          <Link
            href="/pipeline"
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Pipeline
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">
              {vacancy.title}
            </h1>
            {vacancy.match_score != null && (
              <span
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-xs font-bold",
                  scoreBadgeClass(vacancy.match_score)
                )}
              >
                {vacancy.match_score}% Match
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">
              {vacancy.company}
            </span>
            {vacancy.location && <span>• {vacancy.location}</span>}
            {vacancy.work_format && (
              <span className="capitalize">• {vacancy.work_format}</span>
            )}
            <span>
              • {formatSalary(vacancy.salary_min, vacancy.salary_max, vacancy.currency)}
            </span>
            {vacancy.url && (
              <a
                href={vacancy.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-primary hover:underline"
              >
                Original posting <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Select
            value={vacancy.status}
            onChange={(e) => handleStatusChange(e.target.value as VacancyStatus)}
            className={cn("w-40 font-medium", STATUS_META[vacancy.status].color)}
          >
            {VACANCY_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_META[s].label}
              </option>
            ))}
          </Select>

          <div className="flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground">Follow-up:</span>
            <Input
              type="datetime-local"
              value={followupLocalValue}
              onChange={(e) => handleFollowupChange(e.target.value)}
              className="w-48 text-xs"
            />
          </div>

          <Button
            variant="ghost"
            size="icon"
            onClick={handleDeleteVacancy}
            title="Delete vacancy"
          >
            <Trash2 className="h-4 w-4 text-rose-600" />
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {/* Split Workspace */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* LEFT PANE: JD + Extracted Requirements + Timeline + Contacts */}
        <div className="space-y-4 xl:col-span-5">
          <div className="flex gap-1 rounded-lg border bg-card p-1">
            {(
              [
                ["jd", "Job & Gaps"],
                ["timeline", `Timeline (${vacancy.events.length})`],
                ["contacts", `Contacts (${vacancy.contacts.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setLeftTab(key)}
                className={cn(
                  "flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors",
                  leftTab === key
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {leftTab === "jd" && (
            <div className="space-y-4">
              {reqs && (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm">
                      Extracted Requirements &amp; Gap Analysis
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 text-xs">
                    {reqs.must_have && reqs.must_have.length > 0 && (
                      <div>
                        <div className="mb-1 font-semibold text-muted-foreground">
                          Must Have
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {reqs.must_have.map((item, i) => (
                            <Badge key={i} variant="default">
                              {item}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    {reqs.tech_stack && reqs.tech_stack.length > 0 && (
                      <div>
                        <div className="mb-1 font-semibold text-muted-foreground">
                          Tech Stack
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {reqs.tech_stack.map((item, i) => (
                            <Badge key={i} variant="outline">
                              {item}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    {reqs.nice_to_have && reqs.nice_to_have.length > 0 && (
                      <div>
                        <div className="mb-1 font-semibold text-muted-foreground">
                          Nice to Have
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {reqs.nice_to_have.map((item, i) => (
                            <Badge key={i} variant="secondary">
                              {item}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    {reqs.red_flags && reqs.red_flags.length > 0 && (
                      <div>
                        <div className="mb-1 font-semibold text-rose-700">
                          Red Flags
                        </div>
                        <ul className="list-disc space-y-0.5 pl-4 text-rose-700">
                          {reqs.red_flags.map((flag, i) => (
                            <li key={i}>{flag}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {gap && (
                      <div className="grid grid-cols-1 gap-2 border-t pt-2.5 sm:grid-cols-2">
                        <div>
                          <div className="mb-1 font-semibold text-emerald-700">
                            Matched Skills
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {(gap.matched_skills || []).map((s, i) => (
                              <Badge key={i} variant="success">
                                {s}
                              </Badge>
                            ))}
                          </div>
                        </div>
                        <div>
                          <div className="mb-1 font-semibold text-amber-800">
                            Missing / Gaps
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {(gap.missing_skills || []).map((s, i) => (
                              <Badge key={i} variant="warning">
                                {s}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm">Job Description</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="max-h-[520px] overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                    {vacancy.raw_description ||
                      "No job description saved yet."}
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {leftTab === "timeline" && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm">Activity Timeline</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <form
                  onSubmit={handleAddEvent}
                  className="space-y-2 rounded-lg border bg-muted/40 p-3"
                >
                  <div className="grid grid-cols-3 gap-2">
                    <Select
                      value={eventType}
                      onChange={(e) =>
                        setEventType(e.target.value as EventType)
                      }
                    >
                      <option value="note">Note</option>
                      <option value="interview">Interview</option>
                      <option value="recruiter_message">Recruiter Msg</option>
                    </Select>
                    <Input
                      required
                      className="col-span-2"
                      value={eventTitle}
                      onChange={(e) => setEventTitle(e.target.value)}
                      placeholder="Event summary..."
                    />
                  </div>
                  <Textarea
                    rows={2}
                    value={eventBody}
                    onChange={(e) => setEventBody(e.target.value)}
                    placeholder="Optional notes, interview questions, feedback..."
                  />
                  <Button type="submit" size="sm">
                    <Plus className="h-3.5 w-3.5" />
                    Log Event
                  </Button>
                </form>

                <div className="space-y-2.5">
                  {vacancy.events.map((ev) => (
                    <div key={ev.id} className="rounded-lg border p-3 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{ev.title}</span>
                        <Badge variant="secondary">{ev.event_type}</Badge>
                      </div>
                      {ev.body && (
                        <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">
                          {ev.body}
                        </p>
                      )}
                      <div className="mt-1.5 text-[11px] text-muted-foreground">
                        {formatDateTime(ev.occurred_at)}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {leftTab === "contacts" && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm">
                  Recruiters &amp; Hiring Managers
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <form
                  onSubmit={handleAddContact}
                  className="space-y-2 rounded-lg border bg-muted/40 p-3"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      required
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                      placeholder="Full name *"
                    />
                    <Input
                      value={contactRole}
                      onChange={(e) => setContactRole(e.target.value)}
                      placeholder="Role (e.g. Tech Recruiter)"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      value={contactChannel}
                      onChange={(e) => setContactChannel(e.target.value)}
                      placeholder="Channel (Telegram, Email...)"
                    />
                    <Input
                      value={contactHandle}
                      onChange={(e) => setContactHandle(e.target.value)}
                      placeholder="@handle or email"
                    />
                  </div>
                  <Button type="submit" size="sm">
                    <UserPlus className="h-3.5 w-3.5" />
                    Add Contact
                  </Button>
                </form>

                {vacancy.contacts.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No contacts added for this vacancy yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {vacancy.contacts.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-start justify-between rounded-lg border p-3 text-sm"
                      >
                        <div>
                          <div className="font-semibold">{c.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {[c.role, c.channel, c.handle_or_email]
                              .filter(Boolean)
                              .join(" • ")}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.deleteContact(c.id);
                            await loadWorkspace(selectedCvId);
                          }}
                          className="text-muted-foreground hover:text-rose-600"
                          title="Remove contact"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        {/* RIGHT PANE: AI Tailoring Studio, Diff Viewer, Editor & PDF Export */}
        <div className="space-y-4 xl:col-span-7">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3">
              <div>
                <CardTitle className="text-base">
                  Local Ollama CV Tailoring Studio
                </CardTitle>
                <p className="text-xs text-muted-foreground">
                  Zero-hallucination prompt constraint active — Master CV is never overwritten.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleAnalyze}
                  disabled={analyzing || tailoring}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {analyzing ? "Analyzing..." : "Analyze JD"}
                </Button>
                <Button
                  size="sm"
                  onClick={handleTailorStream}
                  disabled={tailoring || analyzing}
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  {tailoring ? "Streaming CV..." : "Tailor CV (Stream)"}
                </Button>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {tailoring && (
                <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3">
                  <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-indigo-800">
                    <span>
                      Streaming tailored CV from local Ollama
                      {streamModel ? ` (${streamModel})` : ""}...
                    </span>
                    <span className="animate-pulse">● live</span>
                  </div>
                  <pre className="max-h-44 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] text-indigo-950">
                    {streamBuffer || "Waiting for first token..."}
                  </pre>
                </div>
              )}

              {vacancy.cv_versions.length === 0 ? (
                <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
                  No tailored CV versions yet. Make sure your{" "}
                  <Link href="/profile" className="font-semibold underline">
                    Master CV
                  </Link>{" "}
                  is filled out, then click <strong>Analyze JD</strong> or{" "}
                  <strong>Tailor CV (Stream)</strong>.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Select
                        value={selectedCvId || ""}
                        onChange={(e) =>
                          syncSelectedCv(vacancy.cv_versions, e.target.value)
                        }
                        className="w-56 text-xs font-medium"
                      >
                        {vacancy.cv_versions.map((ver) => (
                          <option key={ver.id} value={ver.id}>
                            v{ver.version_number} — {ver.model_used} (
                            {formatDateTime(ver.created_at)})
                          </option>
                        ))}
                      </Select>
                    </div>

                    {selectedCv && (
                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleSaveCvEdits}
                          disabled={savingCv}
                        >
                          <Save className="h-3.5 w-3.5" />
                          {savingCv ? "Saving..." : "Save Edits"}
                        </Button>
                        <a
                          href={api.cvPdfUrl(
                            selectedCv.id,
                            rightTab === "markdown" ? "markdown" : "auto"
                          )}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-emerald-600 px-3 text-xs font-medium text-white hover:bg-emerald-700"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Export PDF
                        </a>
                      </div>
                    )}
                  </div>

                  <div className="flex gap-1 rounded-lg bg-muted p-1">
                    {(
                      [
                        ["diff", "Split Diff (Master vs Tailored)"],
                        ["markdown", "Edit Markdown"],
                        ["json", "Edit JSON"],
                        ["cover", "Cover Letter"],
                      ] as const
                    ).map(([tabKey, label]) => (
                      <button
                        key={tabKey}
                        type="button"
                        onClick={() => setRightTab(tabKey)}
                        className={cn(
                          "flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors",
                          rightTab === tabKey
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {rightTab === "diff" && (
                    <CvDiffViewer
                      masterMarkdown={masterMarkdown}
                      tailoredMarkdown={editMarkdown}
                    />
                  )}

                  {rightTab === "markdown" && (
                    <div className="space-y-2">
                      <Textarea
                        rows={22}
                        value={editMarkdown}
                        onChange={(e) => setEditMarkdown(e.target.value)}
                        className="font-mono text-xs leading-relaxed"
                      />
                      <p className="text-[11px] text-muted-foreground">
                        Tip: Clicking &ldquo;Export PDF&rdquo; while on this tab renders directly from your edited Markdown.
                      </p>
                    </div>
                  )}

                  {rightTab === "json" && (
                    <Textarea
                      rows={22}
                      value={editJsonStr}
                      onChange={(e) => setEditJsonStr(e.target.value)}
                      placeholder='{"contact": {}, "summary": "", "experience": []}'
                      className="font-mono text-xs leading-relaxed"
                    />
                  )}

                  {rightTab === "cover" && (
                    <div className="space-y-2">
                      <div className="flex justify-end">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={async () => {
                            await navigator.clipboard.writeText(editCoverLetter);
                            setCopiedCover(true);
                            setTimeout(() => setCopiedCover(false), 1800);
                          }}
                        >
                          {copiedCover ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              Copy Cover Letter
                            </>
                          )}
                        </Button>
                      </div>
                      <Textarea
                        rows={16}
                        value={editCoverLetter}
                        onChange={(e) => setEditCoverLetter(e.target.value)}
                        placeholder="Cover letter generated alongside your tailored CV..."
                      />
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
