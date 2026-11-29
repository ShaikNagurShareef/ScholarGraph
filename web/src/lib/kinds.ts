import { BookMarked, Code2, FlaskConical, Scale, Sigma, Sparkles } from "lucide-react";
import type { AnalysisKind } from "./api";

export const KIND_META: Record<AnalysisKind, { label: string; icon: typeof Sigma; cls: string }> = {
  math: { label: "Math audit", icon: Sigma, cls: "bg-amber-50 text-amber-700" },
  novelty: { label: "Novelty assessment", icon: Sparkles, cls: "bg-violet-50 text-violet-700" },
  review: { label: "Peer review", icon: Scale, cls: "bg-brand-50 text-brand-700" },
  repos: { label: "Code & repositories", icon: Code2, cls: "bg-teal-50 text-teal-700" },
  litreview: { label: "Literature review", icon: BookMarked, cls: "bg-emerald-50 text-emerald-700" },
  buildon: { label: "Build-on plan", icon: FlaskConical, cls: "bg-pink-50 text-pink-700" },
};
