import { LegalLinks } from "../pages/Legal";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { StudentLiveBanner } from "./LiveClass";
import {
  LayoutGrid, Users, BookOpen, CalendarCheck, Wallet, CalendarClock, Receipt, BarChart3,
  GraduationCap, CalendarRange, Settings, LogOut, Menu, X, Languages, Moon, Sun, Loader2, CloudCheck, ShieldCheck, WifiOff, Library, Search, MessageCircle, Bot, type LucideIcon,
} from "lucide-react";
import { useDb, useUser, signOut, useAppState, dismissSyncError, usePlatform } from "../lib/store";
import { effectivePlan } from "../lib/logic";
import { PLAN_NAME } from "./Subscription";
import { useI18n } from "../lib/i18n";
import { Logo } from "./Logo";
import { canSee } from "../lib/roles";
import { paymentReminders } from "../lib/reminders";
import { InstallButton } from "./Install";
import { CommandMenu, shortcutLabel, useCommandShortcut, type CommandItem } from "./CommandMenu";
import { byId } from "../lib/lookup";
import { useWhatsApp, waWaiting } from "../lib/whatsapp";

// Teaching comes first: the center exists to teach. Money and admin follow.
const NAV = [
  { section: "Teaching", items: [
    { to: "/", label: "Dashboard", icon: LayoutGrid, end: true },
    { to: "/courses", label: "Courses", icon: BookOpen },
    { to: "/material", label: "Course material", icon: Library },
    { to: "/timetable", label: "Timetable", icon: CalendarRange },
    { to: "/attendance", label: "Attendance", icon: CalendarCheck },
    { to: "/students", label: "Students", icon: Users },
    { to: "/instructors", label: "Instructors", icon: GraduationCap },
  ] },
  { section: "Finance", items: [
    { to: "/payments", label: "Payments", icon: Wallet },
    { to: "/installments", label: "Installments", icon: CalendarClock },
    { to: "/reminders", label: "Reminders", icon: MessageCircle },
    { to: "/expenses", label: "Expenses", icon: Receipt },
    { to: "/reports", label: "Reports", icon: BarChart3 },
  ] },
  { section: "Manage", items: [
    { to: "/whatsapp", label: "WhatsApp assistant", icon: Bot },
    { to: "/settings", label: "Settings", icon: Settings },
  ] },
];

export function LangButton({ className, compact }: { className?: string; compact?: boolean }) {
  const { lang, setLang } = useI18n();
  return (
    // The button's name is the language it switches to, in that language.
    <button className={`btn-secondary min-w-11 ${className ?? ""}`} onClick={() => setLang(lang === "ar" ? "en" : "ar")} title={lang === "ar" ? "English" : "العربية"}>
      <Languages size={16} aria-hidden="true" />
      <span className={compact ? "max-sm:sr-only" : ""} lang={lang === "ar" ? "en" : "ar"}>{lang === "ar" ? "English" : "العربية"}</span>
    </button>
  );
}

export function ThemeButton() {
  const { dark, setDark, t } = useI18n();
  return (
    <button className="icon-btn size-9" onClick={() => setDark(!dark)} aria-label={t(dark ? "Light mode" : "Dark mode")} title={t(dark ? "Light mode" : "Dark mode")}>
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

/** Whether the device says it's online. */
export function useOnline() {
  const [on, setOn] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false);
    window.addEventListener("online", up); window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);
  return on;
}

