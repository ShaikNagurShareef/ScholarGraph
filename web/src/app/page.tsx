import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  Check,
  FileSearch,
  GitFork,
  KeyRound,
  Lock,
  Minus,
  Network,
  ScrollText,
  Scale,
  ShieldCheck,
  Sigma,
  Sparkles,
  Users,
} from "lucide-react";
import { Wordmark } from "@/components/Logo";

const CAPS = [
  { icon: Network, title: "Typed knowledge graph", line: "Papers, concepts, claims, equations, code", tone: "bg-brand-50 text-brand-700" },
  { icon: BadgeCheck, title: "Quote-verified claims", line: "Every claim anchored to page and line", tone: "bg-emerald-50 text-emerald-700" },
  { icon: Sigma, title: "Math audit", line: "Symbols, assumptions, derivation steps", tone: "bg-amber-50 text-amber-700" },
  { icon: Sparkles, title: "Novelty verdicts", line: "Per contribution, against prior art", tone: "bg-violet-50 text-violet-700" },
  { icon: Scale, title: "Venue-grade review", line: "NeurIPS · ICLR · CVPR · MICCAI forms", tone: "bg-sky-50 text-sky-700" },
  { icon: GitFork, title: "Paper → code map", line: "Which file implements which equation", tone: "bg-pink-50 text-pink-700" },
];

const COMPARE = [
  ["Persistent, typed graph per corpus", true, false],
  ["Claims verified against source text", true, false],
  ["Highlighted, annotated PDFs", true, false],
  ["Equation dependency & derivation audit", true, false],
  ["Novelty verdict per contribution", true, false],
  ["Paper-to-repository alignment", true, false],
  ["Full audit trail of every agent step", true, false],
  ["Tenant isolation, RBAC, API keys", true, "partial"],
] as const;

