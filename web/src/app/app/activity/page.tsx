"use client";

import { useCallback, useEffect, useState } from "react";
import { api, AuditRow, errMsg, SessionSummary } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import { AuditTable, SessionsTable } from "@/components/Governance";
import { Alert, Kpi, PageHeader, Tabs, fmtNum } from "@/components/ui";
import { Bot, Coins, Wrench } from "lucide-react";

export default function ActivityPage() {
  const { wsId } = useWorkspace();
  const [tab, setTab] = useState<"agents" | "audit">("agents");
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [audit, setAudit] = useState<AuditRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSessions(null);
    api.activity(wsId).then(setSessions).catch((e) => setError(errMsg(e)));
  }, [wsId]);
  useEffect(() => {
    if (tab !== "audit") return;
    setAudit(null);
    api.audit(wsId).then(setAudit).catch((e) => setError(errMsg(e)));
  }, [wsId, tab]);
  const fetcher = useCallback((sid: string) => api.session(wsId, sid), [wsId]);

  const tokens = (sessions ?? []).reduce((a, s) => a + s.input_tokens + s.output_tokens, 0);
  const tools = (sessions ?? []).reduce((a, s) => a + s.tool_calls, 0);

  return (
    <>
      <PageHeader title="Agent activity" />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Kpi label="Agent sessions" value={sessions ? fmtNum(sessions.length) : "—"} icon={Bot} tone="blue" hint="Each research query or analyzer run — click a row below for its full trace" />
        <Kpi label="Tool calls" value={sessions ? fmtNum(tools) : "—"} icon={Wrench} tone="teal" hint="Searches, graph queries and lookups the agents made" />
        <Kpi label="Tokens" value={sessions ? fmtNum(tokens) : "—"} icon={Coins} tone="amber" hint="Model input + output tokens across these sessions" />
      </div>
      <Tabs
        className="mb-6"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "agents", label: "Agent sessions" },
          { key: "audit", label: "Audit log" },
        ]}
      />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {tab === "agents" ? <SessionsTable sessions={sessions} fetcher={fetcher} /> : <AuditTable rows={audit} />}
    </>
  );
}
