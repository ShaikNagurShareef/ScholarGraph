"use client";

import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { AdminUser, api, errMsg } from "@/lib/api";
import { AdminGuard } from "../AdminGuard";
import { Alert, Avatar, Badge, Card, cx, EmptyState, PageHeader, relTime, Skeleton, table } from "@/components/ui";

export default function AdminUsersPage() {
  return (
    <AdminGuard>
      <UsersList />
    </AdminGuard>
  );
}

function UsersList() {
  const [rows, setRows] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.admin.users().then(setRows).catch((e) => setError(errMsg(e)));
  }, []);
  return (
    <>
      <PageHeader title="Users" crumbs={[{ label: "Administration", href: "/app/admin" }, { label: "Users" }]} />
      {error && <Alert>{error}</Alert>}
      <Card pad={false} className="overflow-hidden">
        {rows === null ? (
          <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : rows.length === 0 ? (
          <EmptyState icon={Users} title="No users" compact />
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>User</th>
                  <th className={table.th}>Organizations</th>
                  <th className={cx(table.th, "text-right")}>Agent sessions</th>
                  <th className={table.th}>Last sign-in</th>
                  <th className={table.th}>Joined</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id} className={table.tr}>
                    <td className={table.td}>
                      <span className="flex items-center gap-3">
                        <Avatar name={u.name || u.email} />
                        <span>
                          <span className="flex items-center gap-2 font-medium text-ink-900">
                            {u.name || u.email.split("@")[0]}
                            {u.is_admin && <Badge tone="blue">Admin</Badge>}
                          </span>
                          <span className="text-[13px] text-ink-500">{u.email}</span>
                        </span>
                      </span>
                    </td>
                    <td className={table.td}>
                      <div className="flex flex-wrap gap-1">
                        {u.orgs.map((o, i) => (
                          <Badge key={i} tone="gray">
                            {o.org} · {o.role}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className={cx(table.td, "text-right tabular-nums")}>{u.agent_sessions}</td>
                    <td className={cx(table.td, "text-[13px] text-ink-500")}>{u.last_login_at ? relTime(u.last_login_at) : "—"}</td>
                    <td className={cx(table.td, "text-[13px] text-ink-500")}>{relTime(u.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
