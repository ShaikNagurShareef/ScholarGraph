"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, use, useCallback, useEffect, useState } from "react";
import { ArrowUpRight, Bot, Download, RotateCw } from "lucide-react";
import { AnalysisDetail, api, drainJobs, errMsg, SessionSummary } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import Markdown from "@/components/Markdown";
import { SessionDrawer } from "@/components/SessionTimeline";
import { KIND_META } from "@/lib/kinds";
import { Alert, Button, Card, CopyButton, cx, fmtDateTime, fmtNum, PageHeader, Skeleton, Spinner, StatusPill, toast } from "@/components/ui";

function AnalysisInner({ id }: { id: string }) {
  const ctx = useWorkspace();
  const params = useSearchParams();
  const wsId = params.get("ws") || ctx.wsId;
  const [a, setA] = useState<AnalysisDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trace, setTrace] = useState<SessionSummary | null>(null);

  const load = useCallback(async () => {
    try {
      const x = await api.analysis(wsId, id);
      setA(x);
      setError(null);
      if (x.status === "queued") drainJobs(wsId);
    } catch (e) {
      setError(errMsg(e));
    }
  }, [wsId, id]);

  useEffect(() => {
    load();
  }, [load]);
  const active = a && (a.status === "queued" || a.status === "running");
  useEffect(() => {
    if (!active) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [active, load]);

  const fetchSession = useCallback((sid: string) => api.session(wsId, sid), [wsId]);

  if (error && !a) return <Alert>{error}</Alert>;
  if (!a)
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-1/3" />
        <Skeleton className="h-96 rounded-xl" />
      </div>
    );

  const m = KIND_META[a.kind];
  const usage = (a.data as { usage?: { input_tokens: number; output_tokens: number; calls: number } } | null)?.usage;

  async function retry() {
    try {
      await api.retryAnalysis(wsId, id);
      toast.ok("Analysis restarted");
      load();
    } catch (e) {
      toast.err(errMsg(e));
    }
  }

  function download() {
    const blob = new Blob([a!.markdown ?? ""], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const el = document.createElement("a");
    el.href = url;
    el.download = `${a!.kind}-${a!.id.slice(0, 8)}.md`;
    el.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Analyses", href: "/app/analyses" }, { label: m.label }]}
        title={
          <span className="flex items-center gap-3">
            <span className={cx("flex h-10 w-10 items-center justify-center rounded-xl", m.cls)}>
              <m.icon className="h-5 w-5" />
            </span>
            {m.label}
          </span>
        }
        actions={
          a.status === "done" ? (
            <>
              <CopyButton text={a.markdown ?? ""} label="Copy" size="md" />
              <Button variant="secondary" icon={Download} onClick={download}>
                Export
              </Button>
            </>
          ) : a.status === "failed" ? (
            <Button icon={RotateCw} onClick={retry}>
              Retry
            </Button>
          ) : null
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0">
          {a.status === "failed" && <Alert>{a.error || "Analysis failed"}</Alert>}
          {active && (
            <Card className="!p-8">
              <div className="flex items-center gap-3 text-sm font-medium text-ink-700">
                <Spinner /> {a.status === "queued" ? "Queued" : "Analyzing"}
              </div>
              <div className="mt-6 space-y-3">
                {[11, 10, 9, 11, 7].map((w, i) => (
                  <div key={i} className="skeleton h-3" style={{ width: `${w * 8}%` }} />
                ))}
              </div>
            </Card>
          )}
          {a.status === "done" && (
            <Card className="!px-10 !py-9">
              <Markdown text={a.markdown ?? ""} />
            </Card>
          )}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <Card className="!p-0">
            <dl className="divide-y divide-ink-100 text-sm">
              <Row k="Status" v={<StatusPill status={a.status} />} />
              <Row k="Created" v={fmtDateTime(a.created_at)} />
              {a.options?.venue && <Row k="Venue" v={a.options.venue.toUpperCase()} />}
              {a.options?.mode && <Row k="Mode" v={a.options.mode} />}
              {a.options?.topic && <Row k="Topic" v={a.options.topic} />}
              {usage && <Row k="Tokens" v={`${fmtNum(usage.input_tokens)} in · ${fmtNum(usage.output_tokens)} out`} />}
              {usage && <Row k="Model calls" v={usage.calls} />}
            </dl>
          </Card>
          {a.paper_id && (
            <Link href={`/app/papers/${a.paper_id}`} className="flex items-center justify-between rounded-xl border border-ink-200 bg-white px-4 py-3 text-sm font-medium text-ink-800 shadow-xs hover:bg-ink-50">
              Source paper <ArrowUpRight className="h-4 w-4 text-ink-400" />
            </Link>
          )}
          {a.session_id && (
            <button
              onClick={() =>
                setTrace({
                  session_id: a.session_id!,
                  agent: `analyzer:${a.kind}`,
                  task: a.kind,
                  status: a.status,
                  user: null,
                  workspace: null,
                  steps: 0,
                  tool_calls: 0,
                  input_tokens: usage?.input_tokens ?? 0,
                  output_tokens: usage?.output_tokens ?? 0,
                  started_at: a.created_at,
                  ended_at: a.created_at,
                  duration_s: 0,
                })
              }
              className="flex w-full items-center justify-between rounded-xl border border-ink-200 bg-white px-4 py-3 text-sm font-medium text-ink-800 shadow-xs hover:bg-ink-50"
            >
              <span className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-ink-400" /> Audit trail
              </span>
              <ArrowUpRight className="h-4 w-4 text-ink-400" />
            </button>
          )}
        </aside>
      </div>
      <SessionDrawer session={trace} onClose={() => setTrace(null)} fetcher={fetchSession} />
    </>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <dt className="text-ink-500">{k}</dt>
      <dd className="truncate text-right font-medium capitalize text-ink-900">{v}</dd>
    </div>
  );
}

export default function AnalysisPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={<Spinner />}>
      <AnalysisInner id={id} />
    </Suspense>
  );
}
