"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, Bot, Building2, CircleAlert, Coins, FileText, FlaskConical, Quote, Sigma, Users } from "lucide-react";
import { AdminOverview, api, errMsg } from "@/lib/api";
import { KIND_META } from "@/lib/kinds";
import { AdminGuard } from "./AdminGuard";
import { Alert, Card, CardHeader, cx, fmtNum, Kpi, PageHeader, Skeleton } from "@/components/ui";

export default function AdminOverviewPage() {
  return (
    <AdminGuard>
      <Overview />
    </AdminGuard>
  );
}

function Overview() {
  const [d, setD] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.admin.overview().then(setD).catch((e) => setError(errMsg(e)));
  }, []);
  if (error) return <Alert>{error}</Alert>;
  if (!d)
    return (
      <div className="grid grid-cols-4 gap-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-28 rounded-xl" />
        ))}
      </div>
    );
  const status = d.papers_by_status;
  const total = Math.max(1, d.papers);
  const max = Math.max(1, ...d.papers_per_day.map((x) => x.count));
  return (
    <>
      <PageHeader title="Platform overview" crumbs={[{ label: "Administration" }]} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Users" value={fmtNum(d.users)} icon={Users} tone="blue" sub={`${d.orgs} organizations · ${d.workspaces} workspaces`} href="/app/admin/users" hint="Registered accounts across all organizations" />
        <Kpi label="Papers" value={fmtNum(d.papers)} icon={FileText} tone="teal" sub={`${status.ready ?? 0} ready · ${status.failed ?? 0} failed`} href="/app/admin/papers" hint="Every paper in every tenant, with extraction stats" />
        <Kpi label="Agent sessions" value={fmtNum(d.agent_sessions)} icon={Bot} tone="violet" sub={`${d.agent_sessions_7d} in last 7 days`} href="/app/admin/activity" hint="Research queries and analyzer runs, each with a step-by-step trace" />
        <Kpi label="Tokens consumed" value={fmtNum(d.input_tokens + d.output_tokens)} icon={Coins} tone="amber" sub={`${fmtNum(d.input_tokens)} in · ${fmtNum(d.output_tokens)} out`} href="/app/admin/activity" hint="Model tokens recorded per agent session" />
        <Kpi label="Verified claims" value={fmtNum(d.verified_claims)} icon={Quote} tone="green" sub={`of ${fmtNum(d.claims)} extracted`} href="/app/admin/papers?status=ready" hint="Claims whose quote matched the source text verbatim" />
        <Kpi label="Equations" value={fmtNum(d.equations)} icon={Sigma} tone="pink" sub={`${fmtNum(d.results)} results · ${fmtNum(d.concepts)} concepts`} href="/app/admin/papers?status=ready" hint="Equations extracted across all tenants" />
        <Kpi label="Analyses" value={fmtNum(d.analyses)} icon={FlaskConical} tone="blue" sub={`${d.jobs_pending} jobs pending`} href="/app/admin/activity" hint="Stored analyzer reports: math, novelty, review, repos and more" />
        <Kpi label="Failed jobs" value={fmtNum(d.jobs_failed)} icon={CircleAlert} tone={d.jobs_failed ? "red" : "gray"} href="/app/admin/papers?status=failed" hint="Ingest or analysis jobs that exhausted retries" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card pad={false} className="lg:col-span-2">
          <CardHeader title="Papers ingested · last 30 days" />
          <div className="flex h-48 items-end gap-1.5 px-5 pb-4 pt-6">
            {d.papers_per_day.length === 0 ? (
              <div className="m-auto text-sm text-ink-500">No ingests yet</div>
            ) : (
              d.papers_per_day.map((x) => (
                <div key={x.date} className="group relative flex flex-1 flex-col items-center justify-end">
                  <div className="w-full max-w-[28px] rounded-t-md bg-brand-500 transition-colors group-hover:bg-brand-600" style={{ height: `${(x.count / max) * 140}px` }} />
                  <div className="mt-2 text-[10px] tabular-nums text-ink-400">{x.date.slice(5)}</div>
                  <div className="pointer-events-none absolute -top-7 hidden rounded bg-ink-900 px-1.5 py-0.5 text-[11px] text-white group-hover:block">{x.count}</div>
                </div>
              ))
            )}
          </div>
        </Card>
        <Card pad={false}>
          <CardHeader title="Pipeline health" />
          <div className="space-y-4 p-5">
            {(["ready", "processing", "queued", "failed"] as const).map((k) => (
              <div key={k}>
                <div className="mb-1.5 flex justify-between text-[13px]">
                  <span className="capitalize text-ink-700">{k}</span>
                  <span className="tabular-nums text-ink-900">{status[k] ?? 0}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-ink-100">
                  <div
                    className={cx("h-full rounded-full", { ready: "bg-emerald-500", processing: "bg-brand-500", queued: "bg-ink-400", failed: "bg-red-500" }[k])}
                    style={{ width: `${((status[k] ?? 0) / total) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card pad={false} className="lg:col-span-2">
          <CardHeader title="Analyses by type" />
          <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-3">
            {Object.entries(KIND_META).map(([k, m]) => (
              <div key={k} className="flex items-center gap-3 rounded-lg border border-ink-200 p-3">
                <span className={cx("flex h-8 w-8 items-center justify-center rounded-lg", m.cls)}>
                  <m.icon className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-lg font-semibold tabular-nums text-ink-900">{d.analyses_by_kind[k] ?? 0}</div>
                  <div className="text-xs text-ink-500">{m.label}</div>
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card pad={false}>
          <CardHeader title="Shortcuts" />
          <div className="divide-y divide-ink-100">
            {[
              ["All papers", "/app/admin/papers", FileText],
              ["Users", "/app/admin/users", Users],
              ["Agent audit", "/app/admin/activity", Bot],
              ["Audit log", "/app/admin/audit", Building2],
            ].map(([l, h, I]) => {
              const Icon = I as typeof FileText;
              return (
                <Link key={h as string} href={h as string} className="flex items-center gap-3 px-5 py-3.5 text-sm font-medium text-ink-800 hover:bg-ink-50">
                  <Icon className="h-4 w-4 text-ink-400" />
                  <span className="flex-1">{l as string}</span>
                  <ArrowUpRight className="h-4 w-4 text-ink-400" />
                </Link>
              );
            })}
          </div>
        </Card>
      </div>
    </>
  );
}
