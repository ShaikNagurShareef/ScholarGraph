"use client";

import { useRouter } from "next/navigation";
import { DragEvent, FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { api, errMsg, Job, PaperSummary } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import { Button, cx, Empty, ErrorBox, fmtDate, inputCls, PageHeader, Spinner, StatusBadge } from "@/components/ui";

export default function LibraryPage() {
  const { wsId } = useWorkspace();
  const router = useRouter();
  const [papers, setPapers] = useState<PaperSummary[] | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const [p, j] = await Promise.all([api.papers(wsId), api.jobs(wsId).catch(() => [] as Job[])]);
      setPapers(p);
      setJobs(j);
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
  const failedJobs = jobs.filter((j) => j.status === "failed").slice(0, 3);

  return (
    <div className="mx-auto max-w-6xl p-6">
      <PageHeader
        title="Library"
        subtitle={papers ? `${papers.length} paper${papers.length === 1 ? "" : "s"}` : "Loading..."}
        actions={active ? <span className="flex items-center gap-2 text-xs text-zinc-400"><Spinner /> Processing</span> : null}
      />

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <form onSubmit={add} className="flex gap-2">
          <input
            className={inputCls}
            placeholder="arXiv ID / URL / DOI  (e.g. 1706.03762)"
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
          {busy ? <Spinner /> : "Drop PDF here or click to upload"}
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
          <Empty>No papers yet. Add an arXiv ID, DOI or URL above, or drop a PDF.</Empty>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-zinc-800">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-900/80 text-xs uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Title</th>
                  <th className="px-4 py-3 font-medium">Year</th>
                  <th className="px-4 py-3 font-medium">Venue</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Added</th>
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
                      className="cursor-pointer bg-zinc-950 hover:bg-zinc-900"
                    >
                      <td className="max-w-xl px-4 py-3">
                        <div className="font-medium text-zinc-100">{p.title || p.arxiv_id || p.doi || "Untitled"}</div>
                        <div className="truncate text-xs text-zinc-500">
                          {p.authors?.slice(0, 4).join(", ")}
                          {p.authors && p.authors.length > 4 ? " et al." : ""}
                        </div>
                        {p.tldr && <div className="mt-1 line-clamp-2 text-xs text-zinc-400">{p.tldr}</div>}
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
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-zinc-500">{fmtDate(p.created_at)}</td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="ghost"
                          className="text-xs text-zinc-500 hover:text-rose-300"
                          onClick={(e) => {
                            e.stopPropagation();
                            remove(p);
                          }}
                        >
                          Delete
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