/** Cloud saving state: "Saving…" while changes are on their way, or the last error. */
function SyncStatus() {
  const { mode, saving, syncError, offline } = useAppState();
  const { t } = useI18n();
  const online = useOnline();
  if (!mode) return null;
  if (mode === "cloud" && (offline || !online)) {
    return (
      <span role="status" className="flex max-w-[11rem] items-center gap-1.5 truncate rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 sm:max-w-md dark:bg-amber-500/10 dark:text-amber-200"
        title={t("You're offline. Your changes are kept and saved when the connection is back.")} data-testid="offline">
        <WifiOff size={14} className="shrink-0" />
        <span className="truncate">{saving > 0 ? t("Offline · {n} waiting to save", { n: saving }) : t("Offline")}</span>
      </span>
    );
  }
  if (syncError) {
    return (
      <button role="alert" onClick={dismissSyncError} title={t("Dismiss")}
        className="max-w-[16rem] truncate rounded-lg bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 sm:max-w-md dark:bg-red-500/10 dark:text-red-300">
        {t(syncError)}
      </button>
    );
  }
  if (mode !== "cloud") return null;
  return (
    <span className="hidden items-center gap-1.5 text-xs text-slate-500 sm:flex" aria-live="polite">
      {saving > 0
        ? <><Loader2 size={14} className="animate-spin" />{t("Saving…")}</>
        : <><CloudCheck size={14} className="text-emerald-700 dark:text-emerald-400" />{t("All changes saved")}</>}
    </span>
  );
}

export interface NavItem { to: string; label: string; icon: LucideIcon; end?: boolean; badge?: ReactNode; /** Shorter label for the phone tab bar. */ short?: string }
export interface NavGroup { section: string; items: NavItem[] }

/**
 * The app frame: a floating midnight-navy side menu, a frosted top bar with search (Ctrl+K),
 * and on phones a bottom tab bar with a "More" drawer. Staff and instructors pass their own menu.
 */
