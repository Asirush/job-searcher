"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Briefcase,
  FileText,
  Kanban,
  LayoutDashboard,
  Plus,
  Settings,
  Cpu,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AddVacancyModal } from "@/components/AddVacancyModal";
import { api } from "@/lib/api";
import type { OllamaHealthResponse } from "@/lib/types";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/pipeline", label: "Pipeline", icon: Kanban },
  { href: "/profile", label: "Master CV", icon: FileText },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [addOpen, setAddOpen] = React.useState(false);
  const [ollamaHealth, setOllamaHealth] =
    React.useState<OllamaHealthResponse | null>(null);

  React.useEffect(() => {
    let active = true;
    api
      .getOllamaHealth()
      .then((res) => {
        if (active) setOllamaHealth(res);
      })
      .catch(() => {
        if (active)
          setOllamaHealth({
            connected: false,
            base_url: "http://host.docker.internal:11434",
            models: [],
            error: "API unreachable",
          });
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r bg-card md:flex">
        <div className="flex h-14 items-center gap-2.5 border-b px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Briefcase className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight">JobVault</div>
            <div className="text-[11px] text-muted-foreground">
              Local CRM &amp; AI CV Tailor
            </div>
          </div>
        </div>

        <div className="p-3">
          <Button
            onClick={() => setAddOpen(true)}
            className="w-full justify-center"
            size="sm"
          >
            <Plus className="h-4 w-4" />
            Add / Import Job
          </Button>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active =
              href === "/"
                ? pathname === "/"
                : pathname.startsWith(href) ||
                  (href === "/pipeline" && pathname.startsWith("/vacancies"));
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                <Icon className="h-4 w-4" />
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t p-3">
          <Link
            href="/settings"
            className="flex items-center gap-2.5 rounded-lg border bg-muted/50 px-3 py-2 text-xs transition-colors hover:bg-muted"
          >
            <Cpu className="h-4 w-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 font-medium">
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    ollamaHealth === null
                      ? "bg-slate-300"
                      : ollamaHealth.connected
                      ? "bg-emerald-500"
                      : "bg-rose-500"
                  )}
                />
                <span>Host Ollama</span>
              </div>
              <div className="truncate text-[11px] text-muted-foreground">
                {ollamaHealth === null
                  ? "Checking..."
                  : ollamaHealth.connected
                  ? `${ollamaHealth.models.length} local model${
                      ollamaHealth.models.length === 1 ? "" : "s"
                    }`
                  : "Not connected"}
              </div>
            </div>
          </Link>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b bg-card px-4 md:hidden">
          <Link href="/" className="flex items-center gap-2 font-bold">
            <Briefcase className="h-4 w-4" />
            JobVault
          </Link>
          <div className="flex items-center gap-2">
            {NAV_ITEMS.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                className="rounded px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                {label}
              </Link>
            ))}
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1600px] flex-1 p-5 md:p-7">
          {children}
        </main>
      </div>

      <AddVacancyModal open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  );
}
