import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { X, Search } from "lucide-react";
import { useI18n } from "../lib/i18n";

/** Time-of-day greeting. */
export function greeting(t: (k: string, v?: Record<string, string | number>) => string, name: string) {
  const h = new Date().getHours();
  return t(h < 12 ? "Good morning, {name}" : h < 18 ? "Good afternoon, {name}" : "Good evening, {name}", { name });
}

/**
 * Long lists (a big center has thousands of students and payments) show the
 * first rows and a "Show more" button instead of drawing every row at once.
 * The count resets whenever `reset` changes, e.g. when a filter changes.
 */
export function useShowMore<T>(rows: readonly T[], reset: unknown, step = 50) {
  const [n, setN] = useState(step);
  const key = JSON.stringify(reset);
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) { setLastKey(key); setN(step); }
  const shown = rows.length > n ? rows.slice(0, n) : rows;
  const more = rows.length > n ? <ShowMore shown={n} total={rows.length} onMore={() => setN(n + step * 4)} /> : null;
  return [shown, more] as const;
}

function ShowMore({ shown, total, onMore }: { shown: number; total: number; onMore: () => void }) {
  const { t, num } = useI18n();
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 border-t border-slate-100 px-4 py-3 text-sm dark:border-slate-800" data-testid="show-more">
      <span className="text-slate-500">{t("Showing {n} of {total}", { n: num(shown), total: num(total) })}</span>
      <button type="button" className="btn-secondary btn-sm" onClick={onMore}>{t("Show more")}</button>
    </div>
  );
}

/** Midnight-navy hero card at the top of a home page. */
export function Hero({ eyebrow, title, subtitle, actions, aside, children }: {
  eyebrow?: ReactNode; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; aside?: ReactNode; children?: ReactNode;
}) {
  return (
    <section className="hero mb-6 p-6 sm:p-8" data-testid="hero">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0 max-w-2xl flex-1">
          {eyebrow && <div className="mb-2 text-xs font-semibold tracking-[.14em] text-brand-200 uppercase">{eyebrow}</div>}
          <h1 className="text-3xl font-bold tracking-tight [overflow-wrap:anywhere] sm:text-4xl">{title}</h1>
          {subtitle && <div className="mt-2 text-slate-300">{subtitle}</div>}
          {actions && <div className="mt-6 flex flex-wrap gap-2">{actions}</div>}
        </div>
        {aside && <div className="w-full min-w-0 sm:w-80">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

/** A frosted panel inside the hero, e.g. "Next class". */
export function HeroPanel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[.06] p-4 backdrop-blur">
      <div className="mb-2 text-xs font-semibold tracking-[.12em] text-slate-400 uppercase">{label}</div>
      {children}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <div className="mb-6">
      {back}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight [overflow-wrap:anywhere] sm:text-3xl">{title}</h1>
          {subtitle && <div className="mt-1 text-slate-500 dark:text-slate-400">{subtitle}</div>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}

const TONES = {
  indigo: "bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300",
  sky: "bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300",
  green: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  amber: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  red: "bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-300",
} as const;
export type Tone = keyof typeof TONES;

export function StatCard({ label, value, hint, icon, tone = "indigo", hintClass, href }: { label: string; value: ReactNode; hint?: ReactNode; icon: ReactNode; tone?: Tone; hintClass?: string; href?: string }) {
  const body = (<>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-medium text-slate-500 dark:text-slate-400">{label}</div>
          <div className="figure mt-2 font-bold tracking-tight tabular-nums">{value}</div>
        </div>
        <div className={`hidden size-11 shrink-0 place-items-center rounded-2xl min-[400px]:grid ${TONES[tone]}`}>{icon}</div>
      </div>
      {hint && <div className={`mt-3 text-sm [overflow-wrap:anywhere] ${hintClass ?? "text-slate-500 dark:text-slate-400"}`}>{hint}</div>}
    </>);
  const cls = "card @container group block min-w-0 p-4 transition-transform duration-200 hover:-translate-y-0.5 sm:p-5";
  return href ? <Link to={href} className={cls}>{body}</Link> : <div className={cls}>{body}</div>;
}

const BADGES = {
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30",
  red: "bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/30",
  amber: "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30",
  sky: "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-500/30",
  indigo: "bg-brand-50 text-brand-700 ring-brand-200 dark:bg-brand-500/10 dark:text-brand-300 dark:ring-brand-500/30",
  gray: "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
} as const;
export type BadgeTone = keyof typeof BADGES;

export function Badge({ tone = "gray", children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${BADGES[tone]}`}>{children}</span>;
}

export function Tabs<K extends string>({ tabs, value, onChange, end }: { tabs: { key: K; label: string; count?: number }[]; value: K; onChange: (k: K) => void; end?: ReactNode }) {
  const { num } = useI18n();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 px-3 py-2.5 dark:border-white/[.07]">
      <div className="flex gap-1 overflow-x-auto rounded-xl bg-slate-100/80 p-1 dark:bg-white/5" role="tablist">
        {tabs.map((tab) => {
          const active = tab.key === value;
          return (
            <button
              key={tab.key}
              role="tab"
              aria-selected={active}
              onClick={() => onChange(tab.key)}
              className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors ${
                active ? "bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white" : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              {tab.label}
              {tab.count !== undefined && (
                <span className={`rounded-full px-2 py-0.5 text-xs ${active ? "bg-slate-900 text-white dark:bg-cloud dark:text-brand-900" : "bg-white/70 text-slate-600 dark:bg-white/10 dark:text-slate-400"}`}>
                  {num(tab.count)}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {end && <div className="py-2">{end}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    document.addEventListener("keydown", onKey);
    const first = ref.current?.querySelector<HTMLElement>("input, select, textarea, button");
    first?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  // The phone's back button (or the browser's) closes the dialog instead of leaving the page.
  useEffect(() => {
    if (!open) return;
    const id = Math.random().toString(36).slice(2);
    history.pushState({ ...(history.state ?? {}), ccModal: id }, "");
    let popped = false;
    const onPop = () => {
      if (history.state?.ccModal === id) return; // a dialog opened on top of this one closed
      popped = true;
      close.current();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      // Closed with a button: drop the history entry the dialog added.
      if (!popped && history.state?.ccModal === id) history.back();
    };
  }, [open]);
  if (!open) return null;
  // Rendered on <body> so page animations can't trap it inside the page.
  return createPortal(
    <div className="modal-in fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`flex max-h-[92svh] w-full flex-col rounded-t-2xl bg-white shadow-2xl sm:max-h-[calc(100svh-2rem)] sm:rounded-2xl dark:bg-slate-900 ${wide ? "sm:max-w-3xl" : "sm:max-w-xl"}`}>
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h2 className="min-w-0 text-lg font-semibold [overflow-wrap:anywhere]">{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className={`min-h-0 overflow-y-auto px-6 py-5 ${footer ? "" : "pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5"}`}>{children}</div>
        {footer && <div className="flex shrink-0 flex-wrap justify-end gap-2 rounded-b-2xl border-t border-slate-200 bg-slate-50 px-6 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4 dark:border-slate-800 dark:bg-slate-900/60">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Field({ label, required, children, hint, className }: { label: string; required?: boolean; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={`block ${className ?? ""}`}>
      <span className="label">
        {label}
        {required && <span className="text-red-500"> *</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function SearchInput({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <div className={`relative ${className ?? ""}`}>
      <Search size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input type="search" className="input ps-9" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="px-4 py-12 text-center text-sm text-slate-500 dark:text-slate-400">{children}</div>;
}

export function confirmDialog(message: string) {
  return window.confirm(message);
}
