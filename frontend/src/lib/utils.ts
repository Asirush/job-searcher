import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { VacancyStatus } from "./types";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const STATUS_META: Record<
  VacancyStatus,
  { label: string; color: string; dot: string }
> = {
  saved: {
    label: "Saved",
    color: "bg-slate-100 text-slate-700 border-slate-200",
    dot: "bg-slate-400",
  },
  tailoring: {
    label: "Tailoring",
    color: "bg-indigo-50 text-indigo-700 border-indigo-200",
    dot: "bg-indigo-500",
  },
  applied: {
    label: "Applied",
    color: "bg-blue-50 text-blue-700 border-blue-200",
    dot: "bg-blue-500",
  },
  hr_screen: {
    label: "HR Screen",
    color: "bg-cyan-50 text-cyan-700 border-cyan-200",
    dot: "bg-cyan-500",
  },
  tech_interview: {
    label: "Tech Interview",
    color: "bg-amber-50 text-amber-800 border-amber-200",
    dot: "bg-amber-500",
  },
  final: {
    label: "Final Round",
    color: "bg-purple-50 text-purple-700 border-purple-200",
    dot: "bg-purple-500",
  },
  offer: {
    label: "Offer",
    color: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dot: "bg-emerald-500",
  },
  rejected: {
    label: "Rejected",
    color: "bg-rose-50 text-rose-700 border-rose-200",
    dot: "bg-rose-500",
  },
  ghosted: {
    label: "Ghosted",
    color: "bg-zinc-100 text-zinc-600 border-zinc-200",
    dot: "bg-zinc-400",
  },
};

export function formatSalary(
  min?: number | null,
  max?: number | null,
  currency?: string | null
): string {
  if (min == null && max == null) return "—";
  const fmt = (n: number) => n.toLocaleString("en-US");
  const curr = currency ? ` ${currency}` : "";
  if (min != null && max != null) return `${fmt(min)} – ${fmt(max)}${curr}`;
  if (min != null) return `from ${fmt(min)}${curr}`;
  return `up to ${fmt(max!)}${curr}`;
}

export function formatDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function scoreBadgeClass(score?: number | null): string {
  if (score == null) return "bg-slate-100 text-slate-600";
  if (score >= 80) return "bg-emerald-100 text-emerald-800";
  if (score >= 60) return "bg-amber-100 text-amber-800";
  return "bg-rose-100 text-rose-800";
}
