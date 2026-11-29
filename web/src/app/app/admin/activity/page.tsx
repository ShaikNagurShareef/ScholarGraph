"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errMsg, SessionSummary } from "@/lib/api";
import { SessionsTable } from "@/components/Governance";
import { AdminGuard } from "../AdminGuard";
import { Alert, PageHeader } from "@/components/ui";

export default function AdminActivityPage() {
  const [rows, setRows] = useState<SessionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.admin.activity().then(setRows).catch((e) => setError(errMsg(e)));
  }, []);
  const fetcher = useCallback((sid: string) => api.admin.session(sid), []);
  return (
    <AdminGuard>
      <PageHeader title="Agent audit" crumbs={[{ label: "Administration", href: "/app/admin" }, { label: "Agent audit" }]} />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      <SessionsTable sessions={rows} fetcher={fetcher} showWorkspace />
    </AdminGuard>
  );
}
