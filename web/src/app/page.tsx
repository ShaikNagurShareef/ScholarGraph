"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BookOpenCheck, Code2, GitBranch, Lightbulb, ScanSearch, Sigma } from "lucide-react";
import { getToken } from "@/lib/api";
import { Logo } from "@/components/Logo";

const FEATURES = [
  { title: "Cited literature review", icon: BookOpenCheck },
  { title: "Math audit", icon: Sigma },
  { title: "Novelty check", icon: Lightbulb },
  { title: "Peer review", icon: ScanSearch },
  { title: "Repo scout", icon: Code2 },
  { title: "Build-on planner", icon: GitBranch },
];

// Static graph motif: [x, y, r, accent]
const NODES: [number, number, number, boolean][] = [
  [80, 70, 9, true],
  [210, 40, 6, false],
  [320, 95, 11, true],
  [150, 160, 7, false],
  [270, 190, 6, false],
  [400, 50, 6, false],
  [430, 170, 8, true],
  [40, 190, 5, false],
  [520, 110, 6, false],
];
const EDGES: [number, number][] = [
  [0, 1], [0, 3], [1, 2], [2, 3], [2, 4], [2, 5], [2, 6], [3, 7], [4, 6], [5, 8], [6, 8], [3, 4],
];

export default function Landing() {
  const [authed, setAuthed] = useState(false);
  useEffect(() => setAuthed(!!getToken()), []);

  return (
    <div className="min-h-screen bg-zinc-950">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2 text-sm font-semibold text-white">
          <Logo /> ScholarGraph
        </Link>
        <nav className="flex items-center gap-2 text-sm">
          {authed ? (
            <Link href="/app" className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-500">
              Open app
            </Link>
          ) : (
            <>
              <Link href="/login" className="rounded-lg px-4 py-2 text-zinc-300 hover:text-white">
                Log in
              </Link>
              <Link
                href="/signup"
                className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-500"
              >
                Sign up
              </Link>
            </>
          )}
        </nav>
      </header>

      <main className="mx-auto max-w-5xl px-6 pb-24">
        <section className="pt-24 pb-16 text-center">
          <h1 className="text-5xl font-semibold tracking-tight text-white sm:text-6xl">ScholarGraph</h1>
          <p className="mt-4 text-lg text-zinc-400">Papers into a cited, typed research graph.</p>
          <div className="mt-8 flex justify-center gap-2">
            <Link
              href={authed ? "/app" : "/signup"}
              className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
            >
              {authed ? "Open app" : "Get started"}
            </Link>
            {!authed && (
              <Link
                href="/login"
                className="rounded-lg border border-zinc-800 px-5 py-2.5 text-sm font-medium text-zinc-200 hover:bg-zinc-900"
              >
                Log in
              </Link>
            )}
          </div>
        </section>

        <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-8">
          <svg viewBox="0 0 560 230" className="mx-auto h-auto w-full max-w-2xl" aria-hidden>
            {EDGES.map(([a, b], i) => (
              <line
                key={i}
                x1={NODES[a][0]}
                y1={NODES[a][1]}
                x2={NODES[b][0]}
                y2={NODES[b][1]}
                stroke="#3f3f46"
                strokeWidth="1"
              />
            ))}
            {NODES.map(([x, y, r, accent], i) => (
              <circle key={i} cx={x} cy={y} r={r} fill={accent ? "#6366f1" : "#52525b"}>
                {accent && (
                  <animate attributeName="r" values={`${r};${r + 2};${r}`} dur={`${3 + i * 0.4}s`} repeatCount="indefinite" />
                )}
              </circle>
            ))}
          </svg>
        </div>

        <section className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="flex items-center gap-3 rounded-lg border border-zinc-800 p-4">
              <f.icon className="h-5 w-5 text-indigo-400" strokeWidth={1.75} />
              <span className="text-sm font-medium text-zinc-100">{f.title}</span>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
