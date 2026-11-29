"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Download, FileDown, Highlighter, Minus, Plus, RefreshCw } from "lucide-react";
import { AnnotationKind, AnnotationsResponse, api, errMsg, PdfAnnotation } from "@/lib/api";
import { Alert, Button, Card, cx, EmptyState, IconButton, Spinner, toast } from "@/components/ui";

export const ANN_META: Record<AnnotationKind, { label: string; color: string; bg: string }> = {
  claim: { label: "Claims", color: "#3A5EF0", bg: "rgba(58,94,240,0.22)" },
  limitation: { label: "Limitations", color: "#F79009", bg: "rgba(247,144,9,0.26)" },
  result: { label: "Results", color: "#12B76A", bg: "rgba(18,183,106,0.24)" },
  equation: { label: "Equations", color: "#DD2590", bg: "rgba(221,37,144,0.14)" },
  figure: { label: "Figures", color: "#7A5AF8", bg: "rgba(122,90,248,0.18)" },
  table: { label: "Tables", color: "#0E9384", bg: "rgba(14,147,132,0.2)" },
};
const KINDS = Object.keys(ANN_META) as AnnotationKind[];

export default function PdfReader({
  wsId,
  paperId,
  focus,
}: {
  wsId: string;
  paperId: string;
  focus?: { ref?: string; page?: number; n: number } | null;
}) {
  const [ann, setAnn] = useState<AnnotationsResponse | null>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [on, setOn] = useState<Set<AnnotationKind>>(new Set(KINDS));
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState<{ a: PdfAnnotation; x: number; y: number } | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [busy, setBusy] = useState<"annotated" | "original" | "refresh" | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const loadAnn = useCallback(
    async (refresh = false) => {
      try {
        setAnn(await api.annotations(wsId, paperId, refresh));
      } catch (e) {
        setError(errMsg(e));
      }
    },
    [wsId, paperId],
  );

  useEffect(() => {
    loadAnn();
  }, [loadAnn]);

  useEffect(() => {
    if (!ann?.has_pdf) return;
    let cancelled = false;
    let loaded: PDFDocumentProxy | null = null;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        const data = await api.pdfBytes(wsId, paperId);
        loaded = await pdfjs.getDocument({ data }).promise;
        if (!cancelled) setDoc(loaded);
      } catch (e) {
        if (!cancelled) setError(errMsg(e));
      }
    })();
    return () => {
      cancelled = true;
      loaded?.destroy();
    };
  }, [ann?.has_pdf, wsId, paperId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, [ann]);

  const items = useMemo(() => (ann?.items ?? []).filter((a) => on.has(a.kind)), [ann, on]);
  const counts = useMemo(() => {
    const c: Partial<Record<AnnotationKind, number>> = {};
    ann?.items.forEach((a) => (c[a.kind] = (c[a.kind] ?? 0) + 1));
    return c;
  }, [ann]);

  const baseW = ann?.pages[0]?.[0] ?? 612;
  const scale = Math.max(0.5, Math.min(2.2, ((width - 48) / baseW) * zoom));

  useEffect(() => {
    if (!focus || !doc || !ann) return;
    const t = setTimeout(() => {
      const a = focus.ref ? ann.items.find((x) => x.ref_id === focus.ref) : undefined;
      if (a) {
        setOn((s) => (s.has(a.kind) ? s : new Set([...s, a.kind])));
        jump(a);
      } else if (focus.page) {
        document.getElementById(`pdf-page-${focus.page}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n, doc, ann]);

  function jump(a: PdfAnnotation) {
    setActive(a.id);
    const el = document.getElementById(`ann-${a.id}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => setActive((x) => (x === a.id ? null : x)), 2200);
  }

  async function download(annotated: boolean) {
    setBusy(annotated ? "annotated" : "original");
    try {
      await api.downloadPdf(wsId, paperId, annotated);
    } catch (e) {
      toast.err(errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  async function refresh() {
    setBusy("refresh");
    await loadAnn(true);
    setBusy(null);
    toast.ok("Highlights regenerated");
  }

  if (error) return <Alert>{error}</Alert>;
  if (!ann)
    return (
      <Card className="flex h-[60vh] items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-ink-600">
          <Spinner /> Preparing annotated reader
        </div>
      </Card>
    );
  if (!ann.has_pdf) return <EmptyState icon={FileDown} title="No PDF stored for this paper" />;

  return (
    <div className="grid gap-4 xl:grid-cols-[300px_minmax(0,1fr)]">
      {/* Index */}
      <Card pad={false} className="flex max-h-[calc(100vh-120px)] flex-col overflow-hidden xl:sticky xl:top-4">
        <div className="border-b border-ink-100 p-3">
          <div className="flex flex-wrap gap-1.5">
            {KINDS.filter((k) => counts[k]).map((k) => {
              const sel = on.has(k);
              return (
                <button
                  key={k}
                  onClick={() => setOn((s) => {
                    const n = new Set(s);
                    if (n.has(k)) n.delete(k);
                    else n.add(k);
                    return n;
                  })}
                  className={cx(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                    sel ? "border-ink-200 bg-white text-ink-800 shadow-xs" : "border-transparent bg-ink-100 text-ink-400",
                  )}
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: sel ? ANN_META[k].color : "#D0D5DD" }} />
                  {ANN_META[k].label}
                  <span className="tabular-nums text-ink-400">{counts[k]}</span>
                </button>
              );
            })}
          </div>
        </div>
        <ol className="scroll-thin flex-1 divide-y divide-ink-100 overflow-y-auto">
          {items.map((a) => (
            <li key={a.id}>
              <button onClick={() => jump(a)} className={cx("block w-full px-4 py-3 text-left transition-colors hover:bg-ink-50", active === a.id && "bg-brand-50/60")}>
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: ANN_META[a.kind].color }} />
                  <span className="truncate text-[13px] font-semibold text-ink-900">{a.label}</span>
                  <span className="ml-auto shrink-0 text-[11px] tabular-nums text-ink-400">p. {a.page}</span>
                </div>
                <p className="mt-1 line-clamp-2 pl-4 text-[12.5px] leading-[18px] text-ink-600">{a.explanation}</p>
              </button>
            </li>
          ))}
          {items.length === 0 && <li className="px-4 py-8 text-center text-[13px] text-ink-500">No highlights</li>}
        </ol>
      </Card>

      {/* Document */}
      <Card pad={false} className="overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-ink-100 px-3 py-2">
          <div className="flex items-center gap-1">
            <IconButton icon={Minus} label="Zoom out" onClick={() => setZoom((z) => Math.max(0.6, z - 0.15))} />
            <span className="w-12 text-center text-xs tabular-nums text-ink-600">{Math.round(zoom * 100)}%</span>
            <IconButton icon={Plus} label="Zoom in" onClick={() => setZoom((z) => Math.min(2, z + 0.15))} />
            <span className="mx-2 h-5 w-px bg-ink-200" />
            <span className="flex items-center gap-1.5 text-xs text-ink-500">
              <Highlighter className="h-3.5 w-3.5" /> {ann.items.length} highlights · {ann.pages.length} pages
            </span>
          </div>
          <div className="flex items-center gap-2">
            <IconButton icon={RefreshCw} label="Regenerate highlights" onClick={refresh} disabled={busy === "refresh"} className={busy === "refresh" ? "animate-spin" : ""} />
            <Button size="sm" variant="secondary" loading={busy === "original"} onClick={() => download(false)}>
              Original
            </Button>
            <Button size="sm" icon={Download} loading={busy === "annotated"} onClick={() => download(true)}>
              Annotated PDF
            </Button>
          </div>
        </div>
        <div ref={scrollRef} className="scroll-thin h-[calc(100vh-180px)] overflow-auto bg-ink-100/70 px-6 py-6">
          {!doc ? (
            <div className="flex h-full items-center justify-center">
              <Spinner className="h-6 w-6" />
            </div>
          ) : (
            <div className="mx-auto flex w-fit flex-col items-center gap-5">
              {ann.pages.map(([w, h], i) => (
                <PdfPage
                  key={i}
                  doc={doc}
                  index={i}
                  w={w}
                  h={h}
                  scale={scale}
                  items={items.filter((a) => a.page === i + 1)}
                  active={active}
                  onHover={setHover}
                />
              ))}
            </div>
          )}
        </div>
      </Card>

      {hover &&
        createPortal(
        <div
          className="animate-in pointer-events-none fixed z-50 w-80 rounded-xl border border-ink-200 bg-white p-4 shadow-pop"
          style={{ left: Math.min(hover.x + 16, window.innerWidth - 340), top: Math.min(hover.y + 16, window.innerHeight - 200) }}
        >
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: ANN_META[hover.a.kind].color }} />
            <span className="text-xs font-semibold uppercase tracking-wider text-ink-500">{ANN_META[hover.a.kind].label.replace(/s$/, "")}</span>
            <span className="ml-auto text-xs text-ink-400">p. {hover.a.page}</span>
          </div>
          <div className="mt-2 text-sm font-semibold text-ink-900">{hover.a.label}</div>
          <p className="mt-1.5 text-[13px] leading-5 text-ink-700">{hover.a.explanation}</p>
        </div>,
          document.body,
        )}
    </div>
  );
}

