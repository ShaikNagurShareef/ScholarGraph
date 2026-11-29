"use client";

import { useSearchParams } from "next/navigation";
import { FormEvent, KeyboardEvent, Suspense, useEffect, useRef, useState } from "react";
import { api, ask, AskStep, Citation, errMsg, PaperSummary } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import Markdown from "@/components/Markdown";
import { Button, cx, ErrorBox, inputCls, Spinner } from "@/components/ui";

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
            <div className="pt-16 text-center">
              <h2 className="text-xl font-semibold text-white">Ask your research graph</h2>
              <p className="mt-2 text-sm text-zinc-400">
                Answers are grounded in your papers, with citations to the exact passage.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                {[
                  "What are the main approaches compared across these papers?",
                  "Which claims are not supported by experimental results?",
                  "Summarize the key equations and how they relate.",
                ].map((s) => (
                  <button
                    key={s}
                    onClick={() => setQuestion(s)}
                    className="rounded-full bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 ring-1 ring-zinc-800 hover:ring-indigo-500/50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {turns.map((t) => (
            <div key={t.id} className="space-y-3">
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-lg rounded-br-sm bg-indigo-600 px-4 py-2 text-sm text-white">
                  {t.question}
                  {t.paperTitle && <div className="mt-1 text-[11px] text-indigo-200">Scope: {t.paperTitle}</div>}
                </div>
              </div>
              {(t.steps.length > 0 || t.pending) && <Trace steps={t.steps} pending={t.pending && !t.answer} />}
              {t.answer !== undefined && (
                <div className="rounded-lg rounded-bl-sm border border-zinc-800 bg-zinc-900/60 px-5 py-4">
                  <Markdown text={t.answer} citations={t.citations} />
                  {t.citations.length > 0 && (
                    <div className="mt-4 border-t border-zinc-800 pt-3 text-xs text-zinc-500">
                      Sources:{" "}
                      {Array.from(new Map(t.citations.map((c) => [c.paper_id, c.paper_title])).entries()).map(
                        ([pid, title], i) => (
                          <a key={pid} href={`/app/papers/${pid}`} className="text-indigo-400 hover:text-indigo-300">
                            {i > 0 ? " · " : ""}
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
            className={cx(inputCls, "resize-none")}
            placeholder="Ask a question... (Enter to send, Shift+Enter for newline)"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={onKey}
          />
          {busy ? (
            <Button type="button" variant="secondary" onClick={() => abortRef.current?.abort()}>
              Stop
            </Button>
          ) : (
            <Button type="submit" disabled={!question.trim()}>
              Send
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
    <div className="rounded-lg border border-zinc-800 bg-zinc-950 text-xs">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-zinc-400 hover:text-zinc-200"
      >
        {pending ? <Spinner className="h-3 w-3" /> : <span className="text-zinc-600">{open ? "▾" : "▸"}</span>}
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
                  "shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px]",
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
