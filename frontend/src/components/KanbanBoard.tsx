"use client";

import * as React from "react";
import Link from "next/link";
import {
  DndContext,
  DragEndEvent,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { Building2, GripVertical, MapPin } from "lucide-react";
import { VACANCY_STATUSES, type Vacancy, type VacancyStatus } from "@/lib/types";
import { cn, formatSalary, scoreBadgeClass, STATUS_META } from "@/lib/utils";

interface KanbanBoardProps {
  vacancies: Vacancy[];
  onStatusChange: (vacancyId: string, newStatus: VacancyStatus) => Promise<void>;
}

function KanbanCard({ vacancy }: { vacancy: Vacancy }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({
      id: vacancy.id,
      data: { status: vacancy.status },
    });

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "group rounded-lg border bg-card p-3 shadow-sm transition-shadow hover:shadow-md",
        isDragging && "z-50 opacity-80 ring-2 ring-primary"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <Link
          href={`/vacancies/${vacancy.id}`}
          className="line-clamp-2 text-sm font-semibold leading-snug text-foreground hover:underline"
        >
          {vacancy.title}
        </Link>
        <button
          type="button"
          {...listeners}
          {...attributes}
          className="cursor-grab rounded p-0.5 text-muted-foreground opacity-60 hover:bg-accent hover:opacity-100 active:cursor-grabbing"
          aria-label="Drag vacancy"
        >
          <GripVertical className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
        <Building2 className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate font-medium text-foreground/80">
          {vacancy.company}
        </span>
      </div>

      {vacancy.location && (
        <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <MapPin className="h-3 w-3 shrink-0" />
          <span className="truncate">{vacancy.location}</span>
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5">
        <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-secondary-foreground">
          {vacancy.source}
        </span>
        <div className="flex items-center gap-1.5">
          {vacancy.work_format && (
            <span className="rounded border px-1.5 py-0.5 text-[10px] capitalize text-muted-foreground">
              {vacancy.work_format}
            </span>
          )}
          {vacancy.match_score != null && (
            <span
              className={cn(
                "rounded px-1.5 py-0.5 text-[10px] font-bold",
                scoreBadgeClass(vacancy.match_score)
              )}
            >
              {vacancy.match_score}%
            </span>
          )}
        </div>
      </div>

      {(vacancy.salary_min != null || vacancy.salary_max != null) && (
        <div className="mt-2 border-t pt-1.5 text-[11px] font-medium text-muted-foreground">
          {formatSalary(vacancy.salary_min, vacancy.salary_max, vacancy.currency)}
        </div>
      )}
    </div>
  );
}

function KanbanColumn({
  status,
  items,
}: {
  status: VacancyStatus;
  items: Vacancy[];
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const meta = STATUS_META[status];

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex w-72 shrink-0 flex-col rounded-xl border bg-muted/40 p-2.5 transition-colors",
        isOver && "border-primary bg-primary/5"
      )}
    >
      <div className="mb-2.5 flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <span className={cn("h-2.5 w-2.5 rounded-full", meta.dot)} />
          <span className="text-xs font-semibold uppercase tracking-wide text-foreground">
            {meta.label}
          </span>
        </div>
        <span className="rounded-full bg-card px-2 py-0.5 text-xs font-semibold text-muted-foreground shadow-sm">
          {items.length}
        </span>
      </div>

      <div className="flex min-h-[260px] flex-1 flex-col gap-2">
        {items.map((v) => (
          <KanbanCard key={v.id} vacancy={v} />
        ))}
      </div>
    </div>
  );
}

export function KanbanBoard({ vacancies, onStatusChange }: KanbanBoardProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  const grouped = React.useMemo(() => {
    const map: Record<VacancyStatus, Vacancy[]> = {
      saved: [],
      tailoring: [],
      applied: [],
      hr_screen: [],
      tech_interview: [],
      final: [],
      offer: [],
      rejected: [],
      ghosted: [],
    };
    for (const v of vacancies) {
      if (map[v.status]) map[v.status].push(v);
    }
    return map;
  }, [vacancies]);

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) return;
    const vacancyId = String(active.id);
    const targetStatus = String(over.id) as VacancyStatus;
    const currentStatus = active.data.current?.status as VacancyStatus | undefined;
    if (!VACANCY_STATUSES.includes(targetStatus) || currentStatus === targetStatus) {
      return;
    }
    await onStatusChange(vacancyId, targetStatus);
  };

  return (
    <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
      <div className="flex gap-3 overflow-x-auto pb-4">
        {VACANCY_STATUSES.map((st) => (
          <KanbanColumn key={st} status={st} items={grouped[st]} />
        ))}
      </div>
    </DndContext>
  );
}