function PdfPage({
  doc,
  index,
  w,
  h,
  scale,
  items,
  active,
  onHover,
}: {
  doc: PDFDocumentProxy;
  index: number;
  w: number;
  h: number;
  scale: number;
  items: PdfAnnotation[];
  active: string | null;
  onHover: (v: { a: PdfAnnotation; x: number; y: number } | null) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(index < 2);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && setVisible(true), { rootMargin: "800px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !canvasRef.current) return;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    let cancelled = false;
    (async () => {
      const page = await doc.getPage(index + 1);
      if (cancelled || !canvasRef.current) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vp = page.getViewport({ scale: scale * dpr });
      const c = canvasRef.current;
      c.width = vp.width;
      c.height = vp.height;
      task = page.render({ canvasContext: c.getContext("2d")!, viewport: vp });
      await task.promise.catch(() => undefined);
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [visible, doc, index, scale]);

  return (
    <div ref={ref} id={`pdf-page-${index + 1}`} className="relative scroll-mt-4 bg-white shadow-card" style={{ width: w * scale, height: h * scale }}>
      <canvas ref={canvasRef} style={{ width: w * scale, height: h * scale }} className="block" />
      {items.map((a) =>
        a.rects.map((r, j) => (
          <div
            key={`${a.id}-${j}`}
            id={j === 0 ? `ann-${a.id}` : undefined}
            onMouseEnter={(e) => onHover({ a, x: e.clientX, y: e.clientY })}
            onMouseMove={(e) => onHover({ a, x: e.clientX, y: e.clientY })}
            onMouseLeave={() => onHover(null)}
            className={cx("absolute cursor-help rounded-[3px] mix-blend-multiply transition-shadow", active === a.id && "animate-pulse ring-2 ring-offset-1")}
            style={{
              left: r[0] * scale - 2,
              top: r[1] * scale - 1,
              width: (r[2] - r[0]) * scale + 4,
              height: (r[3] - r[1]) * scale + 2,
              background: ANN_META[a.kind].bg,
              borderBottom: a.kind === "equation" || a.kind === "figure" || a.kind === "table" ? `2px solid ${ANN_META[a.kind].color}` : undefined,
              ["--tw-ring-color" as string]: ANN_META[a.kind].color,
            }}
          />
        )),
      )}
      <div className="absolute -left-10 top-0 text-[11px] tabular-nums text-ink-400">{index + 1}</div>
    </div>
  );
}
