"use client";

import katex from "katex";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Citation } from "@/lib/api";

const INLINE_MATH = "⁣m:";

export function Tex({ latex, display = false }: { latex: string; display?: boolean }) {
  // multi-line environments only render in display mode
  const needsDisplay = /\\begin\{(aligned|align|gather|cases|array|split|matrix|pmatrix|bmatrix)/.test(latex);
  const html = katex.renderToString(latex, {
    throwOnError: false,
    displayMode: display || needsDisplay,
    strict: "ignore",
    errorColor: "#667085",
  });
  return (
    <span
      className={display || needsDisplay ? "block overflow-x-auto py-1.5" : ""}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/** Rewrite $$..$$ to ```math fences and $..$ to marked inline code; outside existing code. */
function preprocessMath(md: string): string {
  const parts = md.split(/(```[\s\S]*?```|`[^`\n]*`)/g);
  return parts
    .map((p, i) => {
      if (i % 2 === 1) return p; // code segment
      let s = p.replace(/\$\$([\s\S]+?)\$\$/g, (_m, tex: string) => `\n\`\`\`math\n${tex.trim()}\n\`\`\`\n`);
      s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_m, tex: string) => `\n\`\`\`math\n${tex.trim()}\n\`\`\`\n`);
      s = s.replace(/(^|[^\\$])\$([^$\n]+?)\$(?!\d)/g, (_m, pre: string, tex: string) =>
        tex.includes("`") ? _m : `${pre}\`${INLINE_MATH}${tex}\``,
      );
      s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_m, tex: string) => (tex.includes("`") ? _m : `\`${INLINE_MATH}${tex}\``));
      return s;
    })
    .join("");
}

function preprocessCitations(md: string): string {
  return md.replace(/\[((?:C\d+)(?:\s*[,;]\s*C\d+)*)\](?!\()/g, (_m, inner: string) =>
    inner
      .split(/\s*[,;]\s*/)
      .map((c) => `[${c}](#cite-${c})`)
      .join(""),
  );
}

function CitationPill({ marker, citation }: { marker: string; citation?: Citation }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);
  return (
    <span ref={ref} className="relative inline-block align-baseline">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`mx-0.5 inline-flex h-[18px] min-w-[22px] items-center justify-center rounded-md px-1 align-[1px] text-[11px] font-semibold transition-colors ${citation?.supported === false ? "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200 hover:bg-amber-100" : "bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200 hover:bg-brand-100"}`}
      >
        {marker}
      </button>
      {open && (
        <span className="animate-in absolute left-0 top-full z-30 mt-1.5 block w-96 rounded-xl border border-ink-200 bg-white p-4 text-left text-sm leading-6 shadow-pop">
          {citation ? (
            <>
              <span className="block font-semibold text-ink-900">{citation.paper_title}</span>
              <span className="mt-0.5 block text-xs text-ink-500">
                {[citation.section, citation.page != null ? `p. ${citation.page}` : null].filter(Boolean).join(" · ")}
              </span>
              <span className="mt-3 line-clamp-6 block border-l-2 border-brand-200 pl-3 text-[13px] text-ink-600">
                &ldquo;{citation.quote}&rdquo;
              </span>
              <Link
                href={`/app/papers/${citation.paper_id}?tab=reader${citation.page != null ? `&page=${citation.page}` : ""}`}
                className="mt-3 inline-block text-[13px] font-medium text-brand-600 hover:text-brand-700"
              >
                Open in PDF &rarr;
              </Link>
            </>
          ) : (
            <span className="text-ink-500">Source unavailable</span>
          )}
        </span>
      )}
    </span>
  );
}

export default function Markdown({ text, citations }: { text: string; citations?: Citation[] }) {
  let md = preprocessMath(text || "");
  if (citations) md = preprocessCitations(md);
  const byMarker = new Map((citations ?? []).map((c) => [c.marker.replace(/[[\]]/g, ""), c]));

  return (
    <div className="prose-sg">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a({ href, children }) {
            if (href?.startsWith("#cite-")) {
              const m = href.slice(6);
              return <CitationPill marker={m} citation={byMarker.get(m)} />;
            }
            return (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            );
          },
          code({ className, children }) {
            const content = String(children ?? "");
            if (className?.includes("language-math")) return <Tex latex={content.trim()} display />;
            if (content.startsWith(INLINE_MATH)) return <Tex latex={content.slice(INLINE_MATH.length)} />;
            return <code className={className}>{children}</code>;
          },
          pre({ children, node }) {
            const first = node?.children?.[0];
            const cls =
              first && first.type === "element" ? (first.properties?.className as string[] | undefined) : undefined;
            if (cls?.includes("language-math")) return <div>{children}</div>;
            return <pre>{children}</pre>;
          },
        }}
      >
        {md}
      </ReactMarkdown>
    </div>
  );
}
