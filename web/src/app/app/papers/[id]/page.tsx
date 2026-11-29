"use client";

import { use } from "react";
import PaperView from "@/components/PaperView";
import { useWorkspace } from "@/components/WorkspaceContext";

export default function PaperPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { wsId } = useWorkspace();
  return <PaperView wsId={wsId} paperId={id} crumbs={[{ label: "Library", href: "/app" }]} />;
}