export default function Landing() {
  return (
    <div className="min-h-screen bg-white">
      <header className="sticky top-0 z-30 border-b border-ink-100 bg-white/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6">
          <Wordmark />
          <nav className="hidden items-center gap-8 text-sm font-medium text-ink-600 md:flex">
            <a href="#platform" className="hover:text-ink-900">Platform</a>
            <a href="#compare" className="hover:text-ink-900">Why ScholarGraph</a>
            <a href="#security" className="hover:text-ink-900">Security</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className="rounded-lg px-3.5 py-2 text-sm font-medium text-ink-700 hover:bg-ink-100">Sign in</Link>
            <Link href="/signup" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white shadow-xs hover:bg-brand-700">Get started</Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-x-0 top-0 h-[560px] bg-gradient-to-b from-brand-50/70 to-white" />
        <div className="relative mx-auto max-w-7xl px-6 pb-20 pt-20 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-brand-100 bg-white px-3.5 py-1 text-[13px] font-medium text-brand-700 shadow-xs">
            <ShieldCheck className="h-3.5 w-3.5" /> Research intelligence platform
          </span>
          <h1 className="mx-auto mt-6 max-w-4xl text-[44px] font-semibold leading-[1.08] tracking-[-0.025em] text-ink-900 sm:text-[60px]">
            Not a chatbot.
            <br />
            <span className="text-brand-600">A verified graph of your research.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg leading-8 text-ink-600">
            Every claim quote-checked. Every equation audited. Every paper mapped to its code.
          </p>
          <div className="mt-9 flex items-center justify-center gap-3">
            <Link href="/signup" className="inline-flex h-12 items-center gap-2 rounded-xl bg-brand-600 px-6 text-[15px] font-medium text-white shadow-card hover:bg-brand-700">
              Start free <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/login" className="inline-flex h-12 items-center rounded-xl border border-ink-200 bg-white px-6 text-[15px] font-medium text-ink-800 shadow-xs hover:bg-ink-50">
              Sign in
            </Link>
          </div>

          <ProductPreview />
        </div>
      </section>

      {/* Capabilities */}
      <section id="platform" className="border-t border-ink-100 bg-ink-50 py-24">
        <div className="mx-auto max-w-7xl px-6">
          <h2 className="text-center text-[34px] font-semibold tracking-tight text-ink-900">One graph. Six specialist agents.</h2>
          <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {CAPS.map((c) => (
              <div key={c.title} className="rounded-2xl border border-ink-200 bg-white p-6 shadow-card">
                <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${c.tone}`}>
                  <c.icon className="h-5 w-5" />
                </span>
                <div className="mt-5 text-[17px] font-semibold text-ink-900">{c.title}</div>
                <div className="mt-1 text-sm text-ink-500">{c.line}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Comparison */}
      <section id="compare" className="py-24">
        <div className="mx-auto max-w-4xl px-6">
          <h2 className="text-center text-[34px] font-semibold tracking-tight text-ink-900">Built for evidence, not conversation.</h2>
          <div className="mt-12 overflow-hidden rounded-2xl border border-ink-200 shadow-card">
            <div className="grid grid-cols-[1fr_140px_140px] bg-ink-50 text-[13px] font-semibold text-ink-600">
              <div className="px-6 py-4">Capability</div>
              <div className="flex items-center justify-center gap-2 bg-brand-600 px-4 py-4 text-white">ScholarGraph</div>
              <div className="px-4 py-4 text-center">Chat assistants</div>
            </div>
            {COMPARE.map(([label, a, b], i) => (
              <div key={label} className={`grid grid-cols-[1fr_140px_140px] text-[15px] ${i % 2 ? "bg-ink-50/50" : "bg-white"}`}>
                <div className="px-6 py-4 text-ink-800">{label}</div>
                <div className="flex items-center justify-center bg-brand-50/60">
                  {a && <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-white"><Check className="h-3.5 w-3.5" strokeWidth={3} /></span>}
                </div>
                <div className="flex items-center justify-center">
                  {b === "partial" ? <span className="text-xs font-medium text-ink-500">Partial</span> : <Minus className="h-4 w-4 text-ink-300" />}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Security */}
      <section id="security" className="bg-ink-950 py-20">
        <div className="mx-auto max-w-7xl px-6">
          <h2 className="text-center text-[30px] font-semibold tracking-tight text-white">Enterprise controls, built in.</h2>
          <div className="mt-12 grid grid-cols-2 gap-4 md:grid-cols-5">
            {[
              [Users, "Org & workspace tenancy"],
              [Lock, "Role-based access"],
              [ScrollText, "Agent audit trail"],
              [KeyRound, "Scoped API keys"],
              [FileSearch, "Cited, reproducible outputs"],
            ].map(([I, t]) => {
              const Icon = I as typeof Lock;
              return (
                <div key={t as string} className="rounded-xl border border-white/10 bg-white/[0.03] p-5 text-center">
                  <Icon className="mx-auto h-6 w-6 text-brand-300" />
                  <div className="mt-3 text-sm font-medium text-white/90">{t as string}</div>
                </div>
              );
            })}
          </div>
          <div className="mt-14 text-center">
            <Link href="/signup" className="inline-flex h-12 items-center gap-2 rounded-xl bg-white px-6 text-[15px] font-semibold text-ink-900 hover:bg-ink-100">
              Create your workspace <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-ink-100 py-8">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 text-sm text-ink-500">
          <Wordmark />
          <span>© {new Date().getFullYear()} ScholarGraph</span>
        </div>
      </footer>
    </div>
  );
}

function ProductPreview() {
  const nodes = [
    { x: 210, y: 150, r: 18, c: "#2447D6", l: "Transformer" },
    { x: 90, y: 80, r: 9, c: "#7A5AF8", l: "Multi-head attention" },
    { x: 340, y: 70, r: 9, c: "#0E9384", l: "WMT 2014" },
    { x: 360, y: 220, r: 9, c: "#E04F16", l: "BLEU" },
    { x: 80, y: 230, r: 9, c: "#7A5AF8", l: "Positional encoding" },
    { x: 220, y: 280, r: 8, c: "#DD2590", l: "Eq. 1" },
    { x: 130, y: 300, r: 8, c: "#DD2590", l: "Eq. 2" },
    { x: 300, y: 300, r: 8, c: "#344054", l: "tensor2tensor" },
  ];
  const edges = [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [5, 6], [0, 7], [2, 3]];
  return (
    <div className="relative mx-auto mt-16 max-w-6xl">
      <div className="rounded-2xl border border-ink-200 bg-white p-2 shadow-[0_30px_80px_-20px_rgba(16,24,40,0.25)]">
        <div className="flex items-center gap-1.5 px-3 py-2">
          <span className="h-2.5 w-2.5 rounded-full bg-ink-200" />
          <span className="h-2.5 w-2.5 rounded-full bg-ink-200" />
          <span className="h-2.5 w-2.5 rounded-full bg-ink-200" />
        </div>
        <div className="grid gap-2 text-left lg:grid-cols-[1.15fr_1fr]">
          <div className="dot-grid relative overflow-hidden rounded-xl border border-ink-100">
            <svg viewBox="0 0 440 350" className="h-full w-full">
              {edges.map(([a, b], i) => (
                <line key={i} x1={nodes[a].x} y1={nodes[a].y} x2={nodes[b].x} y2={nodes[b].y} stroke="#D0D5DD" strokeWidth="1.4" />
              ))}
              {nodes.map((n, i) => (
                <g key={i}>
                  <circle cx={n.x} cy={n.y} r={n.r + 3} fill="#fff" />
                  <circle cx={n.x} cy={n.y} r={n.r} fill={n.c} />
                  <text x={n.x} y={n.y + n.r + 14} textAnchor="middle" fontSize={i === 0 ? 12 : 10.5} fontWeight={i === 0 ? 600 : 500} fill="#344054">
                    {n.l}
                  </text>
                </g>
              ))}
            </svg>
            <div className="absolute left-3 top-3 rounded-lg border border-ink-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-ink-700 shadow-xs">Knowledge graph</div>
          </div>
          <div className="space-y-2">
            <div className="rounded-xl border border-ink-200 p-4">
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">Contribution</span>
                <span className="flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  <BadgeCheck className="h-3 w-3" /> Quote verified
                </span>
                <span className="ml-auto text-[11px] text-ink-500">§ 3.2 · p. 4</span>
              </div>
              <div className="mt-2.5 text-[13.5px] font-medium leading-5 text-ink-900">Attention alone, without recurrence, reaches state-of-the-art translation quality.</div>
              <div className="mt-2 border-l-2 border-ink-200 pl-3 text-[12px] leading-5 text-ink-500">“…dispensing with recurrence and convolutions entirely…”</div>
            </div>
            <div className="rounded-xl border border-ink-200 p-4">
              <div className="mb-2.5 flex items-center gap-2 text-[12px] font-semibold text-ink-900">
                <Sparkles className="h-3.5 w-3.5 text-violet-600" /> Novelty
              </div>
              {[
                ["Self-attention only encoder–decoder", "Novel", "bg-emerald-50 text-emerald-700"],
                ["Scaled dot-product attention", "Incremental", "bg-amber-50 text-amber-700"],
                ["Sinusoidal positional encoding", "Novel combination", "bg-brand-50 text-brand-700"],
              ].map(([a, b, c]) => (
                <div key={a} className="flex items-center justify-between border-t border-ink-100 py-1.5 text-[12px]">
                  <span className="text-ink-700">{a}</span>
                  <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${c}`}>{b}</span>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-ink-200 p-4">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-700"><Sigma className="h-4 w-4" /></span>
              <div className="flex-1 text-[12px]">
                <div className="font-semibold text-ink-900">Math audit · Eq. 1</div>
                <div className="text-ink-500">Variance scaling assumes independent q·k components</div>
              </div>
              <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">Unstated assumption</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
