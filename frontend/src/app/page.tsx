"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  Send,
  TrendingUp,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/lib/api";
import { VACANCY_STATUSES, type DashboardMetrics } from "@/lib/types";
import { cn, formatDateTime, STATUS_META } from "@/lib/utils";

export default function DashboardPage() {
  const [metrics, setMetrics] = React.useState<DashboardMetrics | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    api
      .getDashboardMetrics()
      .then(setMetrics)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Failed to load dashboard")
      );
  }, []);

  if (error) {
    return (
      <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
        Could not load dashboard metrics: {error}
      </div>
    );
  }

  if (!metrics) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-48 animate-pulse rounded bg-muted" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      </div>
    );
  }

  const maxStageCount = Math.max(
    1,
    ...VACANCY_STATUSES.map((s) => metrics.by_status[s] || 0)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Track your application funnel, response rate, and upcoming follow-ups.
          </p>
        </div>
        <Link
          href="/pipeline"
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Open Pipeline
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Total Tracked
            </CardTitle>
            <Briefcase className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{metrics.total_vacancies}</div>
            <p className="mt-1 text-xs text-muted-foreground">
              Across all pipeline stages
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Applied &amp; Active
            </CardTitle>
            <Send className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{metrics.applied_or_beyond}</div>
            <p className="mt-1 text-xs text-muted-foreground">
              Applications submitted
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Response Rate
            </CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{metrics.response_rate}%</div>
            <p className="mt-1 text-xs text-muted-foreground">
              {metrics.responses_received} employer responses
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Interview Conversion
            </CardTitle>
            <CheckCircle2 className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{metrics.interview_rate}%</div>
            <p className="mt-1 text-xs text-muted-foreground">
              Reached HR screen or beyond
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Pipeline Funnel</CardTitle>
            <CardDescription>
              Distribution of tracked vacancies across every hiring stage.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {VACANCY_STATUSES.map((status) => {
              const count = metrics.by_status[status] || 0;
              const pct = Math.round((count / maxStageCount) * 100);
              const meta = STATUS_META[status];
              return (
                <div key={status} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 font-medium">
                      <span className={cn("h-2 w-2 rounded-full", meta.dot)} />
                      {meta.label}
                    </div>
                    <span className="font-semibold text-muted-foreground">
                      {count}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-secondary">
                    <div
                      className={cn("h-full rounded-full transition-all", meta.dot)}
                      style={{ width: `${count === 0 ? 0 : Math.max(4, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4" />
              Upcoming Follow-ups
            </CardTitle>
            <CardDescription>
              Vacancies scheduled for recruiter or application follow-up.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {metrics.upcoming_followups.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No follow-ups scheduled. Set a follow-up date inside any vacancy
                workspace.
              </p>
            ) : (
              <div className="space-y-3">
                {metrics.upcoming_followups.map((item) => (
                  <Link
                    key={item.vacancy_id}
                    href={`/vacancies/${item.vacancy_id}`}
                    className="block rounded-lg border p-3 transition-colors hover:bg-muted/50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">
                        {item.title}
                      </span>
                      <Badge variant="outline">
                        {STATUS_META[item.status]?.label || item.status}
                      </Badge>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                      <span>{item.company}</span>
                      <span>{formatDateTime(item.next_followup_at)}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent Activity</CardTitle>
          <CardDescription>
            Latest status changes, interviews, notes, and HeadHunter sync events.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {metrics.recent_events.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No activity logged yet. Add a vacancy or clip one with the browser
              extension to get started.
            </p>
          ) : (
            <div className="divide-y">
              {metrics.recent_events.map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                >
                  <div>
                    <Link
                      href={`/vacancies/${ev.vacancy_id}`}
                      className="font-medium hover:underline"
                    >
                      {ev.title}
                    </Link>
                    {ev.body && (
                      <p className="text-xs text-muted-foreground">{ev.body}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Badge variant="secondary">{ev.event_type}</Badge>
                    <span>{formatDateTime(ev.occurred_at)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
