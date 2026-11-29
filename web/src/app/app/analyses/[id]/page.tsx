"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AnalysisDetail, api, errMsg } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import Markdown from "@/components/Markdown";
import { Card, CopyButton, ErrorBox, fmtDate, Spinner, StatusBadge } from "@/components/ui";

const KIND_LABEL: Record<string, string> = {
  math: "Math audit",
  novelty: "Novelty assessment",
  review: "Peer review",
  repos: "Repository scout",
  litreview: "Literature review",
  buildon: "Build-on plan",
};

export default function AnalysisPage() {
  const { id } = useParams<{ id: string }>();
  const { wsId } = useWorkspace();
  const [a, setA] = useState<AnalysisDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showRaw, setShowRaw] = useState(false);

  const load = useCallback(async () => {
    try {
      setA(await api.analysis(wsId, id));
    } catch (e) {
      setError(errMsg(e));
    }
  }, [wsId, id]);

  useEffect(() => {
    load();
  }, [load]);

  const finished = a && (a.status === "done" || a.status === "failed");
  useEffect(() => {
    if (!a || finished) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [a, finished, load]);

  if (!a) {
    return <div className="p-6">{error ? <ErrorBox message={error} /> : <Spinner className="h-6 w-6" />}</div>;
  }

  return (
    <div className="mx-auto max-w-4xl p-6">
      <Link href="/app/analyses" className="text-xs text-zinc-500 hover:text-zinc-300">
        &larr; Analyses
      </Link>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">{KIND_LABEL[a.kind] ?? a.kind}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-zinc-500">
            <StatusBadge status={a.status} />
            <span>{fmtDate(a.created_at)}</span>
            {a.paper_id && (
              <Link href={`/app/papers/${a.paper_id}`} className="text-indigo-400 hover:text-indigo-300">
                View paper
              </Link>
            )}
            {a.session_id && <span className="font-mono">session {a.session_id}</span>}
          </div>
        </div>
        {a.markdown && <CopyButton text={a.markdown} label="Copy markdown" />}
      </div>

      <div className="mt-6 space-y-4">
        <ErrorBox message={error} />
        {a.status === "failed" && <ErrorBox message={a.error || "Analysis failed."} />}
        {!finished && (
          <Card className="flex items-center gap-3 text-sm text-zinc-300">
            <Spinner /> The agent is working on this analysis. This page refreshes automatically.
          </Card>
        )}
        {a.markdown && (
          <Card className="p-6">
            <Markdown text={a.markdown} />
          </Card>
        )}
        {a.data != null && (
          <div className="rounded-lg border border-zinc-800">
            <button
              onClick={() => setShowRaw((s) => !s)}
              className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm text-zinc-400 hover:text-zinc-200"
            >
              <span>{showRaw ? "▾" : "▸"}</span> Raw data (JSON)
            </button>
            {showRaw && (
              <pre className="max-h-[600px] overflow-auto border-t border-zinc-800 bg-zinc-950 p-4 font-mono text-xs text-zinc-300">
                {JSON.stringify(a.data, null, 2)}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
