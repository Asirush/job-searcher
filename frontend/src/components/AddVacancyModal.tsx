"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { api } from "@/lib/api";
import type { WorkFormat } from "@/lib/types";

interface AddVacancyModalProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (vacancyId: string) => void;
}

export function AddVacancyModal({
  open,
  onClose,
  onCreated,
}: AddVacancyModalProps) {
  const router = useRouter();
  const [mode, setMode] = React.useState<"manual" | "hh">("manual");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Manual form
  const [title, setTitle] = React.useState("");
  const [company, setCompany] = React.useState("");
  const [url, setUrl] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [workFormat, setWorkFormat] = React.useState<string>("");
  const [salaryMin, setSalaryMin] = React.useState("");
  const [salaryMax, setSalaryMax] = React.useState("");
  const [currency, setCurrency] = React.useState("USD");
  const [rawDescription, setRawDescription] = React.useState("");

  // HH import
  const [hhUrlOrId, setHhUrlOrId] = React.useState("");

  const reset = () => {
    setError(null);
    setTitle("");
    setCompany("");
    setUrl("");
    setLocation("");
    setWorkFormat("");
    setSalaryMin("");
    setSalaryMax("");
    setRawDescription("");
    setHhUrlOrId("");
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.createVacancy({
        source: "manual",
        company: company.trim(),
        title: title.trim(),
        url: url.trim() || null,
        location: location.trim() || null,
        work_format: (workFormat || null) as WorkFormat | null,
        salary_min: salaryMin ? Number(salaryMin) : null,
        salary_max: salaryMax ? Number(salaryMax) : null,
        currency: currency.trim() || null,
        raw_description: rawDescription,
      });
      reset();
      onClose();
      if (onCreated) onCreated(created.id);
      else router.push(`/vacancies/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create vacancy");
    } finally {
      setSubmitting(false);
    }
  };

  const handleHHImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.importHHVacancy(hhUrlOrId.trim());
      reset();
      onClose();
      if (onCreated) onCreated(res.vacancy.id);
      else router.push(`/vacancies/${res.vacancy.id}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to import HeadHunter vacancy"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add Vacancy"
      description="Track a new job manually or import directly from HeadHunter (hh.ru / hh.kz)."
    >
      <div className="mb-4 flex gap-2 rounded-lg bg-muted p-1">
        <button
          type="button"
          onClick={() => {
            setMode("manual");
            setError(null);
          }}
          className={`flex-1 rounded-md py-1.5 text-sm font-medium transition-colors ${
            mode === "manual"
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Manual Entry
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("hh");
            setError(null);
          }}
          className={`flex-1 rounded-md py-1.5 text-sm font-medium transition-colors ${
            mode === "hh"
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Import from hh.ru / hh.kz
        </button>
      </div>

      {error && (
        <div className="mb-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </div>
      )}

      {mode === "manual" ? (
        <form onSubmit={handleManualSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Job Title *
              </label>
              <Input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Senior Python Engineer"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Company *
              </label>
              <Input
                required
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Acme Cloud"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Location
              </label>
              <Input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Remote / Almaty"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Work Format
              </label>
              <Select
                value={workFormat}
                onChange={(e) => setWorkFormat(e.target.value)}
              >
                <option value="">Unspecified</option>
                <option value="remote">Remote</option>
                <option value="hybrid">Hybrid</option>
                <option value="onsite">On-site</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Salary Min
              </label>
              <Input
                type="number"
                min={0}
                value={salaryMin}
                onChange={(e) => setSalaryMin(e.target.value)}
                placeholder="4000"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Salary Max
              </label>
              <Input
                type="number"
                min={0}
                value={salaryMax}
                onChange={(e) => setSalaryMax(e.target.value)}
                placeholder="6500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Currency
              </label>
              <Input
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                placeholder="USD"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Posting URL
            </label>
            <Input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://..."
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Job Description
            </label>
            <Textarea
              rows={5}
              value={rawDescription}
              onChange={(e) => setRawDescription(e.target.value)}
              placeholder="Paste the full job description for Ollama analysis and CV tailoring..."
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving..." : "Save Vacancy"}
            </Button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleHHImport} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              HeadHunter Vacancy URL or ID *
            </label>
            <Input
              required
              value={hhUrlOrId}
              onChange={(e) => setHhUrlOrId(e.target.value)}
              placeholder="https://hh.kz/vacancy/104556677 or 104556677"
            />
            <p className="mt-1.5 text-xs text-muted-foreground">
              Uses the official HeadHunter API (`GET /vacancies/&#123;id&#125;`) with your configured `HH-User-Agent`.
            </p>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Importing..." : "Import Vacancy"}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
