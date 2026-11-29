"use client";

import { use } from "react";
import PaperView from "@/components/PaperView";
import { AdminGuard } from "../../../AdminGuard";

export default function AdminPaperPage({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = use(params);
  return (
    <AdminGuard>
      <PaperView
        admin
        wsId={ws}
        paperId={id}
        crumbs={[
          { label: "Administration", href: "/app/admin" },
          { label: "All papers", href: "/app/admin/papers" },
        ]}
      />
    </AdminGuard>
  );
}
