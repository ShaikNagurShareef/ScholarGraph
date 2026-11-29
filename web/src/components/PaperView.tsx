"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  BadgeCheck,
  Boxes,
  ChevronDown,
  CircleAlert,
  Code2,
  Download,
  ExternalLink,
  FileSearch,
  FlaskConical,
  GitFork,
  Lightbulb,
  MapPin,
  MessageSquareText,
  MoreHorizontal,
  Play,
  Quote,
  RotateCw,
  Scale,
  Sigma,
  Sparkles,
  Star,
  Table2,
  Trash2,
} from "lucide-react";
import { AnalysisKind, AnalysisRef, api, drainJobs, errMsg, PaperDetail } from "@/lib/api";
import { Tex } from "@/components/Markdown";
import PdfReader from "@/components/PdfReader";
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  CardHeader,
  cx,
  EmptyState,
  Field,
  IconButton,
  Menu,
  Modal,
  PageHeader,
  relTime,
  Segmented,
  Select,
  Skeleton,
  Spinner,
  StatusPill,
  table,
  Tabs,
  toast,
  Tone,
  Tooltip,
} from "@/components/ui";

type Tab = "reader" | "overview" | "claims" | "equations" | "results" | "concepts" | "code";

const ANALYZERS: { kind: AnalysisKind; title: string; icon: typeof Sigma; tone: Tone; hint: string }[] = [
  { kind: "math", title: "Math audit", icon: Sigma, tone: "amber", hint: "Checks symbols, assumptions and every derivation step" },
  { kind: "novelty", title: "Novelty assessment", icon: Sparkles, tone: "violet", hint: "Judges each contribution against retrieved prior art" },
  { kind: "review", title: "Peer review", icon: Scale, tone: "blue", hint: "Venue-form review from four expert personas plus a meta-review" },
  { kind: "repos", title: "Code & repositories", icon: Code2, tone: "teal", hint: "Finds the official code and maps equations to files" },
  { kind: "buildon", title: "Build-on plan", icon: FlaskConical, tone: "pink", hint: "Concrete follow-up experiments: hypothesis, files, baselines, risk" },
];

const TONE_ICON: Record<string, string> = {
  amber: "bg-amber-50 text-amber-700",
  violet: "bg-violet-50 text-violet-700",
  blue: "bg-brand-50 text-brand-700",
  teal: "bg-teal-50 text-teal-700",
  pink: "bg-pink-50 text-pink-700",
};

const KIND_TONE: Record<string, Tone> = {
  task: "blue",
  method: "violet",
  model: "pink",
  dataset: "teal",
  metric: "amber",
  theory: "gray",
  tool: "green",
};

const CLAIM_TONE: Record<string, Tone> = {
  contribution: "blue",
  empirical: "teal",
  theoretical: "violet",
  methodological: "gray",
  limitation: "amber",
};

