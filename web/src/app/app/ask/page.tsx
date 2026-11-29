"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { KeyboardEvent, Suspense, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  BadgeCheck,
  BookOpen,
  Bot,
  ChevronDown,
  CircleAlert,
  Network,
  Search,
  Sparkles,
  Square,
  Wrench,
} from "lucide-react";
import { ask, AskStep, Citation, api, errMsg, PaperSummary } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import Markdown from "@/components/Markdown";
import { Alert, Badge, Card, cx, Select, Spinner } from "@/components/ui";

interface Brief {
  id: number;
  question: string;
  paperId: string;
  steps: AskStep[];
  answer?: string;
  citations: Citation[];
  error?: string;
  done: boolean;
}

const SUGGESTIONS = [
  "What are the core contributions and how are they evaluated?",
  "Compare the reported results across datasets",
  "Which assumptions do the main equations rely on?",
];

function AskInner() {
  const { wsId } = useWorkspace();
  const params = useSearchParams();
  const [papers, setPapers] = useState<PaperSummary[]>([]);
  const [paperId, setPaperId] = useState(params.get("paper") ?? "");
  const [q, setQ] = useState("");
  const [briefs, setBriefs] = useState<Brief[]>([]);
  const [running, setRunning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    api.papers(wsId).then((p) => setPapers(p.filter((x) => x.status === "ready"))).catch(() => undefined);
  }, [wsId]);

  function update(id: number, f: (b: Brief) => Brief) {
    setBriefs((xs) => xs.map((b) => (b.id === id ? f(b) : b)));
  }

  async function submit(question = q) {
    const text = question.trim();
    if (!text || running) return;
    const id = Date.now();
    setBriefs((xs) => [{ id, question: text, paperId, steps: [], citations: [], done: false }, ...xs]);
    setQ("");
    setRunning(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      await ask(
        wsId,
        { question: text, ...(paperId ? { paper_id: paperId } : {}) },
        {
          onStep: (s) => update(id, (b) => ({ ...b, steps: [...b.steps, s] })),
          onAnswer: (a) => update(id, (b) => ({ ...b, answer: a.text, citations: a.citations })),
          onError: (m) => update(id, (b) => ({ ...b, error: m })),
          onDone: () => update(id, (b) => ({ ...b, done: true })),
        },
        ctrl.signal,
      );
    } catch (e) {
      if ((e as Error).name !== "AbortError") update(id, (b) => ({ ...b, error: errMsg(e) }));
    } finally {
      update(id, (b) => ({ ...b, done: true }));
      setRunning(false);
    }
  }

  const composer = (
    <Card pad={false} className="overflow-hidden focus-within:border-brand-400 focus-within:ring-4 focus-within:ring-brand-100">
      <textarea
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
        rows={briefs.length ? 2 : 3}
        placeholder="Ask a research question about your corpus"
        className="block w-full resize-none border-0 bg-transparent px-5 pt-4 text-[15px] leading-6 text-ink-900 placeholder:text-ink-400 focus:outline-none"
      />
      <div className="flex items-center justify-between gap-3 px-3 pb-3 pt-1">
        <Select value={paperId} onChange={(e) => setPaperId(e.target.value)} className="w-72 max-w-[60%]">
          <option value="">All papers ({papers.length})</option>
          {papers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </Select>
        {running ? (
          <button
            onClick={() => abortRef.current?.abort()}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-ink-900 text-white hover:bg-ink-800"
            aria-label="Stop"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>
        ) : (
          <button
            onClick={() => submit()}
            disabled={!q.trim()}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-white shadow-xs hover:bg-brand-700 disabled:bg-ink-200"
            aria-label="Run query"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        )}
      </div>
    </Card>
  );

  if (!briefs.length) {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-3xl flex-col justify-center">
        <div className="mb-8 text-center">
          <span className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-card">
            <Search className="h-5 w-5" />
          </span>
          <h1 className="text-[28px] font-semibold tracking-tight text-ink-900">Research query</h1>
          <div className="mt-3 flex items-center justify-center gap-4 text-[13px] text-ink-500">
            <span className="flex items-center gap-1.5"><BookOpen className="h-3.5 w-3.5" /> Grounded in {papers.length} paper{papers.length === 1 ? "" : "s"}</span>
            <span className="flex items-center gap-1.5"><BadgeCheck className="h-3.5 w-3.5" /> Every claim cited</span>
            <span className="flex items-center gap-1.5"><Network className="h-3.5 w-3.5" /> Graph-aware agents</span>
          </div>
        </div>
        {composer}
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              onClick={() => submit(s)}
              className="rounded-full border border-ink-200 bg-white px-3.5 py-1.5 text-[13px] text-ink-700 shadow-xs transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700"
            >
              {s}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-8">{composer}</div>
      <div className="space-y-10">
        {briefs.map((b) => (
          <BriefView key={b.id} b={b} papers={papers} />
        ))}
      </div>
    </div>
  );
}

const TOOL_LABEL: Record<string, string> = {
  search_chunks: "Searching the corpus",
  graph_query: "Querying the knowledge graph",
  get_paper: "Reading paper details",
  get_claims: "Reviewing claims",
  get_equations: "Inspecting equations",
  results_matrix: "Comparing reported results",
  search_literature: "Searching external literature",
  delegate: "Delegating to a specialist agent",
  get_analysis: "Reading stored analyses",
  load_skill: "Loading a skill playbook",
  list_papers: "Listing papers",
  cite_check: "Verifying citations",
};