export function Shell({ title, subtitle, groups, footer, person, tabs, search, searchHint }: {
  title: string; subtitle: string; groups: NavGroup[]; footer?: ReactNode;
  person?: { name: string; sub: string };
  /** Paths shown in the phone tab bar (up to 4); the rest live under "More". */
  tabs?: string[];
  search?: (q: string) => CommandItem[];
  searchHint?: string;
}) {
  const { t } = useI18n();
  const user = useUser();
  const [open, setOpen] = useState(false);
  const [cmd, setCmd] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  const openCmd = useCallback(() => setCmd(true), []);
  useCommandShortcut(openCmd);

  const visible = groups.filter((g) => g.items.length > 0);
  const all = visible.flatMap((g) => g.items);
  const tabItems = (tabs ? tabs.map((to) => all.find((i) => i.to === to)).filter((i): i is NavItem => !!i) : all).slice(0, 4);
  const pages: CommandItem[] = visible.flatMap((g) => g.items.map((i) => ({ id: "page:" + i.to, label: t(i.label), to: i.to, icon: i.icon, group: g.section })));

  const sidebar = (floating: boolean): ReactNode => (
    <div className={`relative isolate flex h-full flex-col overflow-hidden bg-slate-900 text-slate-300 ${floating ? "rounded-3xl shadow-2xl shadow-slate-900/25 ring-1 ring-white/5" : ""}`}>
      <div aria-hidden className="pointer-events-none absolute -top-24 -end-24 -z-10 size-72 rounded-full bg-[radial-gradient(closest-side,oklch(62%_0.11_255/.35),oklch(62%_0.11_255/.15)_50%,transparent)]" />
      <div className="flex items-center gap-3 px-5 pt-5 pb-4">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-cloud text-lg font-bold text-brand-900 shadow-lg shadow-black/20">{title.charAt(0)}</div>
        <div className="min-w-0">
          <div className="truncate font-semibold text-white" dir="auto">{title}</div>
          <div className="text-xs text-slate-400">{subtitle}</div>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {visible.map((group) => (
          <div key={group.section} className="mt-3">
            <div className="px-3 pb-1.5 text-[11px] font-semibold tracking-[.12em] text-slate-400 uppercase">{t(group.section)}</div>
            {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `nav-item group relative mb-0.5 flex items-center gap-3 rounded-xl px-3 py-2 text-[15px] transition-colors duration-200 ${isActive ? "nav-active bg-cloud font-semibold text-brand-900 shadow-lg shadow-black/20" : "hover:bg-white/[.06] hover:text-white"}`
                }
              >
                <item.icon size={19} strokeWidth={1.75} className="transition-transform duration-200 group-hover:scale-110" />
                {t(item.label)}
                {item.badge}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      {footer && <div className="p-3">{footer}</div>}
      <LegalLinks className="px-5 pb-4 text-slate-400 [&_a:hover]:text-white" />
    </div>
  );

  return (
    <div className="min-h-svh lg:ps-[18rem]">
      <aside className="fixed inset-y-3 start-3 z-30 hidden w-[16.5rem] lg:block">{sidebar(true)}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="drawer-fade absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <div className="drawer-in absolute inset-y-0 start-0 w-72 max-w-[85vw] shadow-xl">
            {sidebar(false)}
            <button className="absolute end-2 top-4 rounded-lg p-2 text-slate-300 hover:bg-white/10" onClick={() => setOpen(false)} aria-label="Close menu"><X size={20} /></button>
          </div>
        </div>
      )}
      <header className="sticky top-0 z-20 px-3 pt-3 sm:px-4 lg:px-6">
        <div className="glass flex h-14 items-center gap-2 rounded-2xl px-2 sm:gap-3 sm:px-3">
          <div className="min-w-0 ps-1 lg:hidden"><Logo small /></div>
          <button onClick={openCmd} data-testid="open-search"
            className="hidden h-10 min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200/80 bg-white/60 px-3 text-sm text-slate-500 transition-colors hover:border-slate-300 hover:bg-white sm:flex sm:max-w-sm dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10">
            <Search size={16} className="shrink-0" /><span className="truncate">{t(searchHint ?? (search ? "Search pages, students and courses…" : "Search pages…"))}</span>
            <kbd className="ms-auto rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-medium dark:border-white/10 dark:bg-transparent">{shortcutLabel}</kbd>
          </button>
          <div className="ms-auto flex shrink-0 items-center gap-1 sm:gap-2">
            <SyncStatus />
            <button className="icon-btn size-9 sm:hidden" onClick={openCmd} aria-label={t("Search")}><Search size={18} /></button>
            <InstallButton compact />
            <ThemeButton />
            <LangButton className="px-3" compact />
            {person && (
              <NavLink to="/settings?tab=account" title={t("My account")} className="hidden items-center gap-2.5 rounded-xl border-s border-slate-200 ps-3 pe-2 py-1 hover:bg-slate-100 sm:flex dark:border-white/10 dark:hover:bg-white/5">
                <div className="grid size-9 place-items-center rounded-full bg-slate-900 font-semibold text-white dark:bg-cloud dark:text-brand-900">{person.name.charAt(0)}</div>
                <div className="leading-tight">
                  <div className="text-sm font-medium">{person.name}</div>
                  <span className="text-xs text-slate-500 dark:text-slate-400">{person.sub}</span>
                </div>
              </NavLink>
            )}
            <button className="icon-btn size-9" onClick={signOut} aria-label={t("Sign out")} title={t("Sign out")}><LogOut size={18} /></button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 pt-6 pb-[calc(7.5rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-8 lg:px-10 lg:pb-10">
        {user?.kind === "student" && <StudentLiveBanner />}
        <div key={loc.pathname} className="page-enter">
          <Outlet />
        </div>
      </main>
      {/* Phone tab bar */}
      <nav aria-label={t("Main")} className="fixed inset-x-3 bottom-3 z-30 lg:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="glass flex items-stretch justify-around rounded-2xl px-1 py-1.5">
          {tabItems.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end}
              className={({ isActive }) => `relative flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-medium ${isActive ? "tab-active text-slate-900 dark:text-white" : "text-slate-500 dark:text-slate-400"}`}>
              {({ isActive }) => <>
                <span className={`tab-pill grid h-7 w-12 place-items-center rounded-full ${isActive ? "bg-slate-900 text-white dark:bg-cloud dark:text-brand-900" : ""}`}><item.icon size={18} strokeWidth={isActive ? 2.1 : 1.75} /></span>
                <span className="max-w-full truncate">{t(item.short ?? item.label)}</span>
                {item.badge && <span className="absolute top-0 end-[calc(50%-1.6rem)] size-2.5 rounded-full bg-amber-500 ring-2 ring-white dark:ring-slate-900" />}
              </>}
            </NavLink>
          ))}
          <button onClick={() => setOpen(true)} aria-label="Open menu"
            className="flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span className="grid h-7 w-12 place-items-center rounded-full"><Menu size={18} /></span>
            <span>{t("More")}</span>
          </button>
        </div>
      </nav>
      <CommandMenu open={cmd} onClose={() => setCmd(false)} pages={pages} search={search} hint={searchHint} />
    </div>
  );
}

