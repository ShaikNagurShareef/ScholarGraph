"use client";

import { ChevronDown, Loader2, X } from "lucide-react";
import Link from "next/link";
import {
  ButtonHTMLAttributes,
  ComponentType,
  forwardRef,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
  useEffect,
  useRef,
  useState,
} from "react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

type Icon = ComponentType<{ className?: string; strokeWidth?: number }>;

/* ------------------------------------------------------------------ Button */
type Variant = "primary" | "secondary" | "ghost" | "danger" | "subtle";
type Size = "sm" | "md" | "lg";
const VARIANT: Record<Variant, string> = {
  primary: "bg-brand-600 text-white shadow-xs hover:bg-brand-700 disabled:bg-brand-300",
  secondary: "bg-white text-ink-800 border border-ink-200 shadow-xs hover:bg-ink-50 disabled:text-ink-400",
  ghost: "text-ink-600 hover:bg-ink-100 hover:text-ink-900 disabled:text-ink-300",
  subtle: "bg-brand-50 text-brand-700 hover:bg-brand-100 disabled:opacity-50",
  danger: "bg-white text-red-700 border border-red-200 shadow-xs hover:bg-red-50 disabled:opacity-50",
};
const SIZE: Record<Size, string> = {
  sm: "h-8 px-3 text-[13px] gap-1.5",
  md: "h-9 px-3.5 text-sm gap-2",
  lg: "h-11 px-5 text-[15px] gap-2",
};

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; icon?: Icon; loading?: boolean }
>(function Button({ variant = "primary", size = "md", icon: I, loading, className, children, disabled, ...props }, ref) {
  return (
    <button
      ref={ref}
      {...props}
      disabled={disabled || loading}
      className={cx(
        "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-lg font-medium transition-colors disabled:cursor-not-allowed",
        VARIANT[variant],
        SIZE[size],
        className,
      )}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : I ? <I className="h-4 w-4" strokeWidth={2} /> : null}
      {children}
    </button>
  );
});

export function ButtonLink({
  href,
  variant = "primary",
  size = "md",
  icon: I,
  children,
  className,
}: {
  href: string;
  variant?: Variant;
  size?: Size;
  icon?: Icon;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cx(
        "inline-flex items-center justify-center whitespace-nowrap rounded-lg font-medium transition-colors",
        VARIANT[variant],
        SIZE[size],
        className,
      )}
    >
      {I && <I className="h-4 w-4" strokeWidth={2} />}
      {children}
    </Link>
  );
}

export function IconButton({
  icon: I,
  label,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: Icon; label: string }) {
  return (
    <button
      {...props}
      aria-label={label}
      title={label}
      className={cx(
        "inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-900 disabled:opacity-40",
        className,
      )}
    >
      <I className="h-4 w-4" strokeWidth={2} />
    </button>
  );
}

/* ------------------------------------------------------------------ Inputs */
const control =
  "w-full rounded-lg border border-ink-200 bg-white text-sm text-ink-900 shadow-xs placeholder:text-ink-400 transition-colors focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { icon?: Icon }>(
  function Input({ className, icon: I, ...props }, ref) {
    if (!I) return <input ref={ref} {...props} className={cx(control, "h-9 px-3", className)} />;
    return (
      <div className={cx("relative", className)}>
        <I className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
        <input ref={ref} {...props} className={cx(control, "h-9 pl-9 pr-3")} />
      </div>
    );
  },
);

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...props }, ref) {
    return <textarea ref={ref} {...props} className={cx(control, "px-3 py-2.5", className)} />;
  },
);

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={cx("relative", className)}>
      <select {...props} className={cx(control, "h-9 cursor-pointer appearance-none pl-3 pr-9")}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center justify-between text-[13px] font-medium text-ink-700">
        {label}
        {hint}
      </span>
      {children}
    </label>
  );
}

/* ------------------------------------------------------------------ Surfaces */
export function Card({ children, className, pad = true }: { children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <div className={cx("rounded-xl border border-ink-200 bg-white shadow-card", pad && "p-5", className)}>
      {children}
    </div>
  );
}

