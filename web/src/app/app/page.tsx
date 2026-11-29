"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { DragEvent, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpenCheck,
  FileText,
  FileUp,
  Lightbulb,
  MoreHorizontal,
  Plus,
  Quote,
  RotateCw,
  Search,
  Sigma,
  Table2,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { api, drainJobs, errMsg, PaperSummary, Stats } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import {
  Alert,
  Button,
  Card,
  cx,
  EmptyState,
  Field,
  fmtNum,
  IconButton,
  Kpi,
  Menu,
  Modal,
  PageHeader,
  relTime,
  Segmented,
  Skeleton,
  StatusPill,
  table,
  Tabs,
  Textarea,
  toast,
  Input,
  Tooltip,
} from "@/components/ui";

type Filter = "all" | "ready" | "active" | "failed";

export default function LibraryPage() {
  return (
    <Suspense>
      <Library />
    </Suspense>
  );
}

function Library() {
  const { wsId, me } = useWorkspace();
  const router = useRouter();
  const params = useSearchParams();
  const [papers, setPapers] = useState<PaperSummary[] | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>((params.get("f") as Filter) || "all");
  useEffect(() => {
    const f = params.get("f") as Filter | null;
    if (f) setFilter(f);
  }, [params]);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [retryingAll, setRetryingAll] = useState(false);
  const wsName = me.workspaces.find((w) => w.id === wsId)?.name ?? "Library";

  const load = useCallback(async () => {
    try {
      const [p, s] = await Promise.all([api.papers(wsId), api.stats(wsId)]);
      setPapers(p);
      setStats(s);
      setError(null);
      if (p.some((x) => x.status === "queued")) drainJobs(wsId);
    } catch (e) {
      setError(errMsg(e));
    }
  }, [wsId]);

  useEffect(() => {
    setPapers(null);
    load();
  }, [load]);

  const active = papers?.some((p) => p.status === "queued" || p.status === "processing");
  useEffect(() => {
    if (!active) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [active, load]);

  const counts = useMemo(() => {
    const c = { all: 0, ready: 0, active: 0, failed: 0 };
    for (const p of papers ?? []) {
      c.all++;
      if (p.status === "ready") c.ready++;
      else if (p.status === "failed") c.failed++;
      else c.active++;
    }
    return c;
  }, [papers]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (papers ?? []).filter((p) => {
      if (filter === "ready" && p.status !== "ready") return false;
      if (filter === "failed" && p.status !== "failed") return false;
      if (filter === "active" && !(p.status === "queued" || p.status === "processing")) return false;
      if (!needle) return true;
      return [p.title, p.authors.join(" "), p.arxiv_id, p.doi].some((v) => v?.toLowerCase().includes(needle));
    });
  }, [papers, filter, q]);

  async function retry(p: PaperSummary) {
    try {
      await api.retryPaper(wsId, p.id);
      toast.ok("Ingest restarted");
      load();
    } catch (e) {
      toast.err(errMsg(e));
    }
  }

  async function retryAll() {
    setRetryingAll(true);
    try {
      const r = await api.retryFailed(wsId);
      toast.ok(`${r.retried} paper${r.retried === 1 ? "" : "s"} re-queued`);
      load();
    } catch (e) {
      toast.err(errMsg(e));
    } finally {
      setRetryingAll(false);
    }
  }

  async function remove(p: PaperSummary) {
    if (!confirm(`Delete “${p.title}”? Extracted claims, equations and analyses are removed too.`)) return;
    try {
      await api.deletePaper(wsId, p.id);
      toast.ok("Paper deleted");
      load();
    } catch (e) {
      toast.err(errMsg(e));
    }
  }

  return (
    <>
      <PageHeader
        title="Library"
        crumbs={[{ label: wsName }]}
        actions={
          <>
            {counts.failed > 0 && (
              <Button variant="secondary" icon={RotateCw} loading={retryingAll} onClick={retryAll}>
                Retry failed ({counts.failed})
              </Button>
            )}
            <Button icon={Plus} onClick={() => setAdding(true)}>
              Add papers
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi
          label="Papers"
          value={stats ? fmtNum(stats.ready) : "—"}
          icon={FileText}
          tone="blue"
          sub={stats && stats.processing > 0 ? `${stats.processing} in progress` : undefined}
          href="/app?f=ready#papers"
          hint="Fully processed papers in this workspace"
        />
        <Kpi label="Concepts" value={stats ? fmtNum(stats.concepts) : "—"} icon={Lightbulb} tone="teal" href="/app/concepts" hint="Canonical tasks, methods, models, datasets and metrics, merged across papers" />
        <Kpi
          label="Verified claims"
          value={stats ? fmtNum(stats.verified_claims) : "—"}
          icon={Quote}
          tone="violet"
          href="/app/claims?verified=verified"
          hint="Claims whose supporting quote was found verbatim in the paper"
          sub={stats && stats.claims > 0 ? `${Math.round((100 * stats.verified_claims) / stats.claims)}% of ${fmtNum(stats.claims)}` : undefined}
        />
        <Kpi
          label="Equations"
          value={stats ? fmtNum(stats.equations) : "—"}
          icon={Sigma}
          tone="amber"
          sub={stats ? <Link href="/app/results" className="font-medium text-brand-700 hover:underline">{fmtNum(stats.results)} results →</Link> : undefined}
          href="/app/equations"
          hint="Display equations with roles, symbols and dependencies"
        />
      </div>

      {error && (
        <div className="mt-6">
          <Alert action={<Button variant="secondary" size="sm" onClick={load}>Retry</Button>}>{error}</Alert>
        </div>
      )}

      <Card pad={false} className="mt-8 overflow-hidden scroll-mt-6" >
        <span id="papers" />
        <div className="flex flex-wrap items-end justify-between gap-4 px-5 pt-4">
          <Tabs<Filter>
            className="border-none"
            value={filter}
            onChange={setFilter}
            tabs={[
              { key: "all", label: "All", count: counts.all },
              { key: "ready", label: "Ready", count: counts.ready },
              { key: "active", label: "In progress", count: counts.active },
              { key: "failed", label: "Failed", count: counts.failed },
            ]}
          />
          <Input icon={Search} className="mb-3 w-full sm:w-72" placeholder="Search papers" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>

        {papers === null ? (
          <div className="space-y-4 border-t border-ink-200 p-5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-4">
                <Skeleton className="h-9 w-9 rounded-lg" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="w-2/5" />
                  <Skeleton className="h-3 w-1/4" />
                </div>
              </div>
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="border-t border-ink-200">
            {papers.length === 0 ? (
              <EmptyState
                icon={BookOpenCheck}
                title="Your library is empty"
                action={
                  <Button icon={Plus} onClick={() => setAdding(true)}>
                    Add papers
                  </Button>
                }
              />
            ) : (
              <EmptyState icon={Search} title="No matching papers" compact />
            )}
          </div>
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>Paper</th>
                  <th className={cx(table.th, "hidden md:table-cell")}>Year</th>
                  <th className={cx(table.th, "hidden xl:table-cell")}>Extracted</th>
                  <th className={cx(table.th, "hidden md:table-cell")}>Source</th>
                  <th className={table.th}>Status</th>
                  <th className={cx(table.th, "hidden lg:table-cell")}>Added</th>
                  <th className={cx(table.th, "w-24")} />
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr
                    key={p.id}
                    className={cx(table.tr, p.status === "ready" && "cursor-pointer")}
                    onClick={() => p.status === "ready" && router.push(`/app/papers/${p.id}`)}
                  >
                    <td className={table.td}>
                      <div className="flex items-center gap-3.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-ink-200 bg-ink-50 text-ink-500">
                          <FileText className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 max-w-[560px]">
                          <Link
                            href={`/app/papers/${p.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="block truncate font-medium text-ink-900 hover:text-brand-700"
                          >
                            {p.title || p.source || "Untitled"}
                          </Link>
                          <div className="mt-0.5 truncate text-[13px] text-ink-500">
                            {p.status === "failed" && p.error ? (
                              <span className="text-red-600">{p.error}</span>
                            ) : p.status === "processing" && p.progress ? (
                              <span className="text-brand-700">{capitalize(p.progress)}…</span>
                            ) : (
                              authorLine(p.authors) || "—"
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className={cx(table.td, "hidden tabular-nums md:table-cell")}>{p.year ?? "—"}</td>
                    <td className={cx(table.td, "hidden xl:table-cell")} onClick={(e) => e.stopPropagation()}>
                      {p.status === "ready" && p.counts ? <Coverage c={p.counts} pid={p.id} /> : <span className="text-ink-300">—</span>}
                    </td>
                    <td className={cx(table.td, "hidden md:table-cell")}>
                      <span className="text-[13px] text-ink-600">{p.arxiv_id ? `arXiv ${p.arxiv_id}` : p.doi ? "DOI" : p.source?.startsWith("upload:") ? "Upload" : "URL"}</span>
                    </td>
                    <td className={table.td}>
                      <StatusPill status={p.status} />
                    </td>
                    <td className={cx(table.td, "hidden whitespace-nowrap text-[13px] text-ink-500 lg:table-cell")}>{relTime(p.created_at)}</td>
                    <td className={cx(table.td, "text-right")} onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        {p.status === "failed" && (
                          <Button size="sm" variant="secondary" icon={RotateCw} onClick={() => retry(p)}>
                            Retry
                          </Button>
                        )}
                        <Menu
                          trigger={() => <IconButton icon={MoreHorizontal} label="Actions" />}
                          items={[
                            { label: "Open", icon: FileText, onClick: () => router.push(`/app/papers/${p.id}`) },
                            {
                              label: "Re-run ingest",
                              icon: RotateCw,
                              onClick: () => retry(p),
                              disabled: p.status === "queued" || p.status === "processing",
                            },
                            "divider",
                            { label: "Delete", icon: Trash2, onClick: () => remove(p), danger: true },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <AddPapersModal
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={(n) => {
          setAdding(false);
          toast.ok(`${n} paper${n === 1 ? "" : "s"} queued`);
          setFilter("all");
          load();
        }}
      />
    </>
  );
}

function Coverage({ c, pid }: { c: NonNullable<PaperSummary["counts"]>; pid: string }) {
  const pct = c.claims ? Math.round((100 * c.verified_claims) / c.claims) : 0;
  const cls = "flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-white hover:text-brand-700 hover:shadow-xs";
  return (
    <div className="flex items-center gap-1 text-[13px] tabular-nums text-ink-600">
      <Tooltip content={`${c.verified_claims} of ${c.claims} claims quote-verified`}>
        <Link href={`/app/papers/${pid}?tab=claims`} className={cls}>
          <span className="relative h-1.5 w-10 overflow-hidden rounded-full bg-ink-100">
            <span className="absolute inset-y-0 left-0 rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
          </span>
          {c.verified_claims}/{c.claims}
        </Link>
      </Tooltip>
      <Tooltip content={`${c.equations} equations extracted`}>
        <Link href={`/app/papers/${pid}?tab=equations`} className={cls}>
          <Sigma className="h-3.5 w-3.5 text-ink-400" />
          {c.equations}
        </Link>
      </Tooltip>
      <Tooltip content={`${c.results} reported results`}>
        <Link href={`/app/papers/${pid}?tab=results`} className={cls}>
          <Table2 className="h-3.5 w-3.5 text-ink-400" />
          {c.results}
        </Link>
      </Tooltip>
    </div>
  );
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function authorLine(a: string[]) {
  if (!a?.length) return "";
  return a.length > 3 ? `${a.slice(0, 3).join(", ")} +${a.length - 3}` : a.join(", ");
}

function AddPapersModal({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (n: number) => void }) {
  const { wsId } = useWorkspace();
  const [mode, setMode] = useState<"id" | "upload">("id");
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setText("");
      setFiles([]);
      setErr(null);
    }
  }, [open]);

  const sources = text
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  async function submit() {
    setBusy(true);
    setErr(null);
    let ok = 0;
    const failures: string[] = [];
    try {
      if (mode === "id") {
        for (const s of sources) {
          try {
            await api.addPaper(wsId, s);
            ok++;
          } catch (e) {
            failures.push(`${s}: ${errMsg(e)}`);
          }
        }
      } else {
        for (const f of files) {
          try {
            await api.uploadPaper(wsId, f);
            ok++;
          } catch (e) {
            failures.push(`${f.name}: ${errMsg(e)}`);
          }
        }
      }
      if (failures.length) setErr(failures.join("\n"));
      else onAdded(ok);
    } finally {
      setBusy(false);
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDrag(false);
    const pdfs = Array.from(e.dataTransfer.files).filter((f) => f.type === "application/pdf" || f.name.endsWith(".pdf"));
    setFiles((x) => [...x, ...pdfs]);
  }

  const count = mode === "id" ? sources.length : files.length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add papers"
      width="max-w-xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={busy} disabled={count === 0}>
            {count > 1 ? `Add ${count} papers` : "Add paper"}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { key: "id", label: "Identifier or link" },
            { key: "upload", label: "Upload PDF" },
          ]}
        />
        {mode === "id" ? (
          <Field label="arXiv IDs, DOIs or URLs" hint={sources.length > 0 && <span className="text-xs text-ink-500">{sources.length} detected</span>}>
            <Textarea
              rows={5}
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={"1706.03762\n10.48550/arXiv.2010.11929\nhttps://openreview.net/forum?id=…"}
              className="font-mono text-[13px]"
            />
          </Field>
        ) : (
          <div>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={onDrop}
              onClick={() => inputRef.current?.click()}
              className={cx(
                "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors",
                drag ? "border-brand-400 bg-brand-50" : "border-ink-200 bg-ink-50 hover:border-ink-300",
              )}
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-brand-600 shadow-xs">
                <UploadCloud className="h-5 w-5" />
              </span>
              <div className="mt-3 text-sm font-medium text-ink-900">
                Drop PDFs or <span className="text-brand-600">browse</span>
              </div>
              <div className="mt-1 text-xs text-ink-500">Up to 25 MB each</div>
              <input
                ref={inputRef}
                type="file"
                accept="application/pdf"
                multiple
                className="hidden"
                onChange={(e) => setFiles((x) => [...x, ...Array.from(e.target.files ?? [])])}
              />
            </div>
            {files.length > 0 && (
              <ul className="mt-3 divide-y divide-ink-100 rounded-xl border border-ink-200">
                {files.map((f, i) => (
                  <li key={i} className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
                    <FileUp className="h-4 w-4 text-ink-400" />
                    <span className="min-w-0 flex-1 truncate text-ink-800">{f.name}</span>
                    <span className="text-xs text-ink-500">{(f.size / 1024 / 1024).toFixed(1)} MB</span>
                    <IconButton icon={Trash2} label="Remove" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {err && <Alert><pre className="whitespace-pre-wrap font-sans">{err}</pre></Alert>}
      </div>
    </Modal>
  );
}
