"use client";

import { Suspense, use } from "react";
import PaperView from "@/components/PaperView";
import { useWorkspace } from "@/components/WorkspaceContext";

export default function PaperPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { wsId } = useWorkspace();
  return <Suspense><PaperView wsId={wsId} paperId={id} crumbs={[{ label: "Library", href: "/app" }]} /></Suspense>;
}
