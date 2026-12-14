import { useEffect, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  LayoutGrid, Users, BookOpen, CalendarCheck, Wallet, CalendarClock, Receipt, BarChart3,
  GraduationCap, Settings, LogOut, Menu, X, Languages, Moon, Sun, Loader2, CloudCheck, ShieldCheck, Library,
} from "lucide-react";
import { useDb, useUser, signOut, useAppState, dismissSyncError, usePlatform } from "../lib/store";
import { effectivePlan } from "../lib/logic";
import { PLAN_NAME } from "./Subscription";
import { useI18n } from "../lib/i18n";
import { Logo } from "./Logo";
import { canSee } from "../lib/roles";
import { InstallButton } from "./Install";

// Teaching comes first: the center exists to teach. Money and admin follow.
const NAV = [
  { section: "Teaching", items: [
    { to: "/", label: "Dashboard", icon: LayoutGrid, end: true },
    { to: "/courses", label: "Courses", icon: BookOpen },
    { to: "/material", label: "Course material", icon: Library },
    { to: "/attendance", label: "Attendance", icon: CalendarCheck },
    { to: "/students", label: "Students", icon: Users },
    { to: "/instructors", label: "Instructors", icon: GraduationCap },
  ] },
  { section: "Finance", items: [
    { to: "/payments", label: "Payments", icon: Wallet },
    { to: "/installments", label: "Installments", icon: CalendarClock },
    { to: "/expenses", label: "Expenses", icon: Receipt },
    { to: "/reports", label: "Reports", icon: BarChart3 },
  ] },
  { section: "Manage", items: [
    { to: "/settings", label: "Settings", icon: Settings },
  ] },
];

export function LangButton({ className }: { className?: string }) {
  const { lang, setLang } = useI18n();
  return (
    <button className={`btn-secondary ${className ?? ""}`} onClick={() => setLang(lang === "ar" ? "en" : "ar")} aria-label="Switch language">
      <Languages size={16} />
      <span>{lang === "ar" ? "English" : "العربية"}</span>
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

/** Cloud saving state: "Saving…" while changes are on their way, or the last error. */
function SyncStatus() {
  const { mode, saving, syncError } = useAppState();
  const { t } = useI18n();
  if (!mode) return null;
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
        : <><CloudCheck size={14} className="text-emerald-600" />{t("All changes saved")}</>}
    </span>
  );
}

export function Layout() {
  const db = useDb();
  const user = useUser();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);

  const me = user?.kind === "staff" ? db.staff.find((s) => s.id === user.staffId) : undefined;
  const pendingIp = db.paymentRequests.filter((r) => r.status === "pending").length;
  const toGrade = db.submissions.filter((s) => !s.gradedAt).length;
  const platform = usePlatform();
  const pendingSubs = platform?.requests.filter((r) => r.status === "pending").length ?? 0;

  const sidebar: ReactNode = (
    <div className="flex h-full flex-col bg-slate-900 text-slate-300">
      <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
        <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-600 text-lg font-bold text-white">{db.center.name.charAt(0)}</div>
        <div className="min-w-0">
          <div className="truncate font-semibold text-white" dir="auto">{db.center.name}</div>
          <div className="text-xs text-slate-400">ClassCollect</div>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 py-4">
        {NAV.map((g) => ({ ...g, items: g.items.filter((i) => canSee(me?.role, i.to)) })).filter((g) => g.items.length > 0).map((group) => (
          <div key={group.section} className="mb-5">
            <div className="px-3 pb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">{t(group.section)}</div>
            {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `nav-item group relative mb-0.5 flex items-center gap-3 rounded-lg px-3 py-2 text-[15px] transition-all duration-200 ${isActive ? "nav-active bg-white/10 font-medium text-white" : "hover:bg-white/5 hover:text-white"}`
                }
              >
                <item.icon size={19} strokeWidth={1.75} className="transition-transform duration-200 group-hover:scale-110" />
                {t(item.label)}
                {item.to === "/material" && toGrade > 0 && <span className="ms-auto rounded-full bg-white/15 px-2 text-xs font-semibold text-white" title={t("Answers to grade")}>{toGrade}</span>}
                {item.to === "/payments" && pendingIp > 0 && <span className="ms-auto rounded-full bg-amber-500 px-2 text-xs font-semibold text-white" title={t("InstaPay payments to check")}>{pendingIp}</span>}
              </NavLink>
            ))}
          </div>
        ))}
        {platform && (
          <div className="mb-5">
            <div className="px-3 pb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">ClassCollect</div>
            <NavLink to="/platform" className={({ isActive }) => `group relative mb-0.5 flex items-center gap-3 rounded-lg px-3 py-2 text-[15px] transition-all duration-200 ${isActive ? "nav-active bg-white/10 font-medium text-white" : "hover:bg-white/5 hover:text-white"}`}>
              <ShieldCheck size={19} strokeWidth={1.75} />
              {t("ClassCollect admin")}
              {pendingSubs > 0 && <span className="ms-auto rounded-full bg-amber-500 px-2 text-xs font-semibold text-white">{pendingSubs}</span>}
            </NavLink>
          </div>
        )}
      </nav>
      {canSee(me?.role, "/settings") && (
      <div className="border-t border-white/10 p-3">
        <NavLink to="/settings?tab=subscription" className="flex items-center justify-between rounded-lg bg-white/5 px-4 py-3 text-sm hover:bg-white/10">
          <span className="text-slate-400">{t("Current plan")}</span>
          <span className="font-semibold text-white">{t(PLAN_NAME[effectivePlan(db.center)])}</span>
        </NavLink>
      </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen lg:ps-72">
      <aside className="fixed inset-y-0 start-0 z-30 hidden w-72 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="drawer-fade absolute inset-0 bg-slate-900/60" onClick={() => setOpen(false)} />
          <div className="drawer-in absolute inset-y-0 start-0 w-72 max-w-[85vw] shadow-xl">
            {sidebar}
            <button className="absolute end-2 top-4 rounded-lg p-2 text-slate-300 hover:bg-white/10" onClick={() => setOpen(false)} aria-label="Close menu"><X size={20} /></button>
          </div>
        </div>
      )}
      <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6 dark:border-slate-800 dark:bg-slate-900/90">
        <button className="icon-btn size-9 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={20} /></button>
        <div className="lg:hidden"><Logo small /></div>
        <div className="ms-auto flex items-center gap-2 sm:gap-3">
          <SyncStatus />
          <InstallButton compact />
          <ThemeButton />
          <LangButton className="px-3" />
          {me && (
            <div className="hidden items-center gap-3 border-s border-slate-200 ps-3 sm:flex dark:border-slate-700">
              <div className="grid size-9 place-items-center rounded-full bg-brand-50 font-semibold text-brand-600 dark:bg-brand-600/20">{me.name.charAt(0)}</div>
              <div className="leading-tight">
                <div className="text-sm font-medium">{me.name}</div>
                <span className="text-xs text-brand-600 dark:text-brand-500">{t(me.role.charAt(0).toUpperCase() + me.role.slice(1))}</span>
              </div>
            </div>
          )}
          <button className="icon-btn size-9" onClick={signOut} aria-label={t("Sign out")} title={t("Sign out")}><LogOut size={18} /></button>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        <div key={loc.pathname} className="page-enter">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