export default function PaperView({
  wsId,
  paperId,
  crumbs,
  admin = false,
}: {
  wsId: string;
  paperId: string;
  crumbs: { label: string; href?: string }[];
  admin?: boolean;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [paper, setPaper] = useState<PaperDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>((params.get("tab") as Tab) || "reader");
  const [focus, setFocus] = useState<{ ref?: string; page?: number; n: number } | null>(() => {
    const ref = params.get("ref") ?? undefined;
    const page = params.get("page") ? Number(params.get("page")) : undefined;
    return ref || page ? { ref, page, n: 1 } : null;
  });
  const locate = useCallback((ref?: string, page?: number) => {
    setFocus((f) => ({ ref, page, n: (f?.n ?? 0) + 1 }));
    setTab("reader");
  }, []);
  useEffect(() => {
    const t = params.get("tab") as Tab | null;
    if (t) setTab(t);
  }, [params]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [running, setRunning] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const p = await api.paper(wsId, paperId);
      setPaper(p);
      setError(null);
      if (p.status === "queued" || p.analyses.some((a) => a.status === "queued")) drainJobs(wsId);
    } catch (e) {
      setError(errMsg(e));
    }
  }, [wsId, paperId]);

  useEffect(() => {
    load();
  }, [load]);

  const busy =
    paper && (paper.status === "queued" || paper.status === "processing" || paper.analyses.some((a) => a.status === "queued" || a.status === "running"));
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [busy, load]);

  const latest = useMemo(() => {
    const m: Record<string, AnalysisRef> = {};
    for (const a of paper?.analyses ?? []) if (!m[a.kind]) m[a.kind] = a;
    return m;
  }, [paper]);

  async function run(kind: AnalysisKind, options: Record<string, string> = {}) {
    setRunning(kind);
    try {
      await api.createAnalysis(wsId, { kind, paper_id: paperId, options });
      toast.ok("Analysis started");
      await load();
    } catch (e) {
      toast.err(errMsg(e));
    } finally {
      setRunning(null);
    }
  }

  async function retryIngest() {
    try {
      await api.retryPaper(wsId, paperId);
      toast.ok("Ingest restarted");
      load();
    } catch (e) {
      toast.err(errMsg(e));
    }
  }

  async function remove() {
    if (!paper || !confirm(`Delete “${paper.title}”?`)) return;
    try {
      await api.deletePaper(wsId, paperId);
      toast.ok("Paper deleted");
      router.push(admin ? "/app/admin/papers" : "/app");
    } catch (e) {
      toast.err(errMsg(e));
    }
  }

  if (error && !paper) return <Alert>{error}</Alert>;
  if (!paper)
    return (
      <div className="space-y-4">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
        <div className="grid grid-cols-4 gap-4 pt-6">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      </div>
    );

  const verified = paper.claims.filter((c) => c.verified).length;
  const ready = paper.status === "ready";
  const link = paper.arxiv_id ? `https://arxiv.org/abs/${paper.arxiv_id}` : paper.doi ? `https://doi.org/${paper.doi}` : paper.url;

  return (
    <>
      <PageHeader
        crumbs={[...crumbs, { label: truncate(paper.title || "Paper", 48) }]}
        title={<span className="block max-w-4xl">{paper.title || "Untitled paper"}</span>}
        meta={
          <>
            <span className="max-w-3xl truncate">{authorLine(paper.authors)}</span>
            {(paper.year || paper.venue) && <span className="text-ink-300">•</span>}
            {paper.year && <span>{paper.year}</span>}
            {paper.venue && <span className="max-w-[260px] truncate">{paper.venue}</span>}
            {link && (
              <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-600 hover:text-brand-700">
                {paper.arxiv_id ? `arXiv:${paper.arxiv_id}` : "Source"} <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            )}
          </>
        }
        actions={
          <>
            {ready && (
              <Button
                variant="secondary"
                icon={Download}
                onClick={() => api.downloadPdf(wsId, paperId, true).catch((e) => toast.err(errMsg(e)))}
              >
                Annotated PDF
              </Button>
            )}
            {ready && !admin && (
              <ButtonLink href={`/app/ask?paper=${paper.id}`} variant="secondary" icon={MessageSquareText}>
                Query paper
              </ButtonLink>
            )}
            {ready && (
              <Menu
                trigger={() => (
                  <Button icon={Play}>
                    Run analysis <ChevronDown className="-mr-1 h-4 w-4 opacity-70" />
                  </Button>
                )}
                items={ANALYZERS.map((a) => ({
                  label: a.title,
                  icon: a.icon,
                  onClick: () => (a.kind === "review" ? setReviewOpen(true) : run(a.kind)),
                }))}
              />
            )}
            <Menu
              trigger={() => <IconButton icon={MoreHorizontal} label="More" className="h-9 w-9 border border-ink-200 bg-white shadow-xs" />}
              items={[
                {
                  label: "Re-run ingest",
                  icon: RotateCw,
                  onClick: retryIngest,
                  disabled: paper.status === "queued" || paper.status === "processing",
                },
                "divider",
                { label: "Delete paper", icon: Trash2, onClick: remove, danger: true },
              ]}
            />
          </>
        }
      />

      {paper.status === "failed" && (
        <div className="mb-6">
          <Alert action={<Button size="sm" variant="secondary" icon={RotateCw} onClick={retryIngest}>Retry ingest</Button>}>
            <span className="font-medium">Ingest failed.</span> {(paper as { error?: string }).error}
          </Alert>
        </div>
      )}
      {(paper.status === "queued" || paper.status === "processing") && (
        <div className="mb-6">
          <Alert tone="blue">
            <span className="flex items-center gap-2.5">
              <Spinner /> <span className="font-medium">{paper.status === "queued" ? "Queued for processing" : "Extracting knowledge"}</span>
            </span>
          </Alert>
        </div>
      )}

      {ready && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Metric icon={BadgeCheck} tone="green" label="Verified claims" value={`${verified}/${paper.claims.length}`} pct={paper.claims.length ? verified / paper.claims.length : 0} onClick={() => setTab("claims")} hint="Claims whose supporting quote was found verbatim in this paper" />
            <Metric icon={Sigma} tone="amber" label="Equations" value={paper.equations.length} onClick={() => setTab("equations")} hint="Display equations with role, symbols and dependency graph" />
            <Metric icon={Table2} tone="teal" label="Reported results" value={paper.results.length} onClick={() => setTab("results")} hint="Method × dataset × metric numbers reported in the paper" />
            <Metric icon={Lightbulb} tone="violet" label="Concepts" value={paper.concepts.length} onClick={() => setTab("concepts")} hint="Tasks, methods, datasets and metrics this paper introduces or uses" />
          </div>

          <section className="mt-8">
            <h2 className="mb-3 text-[13px] font-semibold uppercase tracking-wider text-ink-500">Analysis suite</h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {ANALYZERS.map((a) => {
                const an = latest[a.kind];
                const active = an && (an.status === "queued" || an.status === "running");
                return (
                  <Card key={a.kind} className="flex flex-col justify-between gap-4 !p-4">
                    <div className="flex items-start justify-between gap-2">
                      <span className={cx("flex h-9 w-9 items-center justify-center rounded-lg", TONE_ICON[a.tone])}>
                        <a.icon className="h-[18px] w-[18px]" />
                      </span>
                      {an && <StatusPill status={an.status} />}
                    </div>
                    <div>
                      <Tooltip content={a.hint}>
                        <div className="cursor-help text-sm font-semibold text-ink-900">{a.title}</div>
                      </Tooltip>
                      <div className="mt-0.5 text-xs text-ink-500">{an ? relTime(an.created_at) : "Not run"}</div>
                    </div>
                    <div className="flex gap-2">
                      {an?.status === "done" && (
                        <ButtonLink href={`/app/analyses/${an.id}${admin ? `?ws=${wsId}` : ""}`} size="sm" variant="secondary" className="flex-1">
                          Open
                        </ButtonLink>
                      )}
                      <Button
                        size="sm"
                        variant={an?.status === "done" ? "ghost" : "subtle"}
                        className={an?.status === "done" ? "" : "flex-1"}
                        loading={running === a.kind}
                        disabled={!!active}
                        icon={an?.status === "failed" ? RotateCw : an ? RotateCw : Play}
                        onClick={() => (a.kind === "review" ? setReviewOpen(true) : run(a.kind))}
                      >
                        {an?.status === "done" ? "" : an?.status === "failed" ? "Retry" : active ? "Running" : "Run"}
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          </section>

          <Tabs<Tab>
            className="mt-10"
            value={tab}
            onChange={setTab}
            tabs={[
              { key: "reader", label: "Annotated PDF" },
              { key: "overview", label: "Overview" },
              { key: "claims", label: "Claims", count: paper.claims.length },
              { key: "equations", label: "Equations", count: paper.equations.length },
              { key: "results", label: "Results", count: paper.results.length },
              { key: "concepts", label: "Concepts", count: paper.concepts.length },
              { key: "code", label: "Code", count: paper.repositories.length },
            ]}
          />
          <div className="animate-in pt-6" key={tab}>
            {tab === "reader" && <PdfReader wsId={wsId} paperId={paperId} focus={focus} />}
            {tab === "overview" && <Overview paper={paper} locate={locate} />}
            {tab === "claims" && <Claims paper={paper} locate={locate} />}
            {tab === "equations" && <Equations paper={paper} locate={locate} />}
            {tab === "results" && <Results paper={paper} locate={locate} />}
            {tab === "concepts" && <Concepts paper={paper} />}
            {tab === "code" && <CodeTab paper={paper} onFind={() => run("repos")} finding={running === "repos" || latest.repos?.status === "running" || latest.repos?.status === "queued"} />}
          </div>
        </>
      )}

      <ReviewModal
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        onRun={(venue, mode) => {
          setReviewOpen(false);
          run("review", { venue, mode });
        }}
      />
    </>
  );
}

type Locate = (ref?: string, page?: number) => void;

function Metric({ icon: I, tone, label, value, pct, onClick, hint }: { icon: typeof Sigma; tone: string; label: string; value: React.ReactNode; pct?: number; onClick?: () => void; hint?: string }) {
  const toneCls: Record<string, string> = {
    green: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    teal: "bg-teal-50 text-teal-700",
    violet: "bg-violet-50 text-violet-700",
  };
  return (
    <Tooltip content={hint} className="block w-full">
    <button type="button" onClick={onClick} className="block w-full rounded-xl border border-ink-200 bg-white p-4 text-left shadow-card transition-all hover:-translate-y-px hover:border-brand-200 hover:shadow-pop">
      <div className="flex items-center gap-3">
        <span className={cx("flex h-9 w-9 items-center justify-center rounded-lg", toneCls[tone])}>
          <I className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-ink-500">{label}</div>
          <div className="text-xl font-semibold tabular-nums text-ink-900">{value}</div>
        </div>
      </div>
      {pct !== undefined && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink-100">
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.round(pct * 100)}%` }} />
        </div>
      )}
    </button>
    </Tooltip>
  );
}

/* ------------------------------------------------------------------ tabs */
function Overview({ paper, locate }: { paper: PaperDetail; locate: Locate }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="space-y-6">
        {paper.tldr && (
          <div className="rounded-xl border border-brand-100 bg-brand-50/60 p-5">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-brand-700">
              <Sparkles className="h-3.5 w-3.5" /> Summary
            </div>
            <p className="text-[15px] leading-7 text-ink-800">{paper.tldr}</p>
          </div>
        )}
        {paper.problem_statement && (
          <section>
            <h3 className="mb-2 text-sm font-semibold text-ink-900">Problem</h3>
            <p className="text-[15px] leading-7 text-ink-700">{paper.problem_statement}</p>
          </section>
        )}
        {paper.abstract && (
          <section>
            <h3 className="mb-2 text-sm font-semibold text-ink-900">Abstract</h3>
            <p className="text-[15px] leading-7 text-ink-600">{paper.abstract}</p>
          </section>
        )}
      </div>
      <Card pad={false}>
        <CardHeader title="Contributions" icon={Quote} />
        <ul className="divide-y divide-ink-100">
          {paper.claims
            .filter((c) => c.kind === "contribution")
            .slice(0, 6)
            .map((c) => (
              <li key={c.id}>
                <button onClick={() => locate(c.id, c.page ?? undefined)} className="flex w-full gap-3 px-5 py-3.5 text-left text-sm leading-6 text-ink-700 transition-colors hover:bg-ink-50">
                  {c.verified ? <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />}
                  <span className="flex-1">{c.text}</span>
                  {c.page != null && <span className="shrink-0 text-xs text-ink-400">p. {c.page}</span>}
                </button>
              </li>
            ))}
          {!paper.claims.some((c) => c.kind === "contribution") && <li className="px-5 py-6 text-sm text-ink-500">None extracted</li>}
        </ul>
      </Card>
    </div>
  );
}

function Claims({ paper, locate }: { paper: PaperDetail; locate: Locate }) {
  const kinds = Array.from(new Set(paper.claims.map((c) => c.kind)));
  const [k, setK] = useState<string>("all");
  const list = paper.claims.filter((c) => k === "all" || c.kind === k);
  if (!paper.claims.length) return <EmptyState icon={Quote} title="No claims extracted" compact />;
  return (
    <>
      <Segmented value={k} onChange={setK} options={[{ key: "all", label: "All" }, ...kinds.map((x) => ({ key: x, label: cap(x) }))]} />
      <div className="mt-5 grid gap-3">
        {list.map((c) => (
          <Card key={c.id} className="!p-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={CLAIM_TONE[c.kind] ?? "gray"}>{cap(c.kind)}</Badge>
              {c.verified ? (
                <Badge tone="green">
                  <BadgeCheck className="h-3.5 w-3.5" /> Quote verified
                </Badge>
              ) : (
                <Badge tone="amber">
                  <CircleAlert className="h-3.5 w-3.5" /> Unverified
                </Badge>
              )}
              <Tooltip content="Show this passage highlighted in the PDF" className="ml-auto">
                <button onClick={() => locate(c.id, c.page ?? undefined)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-brand-700 hover:bg-brand-50">
                  <MapPin className="h-3.5 w-3.5" />
                  {[c.section && `§ ${c.section.slice(0, 40)}`, c.page != null && `p. ${c.page}`].filter(Boolean).join("  ·  ") || "Locate"}
                </button>
              </Tooltip>
            </div>
            <p className="mt-3 text-[15px] font-medium leading-7 text-ink-900">{c.text}</p>
            {c.quote && (
              <blockquote className="mt-3 border-l-2 border-ink-200 pl-4 text-sm leading-6 text-ink-600">“{c.quote}”</blockquote>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}

function EquationDag({ paper }: { paper: PaperDetail }) {
  const eqs = paper.equations.filter((e) => e.label);
  const byLabel = new Map(eqs.map((e) => [e.label as string, e]));
  const level = new Map<string, number>();
  const lv = (l: string, seen = new Set<string>()): number => {
    if (level.has(l)) return level.get(l)!;
    if (seen.has(l)) return 0;
    seen.add(l);
    const deps = (byLabel.get(l)?.depends_on ?? []).filter((d) => byLabel.has(d));
    const v = deps.length ? 1 + Math.max(...deps.map((d) => lv(d, seen))) : 0;
    level.set(l, v);
    return v;
  };
  eqs.forEach((e) => lv(e.label as string));
  const cols: string[][] = [];
  eqs.forEach((e) => {
    const L = level.get(e.label as string) ?? 0;
    (cols[L] ||= []).push(e.label as string);
  });
  const edges = eqs.flatMap((e) => (e.depends_on ?? []).filter((d) => byLabel.has(d)).map((d) => [d, e.label as string]));
  if (eqs.length < 2) return null;
  const W = 148, H = 58, NW = 96, NH = 34;
  const pos = new Map<string, { x: number; y: number }>();
  const maxRows = Math.max(...cols.map((c) => c?.length ?? 0));
  cols.forEach((col, i) => col?.forEach((l, j) => pos.set(l, { x: 20 + i * W, y: 16 + (j + (maxRows - col.length) / 2) * H })));
  const width = 40 + (cols.length - 1) * W + NW;
  const height = 32 + (maxRows - 1) * H + NH;
  return (
    <Card pad={false} className="mb-6">
      <CardHeader title="Dependency graph" icon={GitFork} />
      <div className="dot-grid overflow-x-auto rounded-b-xl p-4">
        <svg width={width} height={height} className="mx-auto block">
          <defs>
            <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0L10 5L0 10z" fill="#98A2B3" />
            </marker>
          </defs>
          {edges.map(([a, b], i) => {
            const p = pos.get(a)!, q = pos.get(b)!;
            const x1 = p.x + NW, y1 = p.y + NH / 2, x2 = q.x, y2 = q.y + NH / 2;
            const mx = (x1 + x2) / 2;
            return <path key={i} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 2},${y2}`} fill="none" stroke="#98A2B3" strokeWidth={1.4} markerEnd="url(#arr)" />;
          })}
          {Array.from(pos.entries()).map(([l, p]) => {
            const e = byLabel.get(l)!;
            return (
              <a key={l} href={`#eq-${l}`}>
                <rect x={p.x} y={p.y} width={NW} height={NH} rx={8} fill="#fff" stroke={e.role === "derived" ? "#8EABFF" : "#D0D5DD"} strokeWidth={1.2} />
                <text x={p.x + 12} y={p.y + 21.5} fontSize="12.5" fontWeight={600} fill="#101828">
                  Eq. {l}
                </text>
                <circle cx={p.x + NW - 13} cy={p.y + NH / 2} r={4} fill={roleColor(e.role)} />
              </a>
            );
          })}
        </svg>
      </div>
    </Card>
  );
}

