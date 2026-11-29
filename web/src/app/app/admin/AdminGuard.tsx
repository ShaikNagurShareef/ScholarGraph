"use client";

import { ReactNode } from "react";
import { ShieldAlert } from "lucide-react";
import { useWorkspace } from "@/components/WorkspaceContext";
import { EmptyState } from "@/components/ui";

export function AdminGuard({ children }: { children: ReactNode }) {
  const { me } = useWorkspace();
  if (!me.user.is_admin) return <EmptyState icon={ShieldAlert} title="Administrator access required" />;
  return <>{children}</>;
}
