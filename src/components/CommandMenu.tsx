import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { CornerDownLeft, Search, type LucideIcon } from "lucide-react";
import { useI18n } from "../lib/i18n";

export interface CommandItem { id: string; label: string; sub?: string; to: string; icon?: LucideIcon; group: string }

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const shortcutLabel = isMac ? "⌘K" : "Ctrl K";

/** Opens the search box with Ctrl+K / ⌘K (or "/" outside text fields). */
export function useCommandShortcut(open: () => void) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable=true]");
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing)) { e.preventDefault(); open(); }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [open]);
}

/** Search box: jump to any page, or to a student or course by name. */
export function CommandMenu({ open, onClose, pages, search, hint }: {
  open: boolean; onClose: () => void; pages: CommandItem[]; search?: (q: string) => CommandItem[]; hint?: string;
}) {
  const { t } = useI18n();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const close = useRef(onClose); close.current = onClose;

  useEffect(() => {
    if (!open) return;
    setQ(""); setSel(0);
    setTimeout(() => input.current?.focus(), 0);
    // The phone's Back button closes the search instead of leaving the page.
    const id = Math.random().toString(36).slice(2);
    history.pushState({ ...history.state, ccModal: id }, "");
    let popped = false;
    const onPop = () => { popped = true; close.current(); };
    window.addEventListener("popstate", onPop);
    return () => { window.removeEventListener("popstate", onPop); if (!popped && history.state?.ccModal === id) history.back(); };
  }, [open]);

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const p = needle ? pages.filter((x) => x.label.toLowerCase().includes(needle)) : pages;
    const more = needle && search ? search(needle).slice(0, 8) : [];
    return [...p, ...more];
  }, [q, pages, search]);
  useEffect(() => setSel(0), [q]);

  if (!open) return null;
  const go = (it?: CommandItem) => {
    if (!it) return;
    onClose();
    setTimeout(() => nav(it.to), 0);
  };
  let lastGroup = "";
  return createPortal(
    <div className="modal-in fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 p-3 pt-[12svh] backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={t("Search")} className="glass w-full max-w-xl overflow-hidden rounded-2xl bg-white/90 dark:bg-slate-900/90" data-testid="command-menu">
        <div className="flex items-center gap-3 border-b border-slate-200/70 px-4 dark:border-white/10">
          <Search size={18} className="shrink-0 text-slate-400" />
          <input ref={input} autoFocus value={q} onChange={(e) => setQ(e.target.value)} dir="auto"
            placeholder={t(hint ?? (search ? "Search pages, students and courses…" : "Search pages…"))}
            className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-slate-400"
            aria-label={t("Search")} role="combobox" aria-expanded="true" aria-controls="cmd-list"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
              else if (e.key === "Enter") { e.preventDefault(); go(items[sel]); }
              else if (e.key === "Escape") { e.preventDefault(); onClose(); }
            }} />
          <kbd className="hidden rounded-md border border-slate-200 px-1.5 py-0.5 text-[11px] text-slate-500 sm:block dark:border-white/10">Esc</kbd>
        </div>
        <ul id="cmd-list" role="listbox" className="max-h-[55svh] overflow-y-auto p-2">
          {items.length === 0 && <li className="px-3 py-8 text-center text-sm text-slate-500">{t("Nothing found")}</li>}
          {items.map((it, i) => {
            const head = it.group !== lastGroup ? (lastGroup = it.group) : null;
            const Icon = it.icon;
            return (
              <li key={it.id} role="presentation">
                {head && <div className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{t(head)}</div>}
                <button role="option" aria-selected={i === sel} onMouseEnter={() => setSel(i)} onClick={() => go(it)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start ${i === sel ? "bg-slate-900 text-white dark:bg-white/10" : ""}`}>
                  <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${i === sel ? "bg-white/10" : "bg-slate-100 text-slate-600 dark:bg-white/5 dark:text-slate-300"}`}>
                    {Icon ? <Icon size={16} /> : <span className="text-sm font-semibold">{it.label.charAt(0)}</span>}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium" dir="auto">{it.label}</span>
                    {it.sub && <span className={`block truncate text-xs ${i === sel ? "text-slate-300" : "text-slate-500"}`} dir="auto">{it.sub}</span>}
                  </span>
                  {i === sel && <CornerDownLeft size={15} className="shrink-0 opacity-70 rtl:-scale-x-100" />}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
