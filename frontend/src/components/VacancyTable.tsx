"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink, Search } from "lucide-react";
import { Input, Select } from "@/components/ui/input";
import { VACANCY_STATUSES, type Vacancy, type VacancyStatus } from "@/lib/types";
import {
  cn,
  formatDate,
  formatSalary,
  scoreBadgeClass,
  STATUS_META,
} from "@/lib/utils";

interface VacancyTableProps {
  vacancies: Vacancy[];
  onStatusChange: (vacancyId: string, newStatus: VacancyStatus) => Promise<void>;
}

export function VacancyTable({ vacancies, onStatusChange }: VacancyTableProps) {
  const [query, setQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");
  const [sourceFilter, setSourceFilter] = React.useState("");
  const [formatFilter, setFormatFilter] = React.useState("");
  const [minScore, setMinScore] = React.useState("");

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const minS = minScore ? Number(minScore) : null;
    return vacancies.filter((v) => {
      if (statusFilter && v.status !== statusFilter) return false;
      if (sourceFilter && v.source !== sourceFilter) return false;
      if (formatFilter && v.work_format !== formatFilter) return false;
      if (minS != null && (v.match_score == null || v.match_score < minS)) {
        return false;
      }
      if (
        q &&
        !v.title.toLowerCase().includes(q) &&
        !v.company.toLowerCase().includes(q) &&
        !(v.location || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [vacancies, query, statusFilter, sourceFilter, formatFilter, minScore]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 rounded-lg border bg-card p-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search title, company, city..."
            className="pl-8"
          />
        </div>
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="">All Statuses</option>
          {VACANCY_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_META[s].label}
            </option>
          ))}
        </Select>
        <Select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
        >
          <option value="">All Sources</option>
          <option value="hh">HeadHunter (hh)</option>
          <option value="linkedin">LinkedIn</option>
          <option value="manual">Manual</option>
        </Select>
        <Select
          value={formatFilter}
          onChange={(e) => setFormatFilter(e.target.value)}
        >
          <option value="">All Formats</option>
          <option value="remote">Remote</option>
          <option value="hybrid">Hybrid</option>
          <option value="onsite">On-site</option>
        </Select>
        <Input
          type="number"
          min={0}
          max={100}
          value={minScore}
          onChange={(e) => setMinScore(e.target.value)}
          placeholder="Min match score (0-100)"
        />
      </div>

      <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Role &amp; Company</th>
              <th className="px-4 py-3">Source</th>
              <th className="px-4 py-3">Format / Location</th>
              <th className="px-4 py-3">Salary</th>
              <th className="px-4 py-3">Match</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Updated</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {filtered.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-10 text-center text-muted-foreground"
                >
                  No vacancies match your current filters.
                </td>
              </tr>
            ) : (
              filtered.map((v) => (
                <tr key={v.id} className="hover:bg-muted/30">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/vacancies/${v.id}`}
                        className="font-semibold text-foreground hover:underline"
                      >
                        {v.title}
                      </Link>
                      {v.url && (
                        <a
                          href={v.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-muted-foreground hover:text-foreground"
                          title="Open original posting"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {v.company}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded bg-secondary px-2 py-0.5 text-xs font-semibold uppercase">
                      {v.source}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    <div className="capitalize">{v.work_format || "—"}</div>
                    <div>{v.location || "—"}</div>
                  </td>
                  <td className="px-4 py-3 text-xs font-medium">
                    {formatSalary(v.salary_min, v.salary_max, v.currency)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={cn(
                        "inline-flex rounded-full px-2 py-0.5 text-xs font-bold",
                        scoreBadgeClass(v.match_score)
                      )}
                    >
                      {v.match_score != null ? `${v.match_score}%` : "—"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={v.status}
                      onChange={(e) =>
                        onStatusChange(v.id, e.target.value as VacancyStatus)
                      }
                      className={cn(
                        "rounded-md border px-2 py-1 text-xs font-medium",
                        STATUS_META[v.status].color
                      )}
                    >
                      {VACANCY_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {STATUS_META[st].label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {formatDate(v.updated_at)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