const countBadge = (n: number, title: string, amber?: boolean) => n > 0
  ? <span className={`nav-badge ms-auto rounded-full px-2 text-xs font-semibold ${amber ? "bg-amber-400 text-amber-950" : "bg-white/15 text-white"}`} title={title}>{n}</span>
  : undefined;

export function Layout() {
  const db = useDb();
  const user = useUser();
  const { t } = useI18n();
  const me = user?.kind === "staff" ? byId(db.staff, user.staffId) : undefined;
  const pendingIp = db.paymentRequests.filter((r) => r.status === "pending").length;
  const toGrade = db.submissions.filter((s) => !s.gradedAt).length;
  const platform = usePlatform();
  // Only centers whose WhatsApp number is connected have this page.
  const wa = useWhatsApp(canSee(me?.role, "/whatsapp"));
  // Overdue installments nobody has sent a reminder for today.
  const toRemind = useMemo(() => {
    const day = new Date().toISOString().slice(0, 10);
    const fmt = { money: String, date: String, time: String, t: (s: string) => s };
    return paymentReminders(db, 0, fmt).overdue.filter((i) => !i.last || i.last.at.slice(0, 10) !== day).length;
  }, [db]);
  const pendingSubs = platform?.requests.filter((r) => r.status === "pending").length ?? 0;

  const groups: NavGroup[] = NAV.map((g) => ({
    section: g.section,
    items: g.items.filter((i) => canSee(me?.role, i.to) && (i.to !== "/whatsapp" || wa)).map((i) => ({
      ...i,
      badge: i.to === "/material" ? countBadge(toGrade, t("Answers to grade"))
        : i.to === "/payments" ? countBadge(pendingIp, t("InstaPay payments to check"), true)
        : i.to === "/whatsapp" && wa ? countBadge(waWaiting(wa), t("Waiting for your team"), true)
        : i.to === "/reminders" ? countBadge(toRemind, t("Overdue to remind"), true) : undefined,
    })),
  }));
  if (platform) groups.push({ section: "ClassCollect", items: [{ to: "/platform", label: "ClassCollect admin", icon: ShieldCheck, badge: countBadge(pendingSubs, "", true) }] });

  return (
    <Shell title={db.center.name} subtitle="ClassCollect" groups={groups}
      tabs={["/", "/students", "/attendance", "/payments"]}
      search={(q) => [
        ...db.students.filter((s) => s.name.toLowerCase().includes(q) || s.phone.includes(q)).slice(0, 6)
          .map((s) => ({ id: "s:" + s.id, label: s.name, sub: s.phone, to: `/students/${s.id}`, icon: Users, group: "Students" })),
        ...db.courses.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 4)
          .map((c) => ({ id: "c:" + c.id, label: c.name, sub: t("{n} groups", { n: db.groups.filter((g) => g.courseId === c.id).length }), to: `/courses/${c.id}`, icon: BookOpen, group: "Courses" })),
      ]}
      person={me && { name: me.name, sub: t(me.role.charAt(0).toUpperCase() + me.role.slice(1)) }}
      footer={(me?.role === "owner" || me?.role === "admin") && (
        <NavLink to="/settings?tab=subscription" className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[.04] px-4 py-3 text-sm hover:bg-white/[.08]">
          <span className="text-slate-400">{t("Current plan")}</span>
          <span className="font-semibold text-white">{t(PLAN_NAME[effectivePlan(db.center)])}</span>
        </NavLink>
      )} />
  );
}
