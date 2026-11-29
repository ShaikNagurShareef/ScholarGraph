"use client";

import { useEffect, useState } from "react";
import { api, AuditRow, errMsg } from "@/lib/api";
import { AuditTable } from "@/components/Governance";
import { AdminGuard } from "../AdminGuard";
import { Alert, PageHeader } from "@/components/ui";

export default function AdminAuditPage() {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.admin.audit().then(setRows).catch((e) => setError(errMsg(e)));
  }, []);
  return (
    <AdminGuard>
      <PageHeader title="Audit log" crumbs={[{ label: "Administration", href: "/app/admin" }, { label: "Audit log" }]} />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      <AuditTable rows={rows} showWorkspace />
    </AdminGuard>
  );
}
