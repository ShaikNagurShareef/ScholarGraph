"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { FlaskConical, Plus, RotateCw } from "lucide-react";
import { KIND_META } from "@/lib/kinds";
import { AnalysisKind, AnalysisSummary, api, drainJobs, errMsg } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import {
  Alert,
  Button,
  Card,
  cx,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  relTime,
  Skeleton,
  StatusPill,
  table,
  Tabs,
  toast,
} from "@/components/ui";


type F = "all" | AnalysisKind;

export default function AnalysesPage() {
  const { wsId } = useWorkspace();
  const router = useRouter();
  const [items, setItems] = useState<AnalysisSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState<F>("all");
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const a = await api.analyses(wsId);
      setItems(a);
      setError(null);
      if (a.some((x) => x.status === "queued")) drainJobs(wsId);
    } catch (e) {
      setError(errMsg(e));
    }
  }, [wsId]);

  useEffect(() => {
    load();
  }, [load]);
  const active = items?.some((a) => a.status === "queued" || a.status === "running");
  useEffect(() => {
    if (!active) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [active, load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items?.length ?? 0 };
    items?.forEach((a) => (c[a.kind] = (c[a.kind] ?? 0) + 1));
    return c;
  }, [items]);
  const rows = (items ?? []).filter((a) => f === "all" || a.kind === f);

  async function retry(a: AnalysisSummary) {
    try {
      await api.retryAnalysis(wsId, a.id);
      toast.ok("Analysis restarted");
      load();
    } catch (e) {
      toast.err(errMsg(e));
    }
  }

  return (
    <>
      <PageHeader
        title="Analyses"
        actions={
          <Button icon={Plus} onClick={() => setOpen(true)}>
            Literature review
          </Button>
        }
      />
      {error && <Alert>{error}</Alert>}
      <Card pad={false} className="overflow-hidden">
        <div className="px-5 pt-4">
          <Tabs<F>
            className="border-none"
            value={f}
            onChange={setF}
            tabs={[
              { key: "all", label: "All", count: counts.all },
              ...(Object.keys(KIND_META) as AnalysisKind[])
                .filter((k) => counts[k])
                .map((k) => ({ key: k as F, label: KIND_META[k].label, count: counts[k] })),
            ]}
          />
        </div>
        {items === null ? (
          <div className="space-y-4 border-t border-ink-200 p-5">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="border-t border-ink-200">
            <EmptyState icon={FlaskConical} title="No analyses yet" action={<Button variant="secondary" onClick={() => router.push("/app")}>Open a paper</Button>} />
          </div>
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>Analysis</th>
                  <th className={table.th}>Subject</th>
                  <th className={table.th}>Status</th>
                  <th className={cx(table.th, "hidden md:table-cell")}>Created</th>
                  <th className={cx(table.th, "w-28")} />
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => {
                  const m = KIND_META[a.kind];
                  return (
                    <tr key={a.id} className={cx(table.tr, "cursor-pointer")} onClick={() => router.push(`/app/analyses/${a.id}`)}>
                      <td className={table.td}>
                        <span className="flex items-center gap-3">
                          <span className={cx("flex h-8 w-8 items-center justify-center rounded-lg", m.cls)}>
                            <m.icon className="h-4 w-4" />
                          </span>
                          <span className="font-medium text-ink-900">{m.label}</span>
                          {a.options?.venue && <span className="text-xs uppercase text-ink-500">{a.options.venue}</span>}
                        </span>
                      </td>
                      <td className={cx(table.td, "max-w-md truncate")}>{a.paper_title || a.options?.topic || "Corpus"}</td>
                      <td className={table.td}>
                        <StatusPill status={a.status} />
                      </td>
                      <td className={cx(table.td, "hidden whitespace-nowrap text-[13px] text-ink-500 md:table-cell")}>{relTime(a.created_at)}</td>
                      <td className={cx(table.td, "text-right")} onClick={(e) => e.stopPropagation()}>
                        {a.status === "failed" && (
                          <Button size="sm" variant="secondary" icon={RotateCw} onClick={() => retry(a)}>
                            Retry
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <LitReviewModal open={open} onClose={() => setOpen(false)} onCreated={(id) => router.push(`/app/analyses/${id}`)} />
    </>
  );
}

function LitReviewModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const { wsId } = useWorkspace();
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!topic.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api.createAnalysis(wsId, { kind: "litreview", options: { topic: topic.trim() } });
      setTopic("");
      onCreated(r.analysis_id);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Literature review"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button form="lit" type="submit" loading={busy}>
            Generate review
          </Button>
        </>
      }
    >
      <form id="lit" onSubmit={submit} className="space-y-4">
        <Field label="Topic">
          <Input autoFocus value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Efficient attention mechanisms" />
        </Field>
        {err && <Alert>{err}</Alert>}
      </form>
    </Modal>
  );
}
