"use client";

import { useRouter } from "next/navigation";
import { DragEvent, FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { api, drainJobs, errMsg, Job, PaperSummary } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import { Button, cx, Empty, ErrorBox, fmtDate, inputCls, PageHeader, Spinner, StatTile, StatusBadge } from "@/components/ui";
import { FileText, Lightbulb, Quote, Sigma, Trash2, Upload } from "lucide-react";

export default function LibraryPage() {
  const { wsId } = useWorkspace();
  const router = useRouter();
  const [papers, setPapers] = useState<PaperSummary[] | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const [p, j] = await Promise.all([api.papers(wsId), api.jobs(wsId).catch(() => [] as Job[])]);
      setPapers(p);
      setJobs(j);
      if (p.some((x) => x.status === "queued") || j.some((x) => x.status === "queued")) drainJobs(wsId);
    } catch (e) {
      setError(errMsg(e));
    }
  }, [wsId]);

  useEffect(() => {
    setPapers(null);
    load();
  }, [load]);

  const active =
    (papers ?? []).some((p) => p.status === "queued" || p.status === "processing") ||
    jobs.some((j) => j.status === "queued" || j.status === "running");

  useEffect(() => {
    if (!active) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [active, load]);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!source.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.addPaper(wsId, source.trim());
      setSource("");
      await load();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  async function upload(files: FileList | File[]) {
    const pdfs = Array.from(files).filter((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    if (!pdfs.length) {
      setError("Please drop PDF files.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      for (const f of pdfs) await api.uploadPaper(wsId, f);
      await load();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: PaperSummary) {
    if (!confirm(`Delete "${p.title || p.arxiv_id || p.id}"?`)) return;
    try {
      await api.deletePaper(wsId, p.id);
      await load();
    } catch (err) {
      setError(errMsg(err));
    }
  }

  const jobFor = (pid: string) =>
    jobs.find((j) => j.paper_id === pid && (j.status === "queued" || j.status === "running"));
  const readyCount = (papers ?? []).filter((p) => p.status === "ready").length;
  useEffect(() => {
    api
      .graph(wsId, ["paper", "concept", "claim", "equation"])
      .then((g) => {
        const c: Record<string, number> = {};
        for (const n of g.elements.nodes) c[n.data.type] = (c[n.data.type] ?? 0) + 1;
        setCounts(c);
      })
      .catch(() => setCounts(null));
  }, [wsId, readyCount]);

  const failedJobs = jobs.filter((j) => j.status === "failed").slice(0, 3);

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PageHeader
        title="Library"
        actions={active ? <span className="flex items-center gap-2 text-sm text-zinc-400"><Spinner /> Processing</span> : null}
      />

      <div className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Papers" value={papers?.length ?? "–"} icon={<FileText className="h-4 w-4" />} />
        <StatTile label="Concepts" value={counts?.concept ?? "–"} icon={<Lightbulb className="h-4 w-4" />} />
        <StatTile label="Claims" value={counts?.claim ?? "–"} icon={<Quote className="h-4 w-4" />} />
        <StatTile label="Equations" value={counts?.equation ?? "–"} icon={<Sigma className="h-4 w-4" />} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <form onSubmit={add} className="flex gap-2">
          <input
            className={inputCls}
            placeholder="arXiv ID / URL / DOI"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
          <Button type="submit" disabled={busy || !source.trim()}>
            Add
          </Button>
        </form>
        <div
          onDragOver={(e: DragEvent) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e: DragEvent) => {
            e.preventDefault();
            setDrag(false);
            upload(e.dataTransfer.files);
          }}
          onClick={() => fileRef.current?.click()}
          className={cx(
            "flex cursor-pointer items-center justify-center rounded-md border border-dashed px-3 py-2 text-sm transition-colors",
            drag ? "border-indigo-400 bg-indigo-500/10 text-indigo-200" : "border-zinc-700 text-zinc-400 hover:border-zinc-500",
          )}
        >
          {busy ? (
            <Spinner />
          ) : (
            <>
              <Upload className="h-4 w-4" /> Upload PDF
            </>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) upload(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      <div className="mt-4 space-y-2">
        <ErrorBox message={error} />
        {failedJobs.map((j) => (
          <ErrorBox key={j.id} message={`Job ${j.kind} failed: ${j.error ?? "unknown error"}`} />
        ))}
      </div>

      <div className="mt-6">
        {papers === null ? (
          <div className="flex justify-center p-10">
            <Spinner className="h-6 w-6" />
          </div>
        ) : papers.length === 0 ? (
          <Empty>No papers yet</Empty>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-zinc-800">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-800 text-sm text-zinc-500">
                <tr>
                  <th className="px-4 py-3 font-normal">Title</th>
                  <th className="px-4 py-3 font-normal">Year</th>
                  <th className="px-4 py-3 font-normal">Venue</th>
                  <th className="px-4 py-3 font-normal">Status</th>
                  <th className="px-4 py-3 font-normal">Added</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {papers.map((p) => {
                  const j = jobFor(p.id);
                  return (
                    <tr
                      key={p.id}
                      onClick={() => router.push(`/app/papers/${p.id}`)}
                      className="cursor-pointer hover:bg-zinc-900/60"
                    >
                      <td className="max-w-xl px-4 py-3">
                        <div className="font-medium text-zinc-100">{p.title || p.arxiv_id || p.doi || "Untitled"}</div>
                        <div className="truncate text-sm text-zinc-500">
                          {p.authors?.slice(0, 4).join(", ")}
                          {p.authors && p.authors.length > 4 ? " et al." : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-zinc-300">{p.year ?? ""}</td>
                      <td className="px-4 py-3 text-zinc-300">{p.venue ?? ""}</td>
                      <td className="px-4 py-3">
                        <StatusBadge status={p.status} />
                        {j?.progress != null && (
                          <div className="mt-1 h-1 w-20 overflow-hidden rounded bg-zinc-800">
                            <div
                              className="h-full bg-indigo-500"
                              style={{ width: `${Math.round((j.progress > 1 ? j.progress / 100 : j.progress) * 100)}%` }}
                            />
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-sm text-zinc-500">{fmtDate(p.created_at)}</td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="ghost"
                          title="Delete"
                          className="px-2 text-zinc-500 hover:text-rose-300"
                          onClick={(e) => {
                            e.stopPropagation();
                            remove(p);
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
