"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AnalysisKind, AnalysisOptions, api, errMsg, PaperDetail } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import { Tex } from "@/components/Markdown";
import { Badge, Button, Card, cx, Empty, ErrorBox, fmtDate, inputCls, Spinner, StatusBadge } from "@/components/ui";

const TABS = ["Overview", "Claims", "Equations", "Results", "Repositories", "Analyses"] as const;
type Tab = (typeof TABS)[number];

const VENUES = ["neurips", "iclr", "cvpr", "miccai", "isbi", "journal"];
const MODES = ["review", "self-review", "rebuttal"];

export default function PaperPage() {
  const { id } = useParams<{ id: string }>();
  const { wsId } = useWorkspace();
  const router = useRouter();
  const [paper, setPaper] = useState<PaperDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("Overview");
  const [venue, setVenue] = useState("neurips");
  const [mode, setMode] = useState("review");
  const [running, setRunning] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setPaper(await api.paper(wsId, id));
    } catch (e) {
      setError(errMsg(e));
    }
  }, [wsId, id]);

  useEffect(() => {
    load();
  }, [load]);

  const pending = paper && (paper.status === "queued" || paper.status === "processing");
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [pending, load]);

  async function run(kind: AnalysisKind, options: AnalysisOptions = {}) {
    setRunning(kind);
    setError(null);
    try {
      const r = await api.createAnalysis(wsId, { kind, paper_id: id, options });
      router.push(`/app/analyses/${r.analysis_id}`);
    } catch (e) {
      setError(errMsg(e));
      setRunning(null);
    }
  }

  if (!paper) {
    return (
      <div className="p-6">
        {error ? <ErrorBox message={error} /> : <Spinner className="h-6 w-6" />}
      </div>
    );
  }

  const counts: Partial<Record<Tab, number>> = {
    Claims: paper.claims?.length ?? 0,
    Equations: paper.equations?.length ?? 0,
    Results: paper.results?.length ?? 0,
    Repositories: paper.repositories?.length ?? 0,
    Analyses: paper.analyses?.length ?? 0,
  };

  return (
    <div className="mx-auto max-w-6xl p-6">
      <Link href="/app" className="text-xs text-zinc-500 hover:text-zinc-300">
        &larr; Library
      </Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight text-white">{paper.title || "Untitled paper"}</h1>
          <p className="mt-1 text-sm text-zinc-400">{paper.authors?.join(", ")}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <StatusBadge status={paper.status} />
            {paper.year && <Badge>{paper.year}</Badge>}
            {paper.venue && <Badge>{paper.venue}</Badge>}
            {paper.arxiv_id && (
              <a
                className="text-indigo-400 hover:text-indigo-300"
                href={`https://arxiv.org/abs/${paper.arxiv_id}`}
                target="_blank"
                rel="noreferrer"
              >
                arXiv:{paper.arxiv_id}
              </a>
            )}
            {paper.doi && (
              <a
                className="text-indigo-400 hover:text-indigo-300"
                href={`https://doi.org/${paper.doi}`}
                target="_blank"
                rel="noreferrer"
              >
                doi:{paper.doi}
              </a>
            )}
          </div>
        </div>
      </div>

      <Card className="mt-5 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-medium uppercase tracking-wider text-zinc-500">Run</span>
          <Button variant="secondary" disabled={!!running} onClick={() => run("math")}>
            Math audit
          </Button>
          <Button variant="secondary" disabled={!!running} onClick={() => run("novelty")}>
            Novelty
          </Button>
          <div className="flex items-center gap-1 rounded-md bg-zinc-950/60 p-1 ring-1 ring-zinc-800">
            <select className={cx(inputCls, "w-auto py-1")} value={venue} onChange={(e) => setVenue(e.target.value)}>
              {VENUES.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
            <select className={cx(inputCls, "w-auto py-1")} value={mode} onChange={(e) => setMode(e.target.value)}>
              {MODES.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
            <Button variant="secondary" disabled={!!running} onClick={() => run("review", { venue, mode })}>
              Peer review
            </Button>
          </div>
          <Button variant="secondary" disabled={!!running} onClick={() => run("repos")}>
            Find repos
          </Button>
          <Button variant="secondary" disabled={!!running} onClick={() => run("buildon")}>
            Build-on plan
          </Button>
          {running && <Spinner />}
        </div>
      </Card>

      <div className="mt-4">
        <ErrorBox message={error} />
      </div>

      <div className="mt-5 flex gap-1 overflow-x-auto border-b border-zinc-800">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cx(
              "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium",
              tab === t ? "border-indigo-500 text-white" : "border-transparent text-zinc-400 hover:text-zinc-200",
            )}
          >
            {t}
            {counts[t] ? <span className="ml-1.5 text-xs text-zinc-500">{counts[t]}</span> : null}
          </button>
        ))}
      </div>

      <div className="mt-5">
        {tab === "Overview" && <Overview paper={paper} />}
        {tab === "Claims" && <Claims paper={paper} />}
        {tab === "Equations" && <Equations paper={paper} />}
        {tab === "Results" && <Results paper={paper} />}
        {tab === "Repositories" && <Repos paper={paper} />}
        {tab === "Analyses" && <Analyses paper={paper} />}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">{title}</h3>
      {children}
    </section>
  );
}