export function CardHeader({ title, icon: I, actions, className }: { title: ReactNode; icon?: Icon; actions?: ReactNode; className?: string }) {
  return (
    <div className={cx("flex items-center justify-between gap-3 border-b border-ink-100 px-5 py-3.5", className)}>
      <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900">
        {I && <I className="h-4 w-4 text-ink-400" />}
        {title}
      </h3>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  crumbs,
  actions,
  meta,
}: {
  title: ReactNode;
  crumbs?: { label: string; href?: string }[];
  actions?: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <div className="mb-7">
      {crumbs && crumbs.length > 0 && (
        <nav className="mb-2 flex items-center gap-1.5 text-[13px] text-ink-500">
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1.5">
              {i > 0 && <span className="text-ink-300">/</span>}
              {c.href ? (
                <Link href={c.href} className="hover:text-ink-900">
                  {c.label}
                </Link>
              ) : (
                <span className="text-ink-700">{c.label}</span>
              )}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[26px] font-semibold leading-tight tracking-tight text-ink-900">{title}</h1>
          {meta && <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-500">{meta}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Badges */
export type Tone = "gray" | "blue" | "green" | "amber" | "red" | "violet" | "teal" | "pink";
const TONE: Record<Tone, string> = {
  gray: "bg-ink-100 text-ink-700",
  blue: "bg-brand-50 text-brand-700",
  green: "bg-emerald-50 text-emerald-700",
  amber: "bg-amber-50 text-amber-700",
  red: "bg-red-50 text-red-700",
  violet: "bg-violet-50 text-violet-700",
  teal: "bg-teal-50 text-teal-700",
  pink: "bg-pink-50 text-pink-700",
};
const DOT: Record<Tone, string> = {
  gray: "bg-ink-400",
  blue: "bg-brand-500",
  green: "bg-emerald-500",
  amber: "bg-amber-500",
  red: "bg-red-500",
  violet: "bg-violet-500",
  teal: "bg-teal-500",
  pink: "bg-pink-500",
};

export function Badge({ children, tone = "gray", className }: { children: ReactNode; tone?: Tone; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium", TONE[tone], className)}>
      {children}
    </span>
  );
}

const STATUS: Record<string, { tone: Tone; label: string; pulse?: boolean }> = {
  queued: { tone: "gray", label: "Queued" },
  processing: { tone: "blue", label: "Processing", pulse: true },
  running: { tone: "blue", label: "Running", pulse: true },
  ready: { tone: "green", label: "Ready" },
  done: { tone: "green", label: "Completed" },
  failed: { tone: "red", label: "Failed" },
  incomplete: { tone: "amber", label: "Incomplete" },
};

export function StatusPill({ status }: { status: string }) {
  const s = STATUS[status] ?? { tone: "gray" as Tone, label: status };
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium", TONE[s.tone])}>
      <span className="relative flex h-1.5 w-1.5">
        {s.pulse && <span className={cx("absolute inline-flex h-full w-full animate-ping rounded-full opacity-60", DOT[s.tone])} />}
        <span className={cx("relative inline-flex h-1.5 w-1.5 rounded-full", DOT[s.tone])} />
      </span>
      {s.label}
    </span>
  );
}

/* ------------------------------------------------------------------ Tooltip */
export function Tooltip({
  content,
  children,
  side = "top",
  className,
}: {
  content: ReactNode;
  children: ReactNode;
  side?: "top" | "bottom";
  className?: string;
}) {
  if (!content) return <>{children}</>;
  return (
    <span className={cx("group/tt relative inline-flex", className)}>
      {children}
      <span
        role="tooltip"
        className={cx(
          "pointer-events-none absolute left-1/2 z-50 w-max max-w-[260px] -translate-x-1/2 rounded-lg bg-ink-900 px-3 py-2 text-left text-xs font-normal leading-[18px] text-white opacity-0 shadow-pop transition-opacity duration-150 group-hover/tt:opacity-100 group-focus-within/tt:opacity-100",
          side === "top" ? "bottom-full mb-2" : "top-full mt-2",
        )}
      >
        {content}
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------ KPI */
export function Kpi({
  label,
  value,
  icon: I,
  tone = "blue",
  sub,
  href,
  hint,
}: {
  label: string;
  value: ReactNode;
  icon?: Icon;
  tone?: Tone;
  sub?: ReactNode;
  href?: string;
  hint?: ReactNode;
}) {
  const body = (
    <div
      className={cx(
        "flex h-full items-start justify-between rounded-xl border border-ink-200 bg-white p-5 text-left shadow-card transition-all",
        href && "hover:-translate-y-px hover:border-brand-200 hover:shadow-pop",
      )}
    >
      <div>
        <div className="text-[13px] font-medium text-ink-500">{label}</div>
        <div className="mt-1.5 text-[28px] font-semibold leading-none tracking-tight text-ink-900 tabular-nums">{value}</div>
        {sub && <div className="mt-2 text-xs text-ink-500">{sub}</div>}
      </div>
      {I && (
        <span className={cx("flex h-10 w-10 items-center justify-center rounded-lg", TONE[tone])}>
          <I className="h-5 w-5" strokeWidth={1.8} />
        </span>
      )}
    </div>
  );
  const inner = href ? (
    <Link href={href} className="block h-full rounded-xl">
      {body}
    </Link>
  ) : (
    body
  );
  return hint ? (
    <Tooltip content={hint} className="block h-full w-full [&>a]:w-full">
      <div className="h-full w-full">{inner}</div>
    </Tooltip>
  ) : (
    inner
  );
}

/* ------------------------------------------------------------------ Tabs */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: { key: T; label: string; count?: number; icon?: Icon }[];
  value: T;
  onChange: (k: T) => void;
  className?: string;
}) {
  return (
    <div className={cx("flex gap-6 overflow-x-auto border-b border-ink-200", className)}>
      {tabs.map((t) => {
        const on = t.key === value;
        return (
          <button
            key={t.key}
            type="button"
            onClick={() => onChange(t.key)}
            className={cx(
              "-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 pb-3 pt-1 text-sm font-medium transition-colors",
              on ? "border-brand-600 text-brand-700" : "border-transparent text-ink-500 hover:text-ink-800",
            )}
          >
            {t.icon && <t.icon className="h-4 w-4" />}
            {t.label}
            {t.count !== undefined && (
              <span
                className={cx(
                  "rounded-full px-2 py-px text-xs tabular-nums",
                  on ? "bg-brand-50 text-brand-700" : "bg-ink-100 text-ink-600",
                )}
              >
                {t.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (k: T) => void;
}) {
  return (
    <div className="inline-flex rounded-lg bg-ink-100 p-0.5">
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          onClick={() => onChange(o.key)}
          className={cx(
            "h-8 rounded-md px-3 text-[13px] font-medium transition-all",
            value === o.key ? "bg-white text-ink-900 shadow-xs" : "text-ink-500 hover:text-ink-800",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Overlays */
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  width = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink-950/40 p-4 pt-[12vh] backdrop-blur-[2px]" onMouseDown={onClose}>
      <div
        className={cx("animate-in w-full rounded-2xl border border-ink-200 bg-white shadow-pop", width)}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 pb-2 pt-5">
          <h2 className="text-lg font-semibold tracking-tight text-ink-900">{title}</h2>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </div>
        <div className="px-6 pb-6 pt-2">{children}</div>
        {footer && <div className="flex justify-end gap-2 rounded-b-2xl border-t border-ink-100 bg-ink-50 px-6 py-4">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-ink-950/30" onMouseDown={onClose}>
      <aside
        className="animate-in flex h-full w-full max-w-xl flex-col border-l border-ink-200 bg-white shadow-pop"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-ink-100 px-6 py-4">
          <div className="min-w-0 text-base font-semibold text-ink-900">{title}</div>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </div>
        <div className="scroll-thin flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </aside>
    </div>
  );
}

export function Menu({
  trigger,
  items,
  align = "right",
  direction = "down",
  className,
}: {
  trigger: (open: boolean) => ReactNode;
  items: ({ label: string; icon?: Icon; onClick: () => void; danger?: boolean; disabled?: boolean } | "divider")[];
  align?: "left" | "right";
  direction?: "down" | "up";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);
  return (
    <div ref={ref} className={cx("relative", className ?? "inline-block")}>
      <div onClick={() => setOpen((o) => !o)}>{trigger(open)}</div>
      {open && (
        <div
          className={cx(
            "animate-in absolute z-40 min-w-[220px] rounded-xl border border-ink-200 bg-white p-1.5 shadow-pop",
            align === "right" ? "right-0" : "left-0",
            direction === "up" ? "bottom-full mb-1.5" : "mt-1.5",
          )}
        >
          {items.map((it, i) =>
            it === "divider" ? (
              <div key={i} className="my-1 h-px bg-ink-100" />
            ) : (
              <button
                key={i}
                type="button"
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false);
                  it.onClick();
                }}
                className={cx(
                  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors disabled:opacity-40",
                  it.danger ? "text-red-700 hover:bg-red-50" : "text-ink-700 hover:bg-ink-50 hover:text-ink-900",
                )}
              >
                {it.icon && <it.icon className="h-4 w-4 text-current opacity-70" />}
                {it.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Feedback */
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx("h-4 w-4 animate-spin text-brand-600", className)} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("skeleton h-4", className)} />;
}

export function Alert({ children, tone = "red", action }: { children: ReactNode; tone?: "red" | "amber" | "blue"; action?: ReactNode }) {
  const t = {
    red: "border-red-200 bg-red-50 text-red-800",
    amber: "border-amber-200 bg-amber-50 text-amber-800",
    blue: "border-brand-200 bg-brand-50 text-brand-800",
  }[tone];
  return (
    <div className={cx("flex items-center justify-between gap-4 rounded-xl border px-4 py-3 text-sm", t)}>
      <div className="min-w-0">{children}</div>
      {action}
    </div>
  );
}

export function EmptyState({ icon: I, title, action, compact }: { icon: Icon; title: string; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={cx("flex flex-col items-center justify-center text-center", compact ? "py-10" : "py-20")}>
      <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-ink-200 bg-white text-ink-500 shadow-xs">
        <I className="h-5 w-5" strokeWidth={1.8} />
      </span>
      <div className="mt-4 text-[15px] font-semibold text-ink-900">{title}</div>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ Toasts */
type ToastT = { id: number; text: string; tone: "ok" | "err" };
let pushToast: ((t: Omit<ToastT, "id">) => void) | null = null;
export const toast = {
  ok: (text: string) => pushToast?.({ text, tone: "ok" }),
  err: (text: string) => pushToast?.({ text, tone: "err" }),
};
export function Toaster() {
  const [items, setItems] = useState<ToastT[]>([]);
  useEffect(() => {
    pushToast = (t) => {
      const id = Date.now() + Math.random();
      setItems((x) => [...x, { ...t, id }]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 3800);
    };
    return () => {
      pushToast = null;
    };
  }, []);
  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex flex-col gap-2">
      {items.map((t) => (
        <div
          key={t.id}
          className={cx(
            "animate-in pointer-events-auto flex items-center gap-2.5 rounded-xl px-4 py-3 text-sm font-medium shadow-pop",
            t.tone === "ok" ? "bg-ink-900 text-white" : "bg-red-600 text-white",
          )}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Misc */
export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  const initials = (name || "?")
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join("");
  const palette = ["#2447D6", "#0E9384", "#7A5AF8", "#DD2590", "#E04F16", "#155EEF"];
  const color = palette[(name.charCodeAt(0) || 0) % palette.length];
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, background: color, fontSize: size * 0.38 }}
    >
      {initials}
    </span>
  );
}

export function CopyButton({ text, label = "Copy", size = "sm" }: { text: string; label?: string; size?: Size }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="secondary"
      size={size}
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          /* ignore */
        }
      }}
    >
      {copied ? "Copied" : label}
    </Button>
  );
}

export const table = {
  wrap: "overflow-x-auto",
  table: "w-full border-separate border-spacing-0 text-sm",
  th: "sticky top-0 z-10 border-b border-ink-200 bg-ink-50 px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-ink-500 first:pl-5 last:pr-5",
  td: "border-b border-ink-100 px-4 py-3.5 align-middle text-ink-700 first:pl-5 last:pr-5",
  tr: "group transition-colors hover:bg-ink-50/70",
};

export function fmtDate(s: string | null | undefined) {
  if (!s) return "";
  const d = new Date(s);
  return isNaN(d.getTime()) ? s : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function fmtDateTime(s: string | null | undefined) {
  if (!s) return "";
  const d = new Date(s);
  return isNaN(d.getTime())
    ? s
    : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function relTime(s: string | null | undefined) {
  if (!s) return "";
  const d = new Date(s).getTime();
  if (isNaN(d)) return "";
  const sec = Math.round((Date.now() - d) / 1000);
  if (sec < 45) return "just now";
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 7) return `${days}d ago`;
  return fmtDate(s);
}

export function fmtNum(n: number | null | undefined) {
  if (n == null) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1000).toFixed(1)}k`;
  return n.toLocaleString();
}

/** Backwards-compatible aliases */
export const ErrorBox = ({ message }: { message: string | null | undefined }) => (message ? <Alert>{message}</Alert> : null);
export const inputCls = `${control} h-9 px-3`;