function roleColor(r: string | null) {
  return { definition: "#3A5EF0", objective: "#DD2590", update_rule: "#0E9384", bound: "#7A5AF8", assumption: "#F79009", derived: "#667085" }[r ?? ""] ?? "#98A2B3";
}

function Equations({ paper, locate }: { paper: PaperDetail; locate: Locate }) {
  if (!paper.equations.length) return <EmptyState icon={Sigma} title="No equations extracted" compact />;
  return (
    <>
      <EquationDag paper={paper} />
      <div className="grid gap-4">
        {paper.equations.map((e) => (
          <Card key={e.id} pad={false} className="scroll-mt-24 overflow-hidden" >
            <div id={`eq-${e.label}`} className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-5 py-3">
              <span className="rounded-md bg-ink-900 px-2 py-0.5 text-xs font-semibold text-white">{e.label ? `Eq. ${e.label}` : "Unnumbered"}</span>
              <Badge tone="gray">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: roleColor(e.role) }} />
                {cap((e.role ?? "").replace("_", " "))}
              </Badge>
              {e.depends_on?.length > 0 && <span className="text-xs text-ink-500">uses {e.depends_on.map((d) => `Eq. ${d}`).join(", ")}</span>}
              <Tooltip content="Show this equation highlighted in the PDF" className="ml-auto">
                <button onClick={() => locate(e.id, e.page ?? undefined)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-brand-700 hover:bg-brand-50">
                  <MapPin className="h-3.5 w-3.5" /> {e.page != null ? `p. ${e.page}` : "Locate"}
                </button>
              </Tooltip>
            </div>
            <div className="overflow-x-auto px-5 py-5 text-[17px]">
              <Tex latex={e.latex} display />
            </div>
            {(e as { description?: string }).description && (
              <p className="px-5 pb-4 text-sm leading-6 text-ink-600">{(e as { description?: string }).description}</p>
            )}
            {e.symbols?.length > 0 && (
              <div className="grid gap-x-8 gap-y-1.5 border-t border-ink-100 bg-ink-50/60 px-5 py-3.5 sm:grid-cols-2">
                {e.symbols.map((s, i) => (
                  <div key={i} className="flex items-baseline gap-3 text-[13px]">
                    <span className="min-w-[56px] text-ink-900">
                      <Tex latex={s.symbol} />
                    </span>
                    <span className="text-ink-600">{s.meaning}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}

function Results({ paper, locate }: { paper: PaperDetail; locate: Locate }) {
  if (!paper.results.length) return <EmptyState icon={Table2} title="No results extracted" compact />;
  const sorted = [...paper.results].sort((a, b) => a.dataset.localeCompare(b.dataset) || Number(b.is_proposed) - Number(a.is_proposed));
  return (
    <Card pad={false} className="overflow-hidden">
      <div className={table.wrap}>
        <table className={table.table}>
          <thead>
            <tr>
              <th className={table.th}>Method</th>
              <th className={table.th}>Dataset</th>
              <th className={table.th}>Metric</th>
              <th className={cx(table.th, "text-right")}>Value</th>
              <th className={cx(table.th, "hidden lg:table-cell")}>Setting</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.id} onClick={() => locate(r.id)} title="Show in PDF" className={cx(table.tr, "cursor-pointer", r.is_proposed && "bg-brand-50/40")}>
                <td className={table.td}>
                  <span className="flex items-center gap-2 font-medium text-ink-900">
                    {r.method}
                    {r.is_proposed && <Badge tone="blue">Proposed</Badge>}
                  </span>
                </td>
                <td className={table.td}>{r.dataset}</td>
                <td className={table.td}>{r.metric}</td>
                <td className={cx(table.td, "text-right font-semibold tabular-nums text-ink-900")}>
                  <span className="inline-flex items-center gap-1.5">
                    {(r as { verified?: boolean }).verified && <BadgeCheck className="h-3.5 w-3.5 text-emerald-600" />}
                    {r.value}
                  </span>
                </td>
                <td className={cx(table.td, "hidden max-w-xs truncate text-[13px] text-ink-500 lg:table-cell")}>{r.setting}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Concepts({ paper }: { paper: PaperDetail }) {
  const groups = new Map<string, typeof paper.concepts>();
  paper.concepts.forEach((c) => groups.set(c.kind, [...(groups.get(c.kind) ?? []), c]));
  if (!paper.concepts.length) return <EmptyState icon={Boxes} title="No concepts extracted" compact />;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {Array.from(groups.entries()).map(([kind, list]) => (
        <Card key={kind} pad={false}>
          <CardHeader title={<span className="flex items-center gap-2">{cap(kind)}s <span className="text-xs font-normal text-ink-500">{list.length}</span></span>} />
          <div className="flex flex-wrap gap-2 p-5">
            {list.map((c) => (
              <span key={c.id + c.role} className="inline-flex items-center gap-1.5 rounded-lg border border-ink-200 bg-white px-2.5 py-1 text-[13px] text-ink-800 shadow-xs">
                <span className={cx("h-1.5 w-1.5 rounded-full", c.role === "introduces" ? "bg-brand-500" : "bg-ink-300")} />
                {c.name}
                <span className="text-ink-400">{(c.role ?? "").replace("_", " ")}</span>
              </span>
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}

interface RepoMapFile { path: string; role: string; implements: string[]; rationale: string }

function CodeTab({ paper, onFind, finding }: { paper: PaperDetail; onFind: () => void; finding: boolean }) {
  const repos = paper.repositories as (PaperDetail["repositories"][number] & { repo_map?: { files?: RepoMapFile[]; how_to_run?: string; where_to_extend?: string } })[];
  if (!repos.length)
    return (
      <EmptyState
        icon={Code2}
        title="No repositories linked yet"
        action={
          <Button icon={FileSearch} loading={finding} onClick={onFind}>
            Find repositories
          </Button>
        }
      />
    );
  const top = repos.find((r) => r.repo_map?.files?.length);
  return (
    <div className="space-y-6">
      <div className="grid gap-3 md:grid-cols-2">
        {repos.map((r, i) => {
          const name = r.url.replace(/^https?:\/\/github\.com\//, "");
          return (
            <Card key={r.id} className="!p-4">
              <div className="flex items-start justify-between gap-3">
                <a href={r.url} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-2.5 font-semibold text-ink-900 hover:text-brand-700">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ink-900 text-white">
                    <Code2 className="h-4 w-4" />
                  </span>
                  <span className="truncate">{name}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-ink-400" />
                </a>
                {i === 0 && <Badge tone="blue">Best match</Badge>}
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-ink-600">
                {r.official && (
                  <span className="flex items-center gap-1 font-medium text-emerald-700">
                    <BadgeCheck className="h-3.5 w-3.5" /> Official
                  </span>
                )}
                <span className="flex items-center gap-1">
                  <Star className="h-3.5 w-3.5 text-ink-400" /> {(r.stars ?? 0).toLocaleString()}
                </span>
                {r.license && <span>{r.license}</span>}
                {r.score != null && (
                  <span className="ml-auto flex items-center gap-2">
                    <span className="h-1.5 w-16 overflow-hidden rounded-full bg-ink-100">
                      <span className="block h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, r.score * 100)}%` }} />
                    </span>
                    <span className="tabular-nums">{Math.round(r.score * 100)}</span>
                  </span>
                )}
              </div>
            </Card>
          );
        })}
      </div>
      {top?.repo_map?.files && (
        <Card pad={false} className="overflow-hidden">
          <CardHeader title="Paper → code map" icon={GitFork} />
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>File</th>
                  <th className={table.th}>Role</th>
                  <th className={table.th}>Implements</th>
                </tr>
              </thead>
              <tbody>
                {top.repo_map.files.map((f) => (
                  <tr key={f.path} className={table.tr}>
                    <td className={cx(table.td, "font-mono text-[13px] text-ink-900")}>{f.path}</td>
                    <td className={table.td}>
                      <Badge tone="gray">{f.role}</Badge>
                    </td>
                    <td className={table.td}>
                      <div className="flex flex-wrap gap-1">
                        {f.implements.map((x) => (
                          <Badge key={x} tone="blue">
                            {/^\d/.test(x) ? `Eq. ${x}` : x}
                          </Badge>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

function ReviewModal({ open, onClose, onRun }: { open: boolean; onClose: () => void; onRun: (venue: string, mode: string) => void }) {
  const [venue, setVenue] = useState("neurips");
  const [mode, setMode] = useState("review");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Peer review"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button icon={Play} onClick={() => onRun(venue, mode)}>
            Start review
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label="Venue form">
          <Select value={venue} onChange={(e) => setVenue(e.target.value)}>
            {[
              ["neurips", "NeurIPS"],
              ["iclr", "ICLR"],
              ["cvpr", "CVPR"],
              ["miccai", "MICCAI"],
              ["isbi", "ISBI"],
              ["journal", "Journal"],
            ].map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Mode">
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { key: "review", label: "Reviewer" },
              { key: "self-review", label: "Self-review" },
              { key: "rebuttal", label: "Rebuttal" },
            ]}
          />
        </Field>
      </div>
    </Modal>
  );
}

function cap(s: string) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}
function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}
function authorLine(a: string[]) {
  if (!a?.length) return "";
  return a.length > 6 ? `${a.slice(0, 6).join(", ")} +${a.length - 6} more` : a.join(", ");
}