function Overview({ paper }: { paper: PaperDetail }) {
  const groups = new Map<string, PaperDetail["concepts"]>();
  for (const c of paper.concepts ?? []) {
    const k = c.kind || "other";
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="space-y-6">
        {paper.tldr && (
          <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-4 text-sm text-indigo-100">
            <span className="mr-2 font-semibold">TL;DR</span>
            {paper.tldr}
          </div>
        )}
        <Section title="Abstract">
          <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-300">{paper.abstract || "No abstract."}</p>
        </Section>
        {paper.problem_statement && (
          <Section title="Problem">
            <p className="text-sm leading-relaxed text-zinc-300">{paper.problem_statement}</p>
          </Section>
        )}
      </div>
      <Section title="Concepts">
        {groups.size === 0 ? (
          <p className="text-sm text-zinc-500">No concepts extracted.</p>
        ) : (
          <div className="space-y-4">
            {[...groups.entries()].map(([kind, cs]) => (
              <div key={kind}>
                <div className="mb-1.5 text-xs capitalize text-zinc-400">{kind}</div>
                <div className="flex flex-wrap gap-1.5">
                  {cs.map((c) => (
                    <span
                      key={c.id}
                      title={c.role ?? undefined}
                      className="rounded-full bg-zinc-800 px-2.5 py-1 text-xs text-zinc-200 ring-1 ring-inset ring-zinc-700"
                    >
                      {c.name}
                      {c.role && <span className="ml-1 text-zinc-500">· {c.role}</span>}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

function Loc({ section, page }: { section?: string | null; page?: number | null }) {
  const s = [section, page != null ? `p. ${page}` : null].filter(Boolean).join(" · ");
  return s ? <span className="text-xs text-zinc-500">{s}</span> : null;
}

function Claims({ paper }: { paper: PaperDetail }) {
  if (!paper.claims?.length) return <Empty>No claims extracted.</Empty>;
  return (
    <div className="space-y-3">
      {paper.claims.map((c) => (
        <Card key={c.id} className="p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="capitalize">{c.kind}</Badge>
            {c.verified === true && (
              <Badge className="bg-emerald-500/15 text-emerald-300 ring-emerald-500/30">verified</Badge>
            )}
            {c.verified === false && (
              <Badge className="bg-amber-500/15 text-amber-300 ring-amber-500/30">unverified</Badge>
            )}
            {c.confidence != null && (
              <span className="text-xs text-zinc-500">conf {Number(c.confidence).toFixed(2)}</span>
            )}
            <span className="ml-auto">
              <Loc section={c.section} page={c.page} />
            </span>
          </div>
          <p className="mt-2 text-sm text-zinc-100">{c.text}</p>
          {c.quote && (
            <blockquote className="mt-2 border-l-2 border-indigo-500/60 pl-3 text-xs italic text-zinc-400">
              &ldquo;{c.quote}&rdquo;
            </blockquote>
          )}
        </Card>
      ))}
    </div>
  );
}

function Equations({ paper }: { paper: PaperDetail }) {
  if (!paper.equations?.length) return <Empty>No equations extracted.</Empty>;
  const labelOf = new Map(paper.equations.map((e) => [e.id, e.label || e.id]));
  return (
    <div className="space-y-3">
      {paper.equations.map((e) => (
        <Card key={e.id} id={`eq-${e.id}`} className="p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold text-indigo-300">{e.label || "Eq."}</span>
            {e.role && <Badge className="capitalize">{e.role}</Badge>}
            <span className="ml-auto">
              <Loc section={e.section} page={e.page} />
            </span>
          </div>
          <div className="my-3 overflow-x-auto rounded-md bg-zinc-950/60 px-3 text-zinc-100">
            <Tex latex={e.latex} display />
          </div>
          {e.symbols?.length > 0 && (
            <table className="w-full text-left text-xs">
              <thead className="text-zinc-500">
                <tr>
                  <th className="w-40 py-1 font-medium">Symbol</th>
                  <th className="py-1 font-medium">Meaning</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {e.symbols.map((s, i) => (
                  <tr key={i}>
                    <td className="py-1.5 text-zinc-100">
                      <Tex latex={s.symbol} />
                    </td>
                    <td className="py-1.5 text-zinc-300">{s.meaning}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {e.depends_on?.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
              Depends on:
              {e.depends_on.map((d) => (
                <a key={d} href={`#eq-${d}`} className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-indigo-300">
                  {labelOf.get(d) ?? d}
                </a>
              ))}
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}

function Results({ paper }: { paper: PaperDetail }) {
  if (!paper.results?.length) return <Empty>No results extracted.</Empty>;
  return (
    <div className="overflow-x-auto rounded-lg border border-zinc-800">
      <table className="w-full text-left text-sm">
        <thead className="bg-zinc-900/80 text-xs uppercase tracking-wider text-zinc-500">
          <tr>
            {["Method", "Dataset", "Metric", "Value", "Setting"].map((h) => (
              <th key={h} className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-800">
          {paper.results.map((r) => (
            <tr key={r.id} className={r.is_proposed ? "bg-indigo-500/5" : ""} title={r.quote ?? undefined}>
              <td className="px-3 py-2 text-zinc-100">
                {r.method}
                {r.is_proposed && <Badge className="ml-2 bg-indigo-500/15 text-indigo-300 ring-indigo-500/30">proposed</Badge>}
              </td>
              <td className="px-3 py-2 text-zinc-300">{r.dataset}</td>
              <td className="px-3 py-2 text-zinc-300">{r.metric}</td>
              <td className="px-3 py-2 font-mono text-zinc-100">{String(r.value)}</td>
              <td className="px-3 py-2 text-xs text-zinc-400">{r.setting}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Repos({ paper }: { paper: PaperDetail }) {
  if (!paper.repositories?.length) return <Empty>No repositories yet. Run &ldquo;Find repos&rdquo;.</Empty>;
  const sorted = [...paper.repositories].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return (
    <div className="space-y-2">
      {sorted.map((r) => (
        <Card key={r.id} className="flex flex-wrap items-center gap-3 p-4">
          <a href={r.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate font-mono text-sm text-indigo-300 hover:text-indigo-200">
            {r.url.replace(/^https?:\/\/(www\.)?/, "")}
          </a>
          {r.official && <Badge className="bg-emerald-500/15 text-emerald-300 ring-emerald-500/30">official</Badge>}
          {r.license && <Badge>{r.license}</Badge>}
          {r.source && <span className="text-xs text-zinc-500">{r.source}</span>}
          {r.stars != null && <span className="text-xs text-zinc-400">&#9733; {r.stars.toLocaleString()}</span>}
          {r.score != null && (
            <span className="w-24">
              <span className="block text-right text-xs text-zinc-400">score {Number(r.score).toFixed(2)}</span>
              <span className="mt-1 block h-1 overflow-hidden rounded bg-zinc-800">
                <span
                  className="block h-full bg-indigo-500"
                  style={{ width: `${Math.min(100, (r.score > 1 ? r.score / 100 : r.score) * 100)}%` }}
                />
              </span>
            </span>
          )}
        </Card>
      ))}
    </div>
  );
}

function Analyses({ paper }: { paper: PaperDetail }) {
  if (!paper.analyses?.length) return <Empty>No analyses yet. Use the Run buttons above.</Empty>;
  return (
    <div className="divide-y divide-zinc-800 rounded-lg border border-zinc-800">
      {paper.analyses.map((a) => (
        <Link
          key={a.id}
          href={`/app/analyses/${a.id}`}
          className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-zinc-900"
        >
          <span className="font-medium capitalize text-zinc-100">{a.kind}</span>
          <span className="flex items-center gap-3">
            <span className="text-xs text-zinc-500">{fmtDate(a.created_at)}</span>
            <StatusBadge status={a.status} />
          </span>
        </Link>
      ))}
    </div>
  );
}
