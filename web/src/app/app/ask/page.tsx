"use client";

import { useSearchParams } from "next/navigation";
import { FormEvent, KeyboardEvent, Suspense, useEffect, useRef, useState } from "react";
import { api, ask, AskStep, Citation, errMsg, PaperSummary } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import Markdown from "@/components/Markdown";
import { Button, cx, ErrorBox, inputCls, Spinner } from "@/components/ui";
import { ArrowUp, ChevronDown, ChevronRight, MessageSquare, Square } from "lucide-react";

interface Turn {
  id: number;
  question: string;
  paperTitle?: string;
  steps: AskStep[];
  answer?: string;
  citations: Citation[];
  error?: string;
  pending: boolean;
}

export default function AskPage() {
  return (
    <Suspense fallback={<div className="p-6"><Spinner /></div>}>
      <AskInner />
    </Suspense>
  );
}

function AskInner() {
  const { wsId } = useWorkspace();
  const params = useSearchParams();
  const [papers, setPapers] = useState<PaperSummary[]>([]);
  const [paperId, setPaperId] = useState(params.get("paper") ?? "");
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const busy = turns.some((t) => t.pending);

  useEffect(() => {
    api.papers(wsId).then(setPapers).catch(() => setPapers([]));
  }, [wsId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);

  useEffect(() => () => abortRef.current?.abort(), []);

  function update(id: number, fn: (t: Turn) => Turn) {
    setTurns((prev) => prev.map((t) => (t.id === id ? fn(t) : t)));
  }

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    const q = question.trim();
    if (!q || busy) return;
    const id = Date.now();
    const paperTitle = papers.find((p) => p.id === paperId)?.title ?? undefined;
    setTurns((prev) => [...prev, { id, question: q, paperTitle, steps: [], citations: [], pending: true }]);
    setQuestion("");
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      await ask(
        wsId,
        { question: q, ...(paperId ? { paper_id: paperId } : {}) },
        {
          onStep: (s) => update(id, (t) => ({ ...t, steps: [...t.steps, s] })),
          onAnswer: (a) => update(id, (t) => ({ ...t, answer: a.text, citations: a.citations })),
          onError: (m) => update(id, (t) => ({ ...t, error: m })),
          onDone: () => update(id, (t) => ({ ...t, pending: false })),
        },
        ctrl.signal,
      );
    } catch (err) {
      if (!ctrl.signal.aborted) update(id, (t) => ({ ...t, error: errMsg(err) }));
    } finally {
      update(id, (t) => ({ ...t, pending: false }));
    }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <div className="flex h-screen flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-zinc-800 px-4 py-3">
        <h1 className="text-lg font-semibold text-white">Ask</h1>
        <select
          className={cx(inputCls, "ml-auto w-auto max-w-xs py-1.5")}
          value={paperId}
          onChange={(e) => setPaperId(e.target.value)}
        >
          <option value="">All papers in workspace</option>
          {papers
            .filter((p) => p.status === "ready")
            .map((p) => (
              <option key={p.id} value={p.id}>
                {(p.title || p.arxiv_id || p.id).slice(0, 70)}
              </option>
            ))}
        </select>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-8 px-4 py-6">
          {turns.length === 0 && (
            <div className="flex flex-col items-center pt-24 text-zinc-500">
              <MessageSquare className="h-8 w-8" strokeWidth={1.5} />
            </div>
          )}
          {turns.map((t) => (
            <div key={t.id} className="space-y-3">
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white">
                  {t.question}
                  {t.paperTitle && <div className="mt-1 truncate text-sm text-indigo-200">{t.paperTitle}</div>}
                </div>
              </div>
              {(t.steps.length > 0 || t.pending) && <Trace steps={t.steps} pending={t.pending && !t.answer} />}
              {t.answer !== undefined && (
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 px-6 py-4">
                  <Markdown text={t.answer} citations={t.citations} />
                  {t.citations.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2 border-t border-zinc-800 pt-4 text-sm">
                      {Array.from(new Map(t.citations.map((c) => [c.paper_id, c.paper_title])).entries()).map(
                        ([pid, title]) => (
                          <a
                            key={pid}
                            href={`/app/papers/${pid}`}
                            className="max-w-xs truncate rounded-lg border border-zinc-800 px-2 py-1 text-zinc-300 hover:border-zinc-700 hover:text-white"
                          >
                            {title}
                          </a>
                        ),
                      )}
                    </div>
                  )}
                </div>
              )}
              {t.error && <ErrorBox message={t.error} />}
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      </div>

      <form onSubmit={submit} className="border-t border-zinc-800 bg-zinc-950 px-4 py-3">
        <div className="mx-auto flex max-w-3xl items-end gap-2">
          <textarea
            rows={2}
            className={cx(inputCls, "h-auto resize-none py-2")}
            placeholder="Ask a question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={onKey}
          />
          {busy ? (
            <Button type="button" variant="secondary" title="Stop" onClick={() => abortRef.current?.abort()}>
              <Square className="h-4 w-4" />
            </Button>
          ) : (
            <Button type="submit" title="Send" disabled={!question.trim()}>
              <ArrowUp className="h-4 w-4" />
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}

function Trace({ steps, pending }: { steps: AskStep[]; pending: boolean }) {
  const [open, setOpen] = useState(false);
  const last = steps[steps.length - 1];
  return (
    <div className="rounded-lg border border-zinc-800 text-sm">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-zinc-400 hover:text-zinc-200"
      >
        {pending ? <Spinner className="h-3 w-3" /> : open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        <span className="font-medium">Agent trace</span>
        <span className="text-zinc-600">
          {steps.length} step{steps.length === 1 ? "" : "s"}
        </span>
        {pending && last && <span className="truncate text-zinc-500">— {last.summary || last.name}</span>}
      </button>
      {open && (
        <ol className="space-y-1.5 border-t border-zinc-800 px-3 py-2">
          {steps.map((s, i) => (
            <li key={i} className="flex gap-2">
              <span
                className={cx(
                  "shrink-0 rounded px-2 py-0.5 font-mono text-xs",
                  s.type === "tool_call"
                    ? "bg-indigo-500/15 text-indigo-300"
                    : s.type === "tool_result"
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-zinc-800 text-zinc-400",
                )}
              >
                {s.type}
              </span>
              <span className="min-w-0">
                {s.name && <span className="font-mono text-zinc-300">{s.name}</span>}
                {s.summary && <span className="ml-2 break-words text-zinc-500">{s.summary}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
