"use client";

import { useMemo, useState } from "react";
import { Bot, ScrollText, Search } from "lucide-react";
import { AuditRow, SessionEvent, SessionSummary } from "@/lib/api";
import { AgentLabel, SessionDrawer } from "@/components/SessionTimeline";
import { Avatar, Card, cx, EmptyState, fmtDateTime, fmtNum, Input, relTime, Skeleton, StatusPill, table } from "@/components/ui";

export function SessionsTable({
  sessions,
  fetcher,
  showWorkspace = false,
}: {
  sessions: SessionSummary[] | null;
  fetcher: (sid: string) => Promise<SessionEvent[]>;
  showWorkspace?: boolean;
}) {
  const [open, setOpen] = useState<SessionSummary | null>(null);
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (sessions ?? []).filter(
      (s) => !n || [s.agent, s.task, s.user?.email, s.workspace?.name].some((v) => v?.toLowerCase().includes(n)),
    );
  }, [sessions, q]);

  return (
    <Card pad={false} className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-ink-200 px-5 py-3">
        <span className="text-sm font-semibold text-ink-900">Agent sessions</span>
        <Input icon={Search} placeholder="Filter by agent, user, task" className="w-72" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {sessions === null ? (
        <div className="space-y-3 p-5">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-9" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState icon={Bot} title="No agent activity" compact />
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <thead>
              <tr>
                <th className={table.th}>Agent</th>
                <th className={table.th}>Task</th>
                <th className={table.th}>Initiated by</th>
                {showWorkspace && <th className={cx(table.th, "hidden lg:table-cell")}>Workspace</th>}
                <th className={cx(table.th, "text-right")}>Tools</th>
                <th className={cx(table.th, "hidden text-right md:table-cell")}>Tokens</th>
                <th className={table.th}>Status</th>
                <th className={cx(table.th, "hidden md:table-cell")}>When</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.session_id} className={cx(table.tr, "cursor-pointer")} onClick={() => setOpen(s)}>
                  <td className={table.td}>
                    <AgentLabel agent={s.agent} />
                  </td>
                  <td className={cx(table.td, "max-w-[280px] truncate")}>{s.task || "—"}</td>
                  <td className={table.td}>
                    {s.user ? (
                      <span className="flex items-center gap-2">
                        <Avatar name={s.user.name || s.user.email} size={24} />
                        <span className="truncate text-[13px]">{s.user.email}</span>
                      </span>
                    ) : (
                      <span className="text-[13px] text-ink-400">System</span>
                    )}
                  </td>
                  {showWorkspace && <td className={cx(table.td, "hidden truncate lg:table-cell")}>{s.workspace?.name ?? "—"}</td>}
                  <td className={cx(table.td, "text-right tabular-nums")}>{s.tool_calls}</td>
                  <td className={cx(table.td, "hidden text-right tabular-nums md:table-cell")}>{fmtNum(s.input_tokens + s.output_tokens)}</td>
                  <td className={table.td}>
                    <StatusPill status={s.status} />
                  </td>
                  <td className={cx(table.td, "hidden whitespace-nowrap text-[13px] text-ink-500 md:table-cell")} title={fmtDateTime(s.started_at)}>
                    {relTime(s.started_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <SessionDrawer session={open} onClose={() => setOpen(null)} fetcher={fetcher} />
    </Card>
  );
}

const ACTION_LABEL: Record<string, string> = {
  signup: "Account created",
  "auth.login": "Signed in",
  "agent.ask": "Research query",
  "paper.add": "Paper added",
  "paper.upload": "PDF uploaded",
  "paper.delete": "Paper deleted",
  "paper.retry": "Ingest retried",
  "paper.retry_failed": "Bulk retry",
  "analysis.retry": "Analysis retried",
  "apikey.create": "API key created",
  "apikey.revoke": "API key revoked",
  "workspace.create": "Workspace created",
  "workspace.update": "Workspace updated",
  "member.add": "Member added",
};

export function AuditTable({ rows, showWorkspace = false }: { rows: AuditRow[] | null; showWorkspace?: boolean }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (rows ?? []).filter((r) => !n || [r.action, r.target, r.user_email, r.workspace].some((v) => v?.toLowerCase().includes(n)));
  }, [rows, q]);
  return (
    <Card pad={false} className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-ink-200 px-5 py-3">
        <span className="text-sm font-semibold text-ink-900">Audit log</span>
        <Input icon={Search} placeholder="Filter events" className="w-72" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {rows === null ? (
        <div className="space-y-3 p-5">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-8" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <EmptyState icon={ScrollText} title="No events" compact />
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <thead>
              <tr>
                <th className={table.th}>Time</th>
                <th className={table.th}>Actor</th>
                <th className={table.th}>Event</th>
                <th className={table.th}>Target</th>
                {showWorkspace && <th className={cx(table.th, "hidden lg:table-cell")}>Workspace</th>}
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className={table.tr}>
                  <td className={cx(table.td, "whitespace-nowrap text-[13px] tabular-nums text-ink-500")}>{fmtDateTime(r.ts)}</td>
                  <td className={cx(table.td, "text-[13px]")}>{r.user_email ?? "System"}</td>
                  <td className={table.td}>
                    <span className="font-medium text-ink-900">{ACTION_LABEL[r.action] ?? r.action}</span>
                    <span className="ml-2 font-mono text-[11px] text-ink-400">{r.action}</span>
                  </td>
                  <td className={cx(table.td, "max-w-[320px] truncate text-[13px]")} title={r.target}>
                    {r.target || "—"}
                  </td>
                  {showWorkspace && <td className={cx(table.td, "hidden text-[13px] lg:table-cell")}>{r.workspace ?? "—"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
