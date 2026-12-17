import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Users, Wallet, AlertCircle, Plus, ArrowDownRight, ArrowUpRight, CalendarCheck, CalendarDays, ClipboardList } from "lucide-react";
import { useAppState, useDb } from "../lib/store";
import { roleOf } from "../lib/roles";
import { ShieldAlert } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { addDays, addMonths, fromISO, monthKey, today } from "../lib/dates";
import { allInstallments, answersToGrade, attendanceRateSince, effectivePlan, enrollmentInfo, PLANS, round2, upcomingClasses } from "../lib/logic";
import { PLAN_NAME } from "../components/Subscription";
import { Hero, HeroPanel, greeting, StatCard, Badge } from "../components/ui";
import { useUser } from "../lib/store";
import { BarChart } from "../components/bits";
import { PaymentDialog, StudentDialog, METHOD_LABEL } from "../components/dialogs";
import { KIND_ICON, KIND_TONE } from "../components/Materials";
import { byId } from "../lib/lookup";

export default function Dashboard() {
  const db = useDb();
  const { t, money, num, date, time, weekday } = useI18n();
  const [addOpen, setAddOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const T = today();
  const user = useUser();
  const me = user?.kind === "staff" ? byId(db.staff, user.staffId) : undefined;
  const { mode } = useAppState();
  const role = roleOf(db, user);
  const lastBackup = db.center.lastBackupAt;
  const needBackup = mode === "cloud" && (role === "owner" || role === "admin") && db.students.length > 0
    && (!lastBackup || Date.now() - new Date(lastBackup).getTime() > 7 * 86400000);

  const stats = useMemo(() => {
    const active = db.students.filter((s) => s.status === "active").length;
    const runningGroups = db.groups.filter((g) => g.startDate <= T && g.endDate >= T);
    const activeCourses = new Set(runningGroups.map((g) => g.courseId)).size;
    const thisMonth = monthKey(T);
    const lastMonth = monthKey(addMonths(T, -1));
    const sumMonth = (m: string) => round2(db.payments.filter((p) => monthKey(p.date) === m).reduce((s, p) => s + p.amount, 0));
    const collected = sumMonth(thisMonth);
    const prev = sumMonth(lastMonth);
    const outstanding = round2(
      db.enrollments.filter((e) => e.status !== "withdrawn").reduce((s, e) => s + enrollmentInfo(db, e).balance, 0),
    );
    const overdue = allInstallments(db).filter((i) => i.status === "overdue");
    return {
      active, activeCourses, groups: runningGroups.length, collected,
      change: prev ? ((collected - prev) / prev) * 100 : null,
      outstanding, overdueCount: overdue.length, overdueSum: round2(overdue.reduce((s, i) => s + i.remaining, 0)),
    };
  }, [db, T]);

  const chart = useMemo(() => {
    return Array.from({ length: 12 }, (_, k) => {
      const m = monthKey(addMonths(T.slice(0, 8) + "01", k - 11));
      const value = db.payments.filter((p) => monthKey(p.date) === m).reduce((s, p) => s + p.amount, 0);
      return { label: date(m + "-01", { month: "short" }), value: round2(value) };
    });
  }, [db.payments, T, date]);

  const upcoming = useMemo(() => upcomingClasses(db, T, 7), [db, T]);
  const classesToday = useMemo(() => upcomingClasses(db, T, 1, undefined, 100).length, [db, T]);
  const attendance30 = useMemo(() => attendanceRateSince(db, addDays(T, -30)), [db, T]);
  const toGrade = answersToGrade(db);
  const dueThisWeek = db.materials.filter((m) => m.kind === "assignment" && m.dueDate && m.dueDate >= T && m.dueDate <= addDays(T, 7)).length;
  const latest = useMemo(() => [...db.materials].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5), [db.materials]);

  const recent = useMemo(
    () => [...db.payments].sort((a, b) => b.date.localeCompare(a.date) || b.receiptNo - a.receiptNo).slice(0, 6).map((p) => {
      const e = byId(db.enrollments, p.enrollmentId)!;
      return { p, s: byId(db.students, e.studentId)!, info: enrollmentInfo(db, e) };
    }),
    [db],
  );

  const plan = effectivePlan(db.center);
  const limit = PLANS[plan].maxStudents;

  return (
    <>
      <Hero
        eyebrow={<>{t("Dashboard")} · {date(T, { weekday: "long", day: "numeric", month: "long" })}</>}
        title={greeting(t, (me?.name ?? db.center.name).split(" ")[0])}
        subtitle={t("Overview of {name}", { name: db.center.name })}
        actions={<>
          <Link to="/attendance" className="btn-cloud"><CalendarCheck size={16} />{t("Take attendance")}</Link>
          <button className="btn-glass" onClick={() => setAddOpen(true)}><Plus size={16} />{t("Add student")}</button>
          <button className="btn-glass" onClick={() => setPayOpen(true)}><Wallet size={16} />{t("Record payment")}</button>
        </>}
        aside={<HeroPanel label={t("Next class")}>
          {upcoming[0] ? <>
            <div className="truncate text-lg font-semibold" dir="auto">{upcoming[0].course}</div>
            <div className="truncate text-sm text-slate-300" dir="auto">{upcoming[0].group}{upcoming[0].instructor && <> · {upcoming[0].instructor}</>}</div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="rounded-full bg-cloud px-2.5 py-0.5 font-semibold text-brand-900">{upcoming[0].date === T ? t("Today") : date(upcoming[0].date, { weekday: "short", day: "numeric", month: "short" })}</span>
              <span className="text-slate-200">{time(upcoming[0].start)} – {time(upcoming[0].end)}</span>
              {upcoming[0].room && <span className="text-slate-400">· {upcoming[0].room}</span>}
            </div>
          </> : <div className="text-sm text-slate-300">{t("No classes in the next 7 days.")}</div>}
        </HeroPanel>}
      />

      {needBackup && (
        <Link to="/settings?tab=data" className="mb-4 flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200" data-testid="backup-reminder">
          <ShieldAlert size={20} className="shrink-0" />
          <span><b>{lastBackup ? t("Your last backup was {d}.", { d: date(lastBackup.slice(0, 10)) }) : t("You haven't downloaded a backup yet.")}</b> {t("Download one now so you never lose your center's data.")}</span>
        </Link>
      )}

      {/* Teaching first */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4" data-testid="teaching-stats">
        <StatCard label={t("Classes today")} value={num(classesToday)} icon={<CalendarDays size={20} />} tone="indigo"
          hint={t("{n} groups running in {c} courses", { n: num(stats.groups), c: num(stats.activeCourses) })} />
        <StatCard label={t("Active students")} value={num(stats.active)} icon={<Users size={20} />} tone="sky"
          hint={t("{n} of {max} active students on the {plan} plan", { n: num(stats.active), max: num(limit), plan: t(PLAN_NAME[plan]) })} />
        <StatCard label={t("Attendance, last 30 days")} value={attendance30 == null ? "—" : `${num(attendance30, 1)}%`} icon={<CalendarCheck size={20} />}
          tone={attendance30 == null || attendance30 >= 85 ? "green" : attendance30 >= 70 ? "amber" : "red"} hint={t("Present or late, across all classes")} />
        <StatCard label={t("Answers to grade")} value={num(toGrade)} icon={<ClipboardList size={20} />} tone={toGrade ? "amber" : "green"}
          hint={<Link to="/material" className="hover:underline">{t("{n} assignments due this week", { n: num(dueThisWeek) })}</Link>} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-5">
        <div className="card min-w-0 xl:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
            <h2 className="font-semibold">{t("Upcoming classes")}</h2>
            <Link to="/attendance" className="text-sm font-medium text-brand-600 hover:underline">{t("Attendance")}</Link>
          </div>
          {upcoming.length ? (
            <ul>
              {upcoming.map((u, i) => (
                <li key={i} className="flex items-center gap-3 border-b border-slate-100 px-5 py-3 last:border-0 dark:border-slate-800">
                  <div className="w-12 shrink-0 rounded-lg bg-slate-100 py-1 text-center dark:bg-slate-800">
                    <div className="text-[11px] font-semibold text-slate-500 uppercase">{weekday(fromISO(u.date).getDay())}</div>
                    <div className="font-bold">{num(fromISO(u.date).getDate())}</div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium" dir="auto">{u.course} · {u.group}</div>
                    <div className="truncate text-sm text-slate-500" dir="auto">{time(u.start)} – {time(u.end)}{u.room && <> · {u.room}</>}{u.instructor && <> · {u.instructor}</>}</div>
                  </div>
                  {u.date === T && <Badge tone="green">{t("Today")}</Badge>}
                </li>
              ))}
            </ul>
          ) : <p className="p-5 text-sm text-slate-500">{t("No classes in the next 7 days.")}</p>}
        </div>

        <div className="card min-w-0 xl:col-span-3" data-testid="latest-material">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
            <div>
              <h2 className="font-semibold">{t("Latest course material")}</h2>
              <p className="text-sm text-slate-500">{t("What instructors posted most recently")}</p>
            </div>
            <Link to="/material" className="text-sm font-medium text-brand-600 hover:underline">{t("View all")}</Link>
          </div>
          {latest.length ? (
            <ul>
              {latest.map((m) => {
                const c = byId(db.courses, m.courseId);
                const author = byId(db.instructors, m.instructorId)?.name;
                const answers = db.submissions.filter((x) => x.materialId === m.id).length;
                return (
                  <li key={m.id} className="flex items-center gap-3 border-b border-slate-100 px-5 py-3 last:border-0 dark:border-slate-800">
                    <div className={`grid size-9 shrink-0 place-items-center rounded-lg ${KIND_TONE[m.kind]}`}>
                      {(() => { const I = KIND_ICON[m.kind]; return <I size={17} />; })()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium" dir="auto">{m.title}</div>
                      <div className="truncate text-sm text-slate-500" dir="auto">{c?.name}{author && <> · {author}</>} · {date(m.createdAt.slice(0, 10))}</div>
                    </div>
                    {m.kind === "assignment"
                      ? <span className="max-w-[45%] text-end text-xs text-slate-500">{m.dueDate ? t("Due {d}", { d: date(m.dueDate) }) : ""}{m.dueDate ? " · " : ""}{t("{n} handed in", { n: num(answers) })}</span>
                      : m.kind === "test"
                      ? <span className="max-w-[45%] text-end text-xs text-slate-500">{t("Test")}{m.dueDate ? ` · ${date(m.dueDate)}` : ""}</span>
                      : <span className="max-w-[45%] text-end text-xs text-slate-500">{t("{n} files", { n: num(m.files.length) })}</span>}
                  </li>
                );
              })}
            </ul>
          ) : <p className="p-5 text-sm text-slate-500">{t("No course material yet. Invite your instructors (Instructors → Account) so they can post.")}</p>}
        </div>
      </div>

      {/* Then the money */}
      <h2 className="mt-10 mb-4 text-lg font-semibold">{t("Finance")}</h2>
      <div className="grid gap-4 sm:grid-cols-2" data-testid="finance-stats">
        <StatCard label={t("Collected this month")} value={money(stats.collected)} icon={<Wallet size={20} />} tone="green"
          hintClass={stats.change !== null && stats.change < 0 ? "text-red-600" : "text-emerald-700 dark:text-emerald-400"}
          hint={stats.change !== null && (
            <span className="inline-flex items-center gap-1">
              {stats.change < 0 ? <ArrowDownRight size={16} /> : <ArrowUpRight size={16} />}
              {t("{p}% vs last month", { p: (stats.change > 0 ? "+" : "") + num(stats.change) })}
            </span>
          )} />
        <StatCard label={t("Outstanding payments")} value={money(stats.outstanding)} icon={<AlertCircle size={20} />} tone="amber"
          hintClass="text-red-600"
          hint={stats.overdueCount > 0 && <Link to="/installments" className="hover:underline">{t("{n} overdue installments ({sum})", { n: num(stats.overdueCount), sum: money(stats.overdueSum) })}</Link>} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <div className="card min-w-0">
          <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800">
            <h2 className="font-semibold">{t("Monthly revenue")}</h2>
            <p className="text-sm text-slate-500">{t("Payments collected, last 12 months")}</p>
          </div>
          <div className="overflow-x-clip p-5"><BarChart data={chart} format={money} /></div>
        </div>

        <div className="card min-w-0">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
            <h2 className="font-semibold">{t("Recent transactions")}</h2>
            <Link to="/payments" className="text-sm font-medium text-brand-600 hover:underline">{t("View all")}</Link>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t("Student")}</th><th>{t("Date")}</th><th>{t("Method")}</th><th className="num">{t("Amount")}</th></tr></thead>
              <tbody>
                {recent.map(({ p, s }) => (
                  <tr key={p.id}>
                    <td><Link to={`/students/${s.id}`} className="font-medium hover:underline">{s.name}</Link> <Link to={`/receipt/${p.id}`} className="text-xs text-brand-600 hover:underline">#{p.receiptNo}</Link></td>
                    <td className="whitespace-nowrap">{date(p.date)}</td>
                    <td>{t(METHOD_LABEL[p.method])}</td>
                    <td className="num font-semibold text-emerald-700 dark:text-emerald-400">{money(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {addOpen && <StudentDialog open onClose={() => setAddOpen(false)} />}
      {payOpen && <PaymentDialog open onClose={() => setPayOpen(false)} />}
    </>
  );
}
