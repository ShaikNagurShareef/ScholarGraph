"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { AnalysisSummary, api, errMsg } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import { Button, Card, Empty, ErrorBox, fmtDate, inputCls, PageHeader, Spinner, StatusBadge } from "@/components/ui";

const KIND_LABEL: Record<string, string> = {
  math: "Math audit",
  novelty: "Novelty",
  review: "Peer review",
  repos: "Repo scout",
  litreview: "Literature review",
  buildon: "Build-on plan",
};

export default function AnalysesPage() {
  const { wsId } = useWorkspace();
  const router = useRouter();
  const [items, setItems] = useState<AnalysisSummary[] | null>(null);
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await api.analyses(wsId));
    } catch (e) {
      setError(errMsg(e));
    }
  }, [wsId]);

  useEffect(() => {
    setItems(null);
    load();
  }, [load]);

  const active = (items ?? []).some((a) => a.status !== "done" && a.status !== "failed");
  useEffect(() => {
    if (!active) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [active, load]);

  async function createLitReview(e: FormEvent) {
    e.preventDefault();
    if (!topic.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.createAnalysis(wsId, { kind: "litreview", options: { topic: topic.trim() } });
      router.push(`/app/analyses/${r.analysis_id}`);
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl p-6">
      <PageHeader title="Analyses" subtitle="Agent-generated reports over your papers." />

      <Card>
        <form onSubmit={createLitReview} className="space-y-3">
          <h2 className="text-sm font-semibold text-white">New literature review</h2>
          <div className="flex gap-2">
            <input
              className={inputCls}
              placeholder="Topic, e.g. diffusion models for medical image segmentation"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />
            <Button type="submit" disabled={busy || !topic.trim()}>
              {busy ? <Spinner /> : "Start"}
            </Button>
          </div>
          <p className="text-xs text-zinc-500">
            Per-paper analyses (math audit, novelty, peer review, repos, build-on) are started from a paper&apos;s page.
          </p>
        </form>
      </Card>

      <div className="mt-4">
        <ErrorBox message={error} />
      </div>

      <div className="mt-6">
        {items === null ? (
          <Spinner className="h-6 w-6" />
        ) : items.length === 0 ? (
          <Empty>No analyses yet.</Empty>
        ) : (
          <div className="divide-y divide-zinc-800 overflow-hidden rounded-lg border border-zinc-800">
            {items.map((a) => (
              <Link
                key={a.id}
                href={`/app/analyses/${a.id}`}
                className="flex flex-wrap items-center justify-between gap-3 bg-zinc-950 px-4 py-3 hover:bg-zinc-900"
              >
                <div className="min-w-0">
                  <div className="font-medium text-zinc-100">{KIND_LABEL[a.kind] ?? a.kind}</div>
                  {a.paper_title && <div className="truncate text-xs text-zinc-500">{a.paper_title}</div>}
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-zinc-500">{fmtDate(a.created_at)}</span>
                  <StatusBadge status={a.status} />
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
