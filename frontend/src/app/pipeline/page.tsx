"use client";

import * as React from "react";
import { Kanban, Plus, RefreshCw, Table as TableIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { KanbanBoard } from "@/components/KanbanBoard";
import { VacancyTable } from "@/components/VacancyTable";
import { AddVacancyModal } from "@/components/AddVacancyModal";
import { api } from "@/lib/api";
import type { Vacancy, VacancyStatus } from "@/lib/types";

export default function PipelinePage() {
  const [view, setView] = React.useState<"kanban" | "table">("kanban");
  const [vacancies, setVacancies] = React.useState<Vacancy[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [addOpen, setAddOpen] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.listVacancies();
      setVacancies(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load vacancies");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  const handleStatusChange = async (
    vacancyId: string,
    newStatus: VacancyStatus
  ) => {
    const previous = vacancies;
    setVacancies((cur) =>
      cur.map((v) => (v.id === vacancyId ? { ...v, status: newStatus } : v))
    );
    try {
      const updated = await api.updateVacancy(vacancyId, { status: newStatus });
      setVacancies((cur) =>
        cur.map((v) => (v.id === vacancyId ? updated : v))
      );
    } catch (err) {
      setVacancies(previous);
      setError(err instanceof Error ? err.message : "Status update failed");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Pipeline</h1>
          <p className="text-sm text-muted-foreground">
            Drag cards across stages to update status and auto-log timeline events.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border bg-card p-1">
            <button
              type="button"
              onClick={() => setView("kanban")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium ${
                view === "kanban"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Kanban className="h-3.5 w-3.5" />
              Kanban
            </button>
            <button
              type="button"
              onClick={() => setView("table")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium ${
                view === "table"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <TableIcon className="h-3.5 w-3.5" />
              Table
            </button>
          </div>

          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Add Job
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading && vacancies.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-72 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      ) : view === "kanban" ? (
        <KanbanBoard
          vacancies={vacancies}
          onStatusChange={handleStatusChange}
        />
      ) : (
        <VacancyTable
          vacancies={vacancies}
          onStatusChange={handleStatusChange}
        />
      )}

      <AddVacancyModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onCreated={() => {
          load();
        }}
      />
    </div>
  );
}