function stepLabel(s?: AskStep) {
  if (!s) return "Planning";
  if (s.name === "cite_check") return "Verifying citations";
  if (s.type === "status") return s.summary && !s.summary.trim().startsWith("[") && !s.summary.trim().startsWith("{") ? s.summary : "Thinking";
  const base = TOOL_LABEL[s.name] ?? `Running ${s.name.replace(/_/g, " ")}`;
  return s.type === "tool_result" ? `${base} — done` : base;
}

function BriefView({ b, papers }: { b: Brief; papers: PaperSummary[] }) {
  const [traceOpen, setTraceOpen] = useState(false);
  const scope = papers.find((p) => p.id === b.paperId)?.title;
  const supported = b.citations.filter((c) => c.supported !== false).length;
  const tools = b.steps.filter((s) => s.type === "tool_call").length;
  return (
    <article className="animate-in grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0">
        <div className="mb-4 flex flex-wrap items-center gap-2 text-[13px] text-ink-500">
          <Badge tone="blue">
            <Sparkles className="h-3 w-3" /> Research brief
          </Badge>
          <span>{scope ? `Scoped to “${scope.slice(0, 60)}”` : "Whole corpus"}</span>
        </div>
        <h2 className="text-xl font-semibold leading-8 tracking-tight text-ink-900">{b.question}</h2>
        <div className="mt-5">
          {b.error ? (
            <Alert>{b.error}</Alert>
          ) : b.answer ? (
            <Card className="!p-6">
              <Markdown text={b.answer} citations={b.citations} />
            </Card>
          ) : (
            <Card className="!p-6">
              <div className="flex items-center gap-3 text-sm text-ink-600">
                <Spinner />
                <span className="truncate">{stepLabel(b.steps.at(-1))}</span>
              </div>
              <div className="mt-5 space-y-2.5">
                <div className="skeleton h-3 w-11/12" />
                <div className="skeleton h-3 w-10/12" />
                <div className="skeleton h-3 w-8/12" />
              </div>
            </Card>
          )}
        </div>
      </div>

      <aside className="space-y-4 xl:sticky xl:top-6 xl:self-start">
        <Card pad={false}>
          <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3">
            <span className="text-sm font-semibold text-ink-900">Evidence</span>
            {b.citations.length > 0 && (
              <Badge tone={supported === b.citations.length ? "green" : "amber"}>
                <BadgeCheck className="h-3.5 w-3.5" /> {supported}/{b.citations.length} verified
              </Badge>
            )}
          </div>
          {b.citations.length ? (
            <ol className="scroll-thin max-h-[440px] divide-y divide-ink-100 overflow-y-auto">
              {b.citations.map((c) => (
                <li key={c.marker} className="px-4 py-3.5">
                  <div className="flex items-start gap-2.5">
                    <span className={cx("mt-0.5 flex h-5 min-w-[26px] items-center justify-center rounded-md text-[11px] font-semibold", c.supported === false ? "bg-amber-50 text-amber-700" : "bg-brand-50 text-brand-700")}>
                      {c.marker}
                    </span>
                    <div className="min-w-0">
                      <Link href={`/app/papers/${c.paper_id}?tab=reader${c.page != null ? `&page=${c.page}` : ""}`} title="Open the cited page in the PDF" className="line-clamp-1 text-[13px] font-semibold text-ink-900 hover:text-brand-700">
                        {c.paper_title}
                      </Link>
                      <div className="text-xs text-ink-500">
                        {[c.section && `§ ${c.section}`, c.page != null && `p. ${c.page}`].filter(Boolean).join(" · ")}
                      </div>
                      <p className="mt-1.5 line-clamp-3 text-[13px] leading-5 text-ink-600">{c.quote}</p>
                      {c.supported === false && (
                        <div className="mt-1.5 flex items-center gap-1 text-xs font-medium text-amber-700">
                          <CircleAlert className="h-3.5 w-3.5" /> Weak support
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <div className="px-4 py-6 text-[13px] text-ink-500">{b.done ? "No sources cited" : "Collecting sources…"}</div>
          )}
        </Card>

        <Card pad={false}>
          <button onClick={() => setTraceOpen((o) => !o)} className="flex w-full items-center justify-between px-4 py-3">
            <span className="flex items-center gap-2 text-sm font-semibold text-ink-900">
              <Bot className="h-4 w-4 text-ink-400" /> Agent trace
            </span>
            <span className="flex items-center gap-2 text-xs text-ink-500">
              {tools} tool calls
              <ChevronDown className={cx("h-4 w-4 transition-transform", traceOpen && "rotate-180")} />
            </span>
          </button>
          {traceOpen && (
            <ol className="scroll-thin max-h-[360px] space-y-0 overflow-y-auto border-t border-ink-100 px-4 py-3">
              {b.steps.map((s, i) => (
                <li key={i} className="relative flex gap-3 pb-3 last:pb-0">
                  <span className={cx("mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full", s.type === "tool_call" ? "bg-brand-50 text-brand-600" : s.type === "tool_result" ? "bg-emerald-50 text-emerald-600" : "bg-ink-100 text-ink-500")}>
                    {s.type === "tool_call" ? <Wrench className="h-3 w-3" /> : s.type === "tool_result" ? <BadgeCheck className="h-3 w-3" /> : <Bot className="h-3 w-3" />}
                  </span>
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-medium text-ink-800">{s.name}</div>
                    <div className="line-clamp-2 break-all text-xs text-ink-500">{s.summary}</div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </aside>
    </article>
  );
}

export default function AskPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <AskInner />
    </Suspense>
  );
}
