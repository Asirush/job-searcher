"use client";

import * as React from "react";
import { DownloadCloud, Plus, Save, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { api } from "@/lib/api";
import type {
  EducationItem,
  ExperienceItem,
  LinkedInImportResult,
  MasterProfileJson,
  ProjectItem,
} from "@/lib/types";

const EMPTY_PROFILE: MasterProfileJson = {
  contact: {
    full_name: "",
    headline: "",
    location: "",
    email: "",
    phone: "",
    telegram: "",
    linkedin: "",
    github: "",
  },
  summary: "",
  experience: [],
  skills: [],
  projects: [],
  education: [],
  certifications: [],
  languages: [],
};

export default function MasterProfilePage() {
  const [profile, setProfile] = React.useState<MasterProfileJson>(EMPTY_PROFILE);
  const [rawMarkdown, setRawMarkdown] = React.useState("");
  const [skillsText, setSkillsText] = React.useState("");
  const [tab, setTab] = React.useState<"structured" | "markdown">("structured");
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [hhImporting, setHhImporting] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  // LinkedIn import modal
  const [liOpen, setLiOpen] = React.useState(false);
  const [liFiles, setLiFiles] = React.useState<File[]>([]);
  const [liLoading, setLiLoading] = React.useState(false);
  const [liPreview, setLiPreview] = React.useState<LinkedInImportResult | null>(
    null
  );

  const hydrate = React.useCallback((pj: MasterProfileJson, md: string) => {
    setProfile({
      ...EMPTY_PROFILE,
      ...pj,
      contact: { ...EMPTY_PROFILE.contact, ...(pj.contact || {}) },
    });
    setRawMarkdown(md || "");
    const flatSkills = (pj.skills || []).flatMap((s) =>
      typeof s === "string" ? [s] : s.items || (s.name ? [s.name] : [])
    );
    setSkillsText(flatSkills.join(", "));
  }, []);

  React.useEffect(() => {
    api
      .getProfile()
      .then((res) => hydrate(res.profile_json, res.raw_markdown))
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Failed to load profile")
      )
      .finally(() => setLoading(false));
  }, [hydrate]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const parsedSkills = skillsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const nextJson: MasterProfileJson = {
        ...profile,
        skills: parsedSkills,
      };
      const updated = await api.updateProfile({
        profile_json: nextJson,
        raw_markdown: tab === "markdown" ? rawMarkdown : null,
      });
      hydrate(updated.profile_json, updated.raw_markdown);
      setNotice("Master CV saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save profile");
    } finally {
      setSaving(false);
    }
  };

  const handleImportHHResume = async () => {
    setHhImporting(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await api.importHHResume();
      hydrate(updated.profile_json, updated.raw_markdown);
      setNotice("Imported HeadHunter resume into Master CV.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to import HeadHunter resume (connect hh in Settings first)."
      );
    } finally {
      setHhImporting(false);
    }
  };

  const handleLinkedInParse = async () => {
    if (!liFiles.length) return;
    setLiLoading(true);
    setError(null);
    try {
      const result = await api.importLinkedInProfile(liFiles, true);
      setLiPreview(result);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "LinkedIn import failed"
      );
    } finally {
      setLiLoading(false);
    }
  };

  const handleApplyLinkedInPreview = async () => {
    if (!liPreview) return;
    setSaving(true);
    try {
      const updated = await api.updateProfile({
        profile_json: liPreview.profile_json,
        raw_markdown: liPreview.raw_markdown,
      });
      hydrate(updated.profile_json, updated.raw_markdown);
      setLiOpen(false);
      setLiPreview(null);
      setLiFiles([]);
      setNotice("Applied LinkedIn profile import to Master CV.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply import");
    } finally {
      setSaving(false);
    }
  };

  const updateExperience = (idx: number, patch: Partial<ExperienceItem>) => {
    setProfile((prev) => ({
      ...prev,
      experience: prev.experience.map((item, i) =>
        i === idx ? { ...item, ...patch } : item
      ),
    }));
  };

  const updateProject = (idx: number, patch: Partial<ProjectItem>) => {
    setProfile((prev) => ({
      ...prev,
      projects: prev.projects.map((item, i) =>
        i === idx ? { ...item, ...patch } : item
      ),
    }));
  };

  const updateEducation = (idx: number, patch: Partial<EducationItem>) => {
    setProfile((prev) => ({
      ...prev,
      education: prev.education.map((item, i) =>
        i === idx ? { ...item, ...patch } : item
      ),
    }));
  };

  if (loading) {
    return <div className="h-96 animate-pulse rounded-xl bg-muted" />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Master CV</h1>
          <p className="text-sm text-muted-foreground">
            Your single canonical source of truth. Local Ollama tailoring reads this without ever mutating it.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setLiOpen(true)}>
            <Upload className="h-3.5 w-3.5" />
            Import LinkedIn PDF / CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleImportHHResume}
            disabled={hhImporting}
          >
            <DownloadCloud className="h-3.5 w-3.5" />
            {hhImporting ? "Importing..." : "Import from hh"}
          </Button>
          <Button size="sm" onClick={handleSave} disabled={saving}>
            <Save className="h-3.5 w-3.5" />
            {saving ? "Saving..." : "Save Master CV"}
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

      <div className="inline-flex rounded-lg border bg-card p-1">
        <button
          type="button"
          onClick={() => setTab("structured")}
          className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
            tab === "structured"
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Structured Editor
        </button>
        <button
          type="button"
          onClick={() => setTab("markdown")}
          className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
            tab === "markdown"
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Raw Markdown
        </button>
      </div>

      {tab === "markdown" ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Canonical Markdown</CardTitle>
          </CardHeader>
          <CardContent>
            <Textarea
              rows={26}
              value={rawMarkdown}
              onChange={(e) => setRawMarkdown(e.target.value)}
              className="font-mono text-xs leading-relaxed"
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-5">
          {/* Contact */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Contact &amp; Headline</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  ["full_name", "Full Name"],
                  ["headline", "Headline / Target Title"],
                  ["location", "Location"],
                  ["email", "Email"],
                  ["phone", "Phone"],
                  ["telegram", "Telegram"],
                  ["linkedin", "LinkedIn URL"],
                  ["github", "GitHub URL"],
                ] as const
              ).map(([field, label]) => (
                <div key={field}>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    {label}
                  </label>
                  <Input
                    value={String(profile.contact[field] || "")}
                    onChange={(e) =>
                      setProfile((prev) => ({
                        ...prev,
                        contact: { ...prev.contact, [field]: e.target.value },
                      }))
                    }
                  />
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Summary & Skills */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Professional Summary</CardTitle>
              </CardHeader>
              <CardContent>
                <Textarea
                  rows={4}
                  value={profile.summary}
                  onChange={(e) =>
                    setProfile((prev) => ({ ...prev, summary: e.target.value }))
                  }
                  placeholder="Concise overview of your background and core strengths..."
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Skills (comma-separated)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <Textarea
                  rows={4}
                  value={skillsText}
                  onChange={(e) => setSkillsText(e.target.value)}
                  placeholder="Python, FastAPI, PostgreSQL, Docker, TypeScript, Next.js"
                />
              </CardContent>
            </Card>
          </div>

          {/* Experience */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Work Experience</CardTitle>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setProfile((prev) => ({
                    ...prev,
                    experience: [
                      ...prev.experience,
                      {
                        company: "",
                        role: "",
                        start_date: "",
                        end_date: "Present",
                        location: "",
                        highlights: [],
                      },
                    ],
                  }))
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Add Role
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {profile.experience.map((exp, idx) => (
                <div key={idx} className="space-y-3 rounded-lg border p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-muted-foreground">
                      Role #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setProfile((prev) => ({
                          ...prev,
                          experience: prev.experience.filter((_, i) => i !== idx),
                        }))
                      }
                      className="text-muted-foreground hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <Input
                      placeholder="Role / Title"
                      value={exp.role}
                      onChange={(e) =>
                        updateExperience(idx, { role: e.target.value })
                      }
                    />
                    <Input
                      placeholder="Company"
                      value={exp.company}
                      onChange={(e) =>
                        updateExperience(idx, { company: e.target.value })
                      }
                    />
                    <Input
                      placeholder="Start (e.g. 2022-01)"
                      value={exp.start_date}
                      onChange={(e) =>
                        updateExperience(idx, { start_date: e.target.value })
                      }
                    />
                    <Input
                      placeholder="End (or Present)"
                      value={exp.end_date}
                      onChange={(e) =>
                        updateExperience(idx, { end_date: e.target.value })
                      }
                    />
                    <Input
                      placeholder="Location"
                      value={exp.location || ""}
                      onChange={(e) =>
                        updateExperience(idx, { location: e.target.value })
                      }
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      Achievements / Highlights (one bullet per line)
                    </label>
                    <Textarea
                      rows={4}
                      value={(exp.highlights || []).join("\n")}
                      onChange={(e) =>
                        updateExperience(idx, {
                          highlights: e.target.value
                            .split("\n")
                            .map((l) => l.trim())
                            .filter(Boolean),
                        })
                      }
                    />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Projects & Education */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-base">Projects</CardTitle>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setProfile((prev) => ({
                      ...prev,
                      projects: [
                        ...prev.projects,
                        { name: "", description: "", tech: [], highlights: [] },
                      ],
                    }))
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Project
                </Button>
              </CardHeader>
              <CardContent className="space-y-3">
                {profile.projects.map((proj, idx) => (
                  <div key={idx} className="space-y-2 rounded-lg border p-3">
                    <div className="flex items-center gap-2">
                      <Input
                        placeholder="Project name"
                        value={proj.name}
                        onChange={(e) =>
                          updateProject(idx, { name: e.target.value })
                        }
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setProfile((prev) => ({
                            ...prev,
                            projects: prev.projects.filter((_, i) => i !== idx),
                          }))
                        }
                        className="text-muted-foreground hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <Input
                      placeholder="Tech stack (comma-separated)"
                      value={(proj.tech || []).join(", ")}
                      onChange={(e) =>
                        updateProject(idx, {
                          tech: e.target.value
                            .split(",")
                            .map((t) => t.trim())
                            .filter(Boolean),
                        })
                      }
                    />
                    <Textarea
                      rows={2}
                      placeholder="Short description"
                      value={proj.description || ""}
                      onChange={(e) =>
                        updateProject(idx, { description: e.target.value })
                      }
                    />
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-base">Education</CardTitle>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setProfile((prev) => ({
                      ...prev,
                      education: [
                        ...prev.education,
                        {
                          institution: "",
                          degree: "",
                          field: "",
                          start_year: "",
                          end_year: "",
                        },
                      ],
                    }))
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Education
                </Button>
              </CardHeader>
              <CardContent className="space-y-3">
                {profile.education.map((edu, idx) => (
                  <div key={idx} className="space-y-2 rounded-lg border p-3">
                    <div className="flex items-center gap-2">
                      <Input
                        placeholder="Institution"
                        value={edu.institution}
                        onChange={(e) =>
                          updateEducation(idx, { institution: e.target.value })
                        }
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setProfile((prev) => ({
                            ...prev,
                            education: prev.education.filter((_, i) => i !== idx),
                          }))
                        }
                        className="text-muted-foreground hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Input
                        placeholder="Degree (e.g. BSc)"
                        value={edu.degree || ""}
                        onChange={(e) =>
                          updateEducation(idx, { degree: e.target.value })
                        }
                      />
                      <Input
                        placeholder="Field of Study"
                        value={edu.field || ""}
                        onChange={(e) =>
                          updateEducation(idx, { field: e.target.value })
                        }
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Input
                        placeholder="Start Year"
                        value={edu.start_year || ""}
                        onChange={(e) =>
                          updateEducation(idx, { start_year: e.target.value })
                        }
                      />
                      <Input
                        placeholder="End Year"
                        value={edu.end_year || ""}
                        onChange={(e) =>
                          updateEducation(idx, { end_year: e.target.value })
                        }
                      />
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* LinkedIn Ban-Free Import Dialog */}
      <Dialog
        open={liOpen}
        onClose={() => {
          setLiOpen(false);
          setLiPreview(null);
        }}
        title="Import LinkedIn Profile (Ban-Free)"
        description="Upload LinkedIn 'Save to PDF', individual Data Export CSVs, or the full export .zip archive. Parsed locally by host Ollama."
        className="max-w-2xl"
      >
        <div className="space-y-4">
          <Input
            type="file"
            multiple
            accept=".pdf,.csv,.zip"
            onChange={(e) => {
              setLiFiles(Array.from(e.target.files || []));
              setLiPreview(null);
            }}
          />

          {!liPreview ? (
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setLiOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleLinkedInParse}
                disabled={!liFiles.length || liLoading}
              >
                {liLoading ? "Parsing with Ollama..." : "Parse Preview"}
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-xs font-semibold text-emerald-700">
                Parsed with {liPreview.model_used} — review before applying:
              </div>
              <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg border bg-muted/40 p-3 font-mono text-xs">
                {liPreview.raw_markdown}
              </pre>
              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setLiPreview(null)}
                >
                  Re-upload
                </Button>
                <Button onClick={handleApplyLinkedInPreview} disabled={saving}>
                  Apply to Master CV
                </Button>
              </div>
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}
