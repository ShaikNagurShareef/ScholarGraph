"use client";

import { useEffect, useState } from "react";
import { Bot, BrainCircuit, CircleAlert, CircleCheck, Coins, Flag, MessageSquareText, Play, Wrench } from "lucide-react";
import { errMsg, SessionEvent, SessionSummary } from "@/lib/api";
import { Alert, Badge, cx, Drawer, fmtDateTime, fmtNum, Spinner, StatusPill } from "@/components/ui";

const ICON: Record<string, { icon: typeof Bot; cls: string; label: string }> = {
  agent_start: { icon: Play, cls: "bg-brand-50 text-brand-600", label: "Agent started" },
  model_step: { icon: BrainCircuit, cls: "bg-violet-50 text-violet-600", label: "Reasoning step" },
  tool_result: { icon: Wrench, cls: "bg-teal-50 text-teal-700", label: "Tool call" },
  answer: { icon: MessageSquareText, cls: "bg-emerald-50 text-emerald-700", label: "Answer produced" },
  agent_end: { icon: Flag, cls: "bg-emerald-50 text-emerald-700", label: "Agent finished" },
  usage: { icon: Coins, cls: "bg-amber-50 text-amber-700", label: "Token usage" },
  error: { icon: CircleAlert, cls: "bg-red-50 text-red-600", label: "Error" },
  analysis_start: { icon: Play, cls: "bg-brand-50 text-brand-600", label: "Analysis started" },
  analysis_end: { icon: Flag, cls: "bg-emerald-50 text-emerald-700", label: "Analysis finished" },
};

export function AgentLabel({ agent }: { agent: string }) {
  const name = agent.startsWith("analyzer:") ? agent.slice(9) : agent;
  const label = { lead: "Lead agent", math: "Math audit", novelty: "Novelty", review: "Peer review", repos: "Repo scout", litreview: "Literature review", buildon: "Build-on planner" }[name] ?? name.replace(/_/g, " ");
  return (
    <span className="flex items-center gap-2">
      <span className={cx("flex h-7 w-7 items-center justify-center rounded-lg", agent.startsWith("analyzer:") ? "bg-violet-50 text-violet-700" : "bg-brand-50 text-brand-700")}>
        {agent.startsWith("analyzer:") ? <BrainCircuit className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
      </span>
      <span className="font-medium capitalize text-ink-900">{label}</span>
    </span>
  );
}

export function SessionDrawer({
  session,
  onClose,
  fetcher,
}: {
  session: SessionSummary | null;
  onClose: () => void;
  fetcher: (sid: string) => Promise<SessionEvent[]>;
}) {
  const [events, setEvents] = useState<SessionEvent[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!session) return;
    setEvents(null);
    setErr(null);
    fetcher(session.session_id).then(setEvents).catch((e) => setErr(errMsg(e)));
  }, [session, fetcher]);

  return (
    <Drawer open={!!session} onClose={onClose} title={session ? <AgentLabel agent={session.agent} /> : ""}>
      {session && (
        <>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-xl border border-ink-200 bg-ink-50 p-4 text-sm">
            <Meta k="Status" v={<StatusPill status={session.status} />} />
            <Meta k="Initiated by" v={session.user?.email ?? "System"} />
            <Meta k="Started" v={fmtDateTime(session.started_at)} />
            <Meta k="Duration" v={`${session.duration_s}s`} />
            <Meta k="Reasoning steps" v={session.steps} />
            <Meta k="Tool calls" v={session.tool_calls} />
            <Meta k="Input tokens" v={fmtNum(session.input_tokens)} />
            <Meta k="Output tokens" v={fmtNum(session.output_tokens)} />
            {session.workspace && <Meta k="Workspace" v={session.workspace.name} />}
            <Meta k="Session ID" v={<span className="font-mono text-xs">{session.session_id.slice(0, 12)}</span>} />
          </dl>
          {session.task && (
            <div className="mt-5">
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-ink-500">Task</div>
              <p className="text-sm leading-6 text-ink-800">{session.task}</p>
            </div>
          )}
          <div className="mb-3 mt-6 text-xs font-semibold uppercase tracking-wider text-ink-500">Timeline</div>
          {err && <Alert>{err}</Alert>}
          {!events && !err && <Spinner />}
          {events && (
            <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-px before:bg-ink-200">
              {events.map((e) => {
                const meta = ICON[e.type] ?? { icon: CircleCheck, cls: "bg-ink-100 text-ink-600", label: e.type };
                return (
                  <li key={e.id} className="relative flex gap-3.5">
                    <span className={cx("relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ring-4 ring-white", meta.cls)}>
                      <meta.icon className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1 pt-0.5">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[13px] font-semibold text-ink-900">
                          {e.type === "tool_result" ? <span className="font-mono">{String(e.payload.tool)}</span> : meta.label}
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-ink-400">{new Date(e.ts).toLocaleTimeString()}</span>
                      </div>
                      <EventBody e={e} />
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </>
      )}
    </Drawer>
  );
}

function EventBody({ e }: { e: SessionEvent }) {
  const p = e.payload as Record<string, unknown>;
  if (e.type === "model_step") {
    const calls = (p.tool_calls as { name: string }[]) ?? [];
    return (
      <div className="mt-1 space-y-1.5">
        {p.thought ? <p className="text-[13px] leading-5 text-ink-600">{String(p.thought)}</p> : null}
        {calls.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {calls.map((c, i) => (
              <Badge key={i} tone="gray">
                <span className="font-mono">{c.name}</span>
              </Badge>
            ))}
          </div>
        )}
      </div>
    );
  }
  if (e.type === "tool_result")
    return (
      <pre className="mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-ink-50 p-2.5 font-mono text-[11.5px] leading-4 text-ink-600">
        {JSON.stringify(p.args)}
        {"\n→ "}
        {String(p.result_preview ?? "").slice(0, 600)}
      </pre>
    );
  if (e.type === "usage")
    return (
      <p className="mt-0.5 text-[13px] text-ink-600">
        {fmtNum(Number(p.input_tokens ?? 0))} in · {fmtNum(Number(p.output_tokens ?? 0))} out · {String(p.calls ?? 0)} model calls
      </p>
    );
  if (e.type === "agent_start") return <p className="mt-0.5 line-clamp-3 text-[13px] text-ink-600">{String(p.task ?? "")}</p>;
  if (e.type === "error") return <p className="mt-0.5 text-[13px] text-red-700">{String(p.message ?? "")}</p>;
  if (e.type === "answer")
    return <p className="mt-0.5 text-[13px] text-ink-600">{String(p.citations ?? 0)} citations</p>;
  return null;
}

function Meta({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-ink-500">{k}</dt>
      <dd className="mt-0.5 font-medium text-ink-900">{v}</dd>
    </div>
  );
}
