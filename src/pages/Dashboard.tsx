import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Users, BookOpen, Wallet, AlertCircle, Plus, ArrowDownRight, ArrowUpRight } from "lucide-react";
import { useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { addDays, addMonths, fromISO, monthKey, today } from "../lib/dates";
import { allInstallments, effectivePlan, enrollmentInfo, PLANS, round2 } from "../lib/logic";
import { PLAN_NAME } from "../components/Subscription";
import { PageHeader, StatCard, Badge } from "../components/ui";
import { BarChart } from "../components/bits";
import { PaymentDialog, StudentDialog, METHOD_LABEL } from "../components/dialogs";

export default function Dashboard() {
  const db = useDb();
  const { t, money, num, date, time, weekday } = useI18n();
  const [addOpen, setAddOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const T = today();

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

  const upcoming = useMemo(() => {
    const out: { d: string; time: string; end: string; course: string; group: string; room: string; instructor: string }[] = [];
    for (let k = 0; k < 7 && out.length < 6; k++) {
      const d = addDays(T, k);
      const dow = fromISO(d).getDay();
      const todays = db.groups
        .filter((g) => g.startDate <= d && g.endDate >= d)
        .flatMap((g) => g.schedule.filter((s) => s.day === dow).map((s) => ({ g, s })))
        .sort((a, b) => a.s.start.localeCompare(b.s.start));
      for (const { g, s } of todays) {
        out.push({
          d, time: s.start, end: s.end,
          course: db.courses.find((c) => c.id === g.courseId)?.name ?? "",
          group: g.name, room: g.room,
          instructor: db.instructors.find((i) => i.id === g.instructorId)?.name ?? "",
        });
      }
    }
    return out.slice(0, 6);
  }, [db, T]);

  const recent = useMemo(
    () => [...db.payments].sort((a, b) => b.date.localeCompare(a.date) || b.receiptNo - a.receiptNo).slice(0, 6).map((p) => {
      const e = db.enrollments.find((x) => x.id === p.enrollmentId)!;
      return { p, s: db.students.find((s) => s.id === e.studentId)!, info: enrollmentInfo(db, e) };
    }),
    [db],
  );

  const plan = effectivePlan(db.center);
  const limit = PLANS[plan].maxStudents;

  return (
    <>
      <PageHeader
        title={t("Dashboard")}
        subtitle={t("Overview of {name}", { name: db.center.name })}
        actions={<>
          <button className="btn-secondary" onClick={() => setAddOpen(true)}><Plus size={16} />{t("Add student")}</button>
          <button className="btn-primary" onClick={() => setPayOpen(true)}><Wallet size={16} />{t("Record payment")}</button>
        </>}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t("Active students")} value={num(stats.active)} icon={<Users size={20} />} tone="indigo"
          hint={t("{n} of {max} active students on the {plan} plan", { n: num(stats.active), max: num(limit), plan: t(PLAN_NAME[plan]) })} />
        <StatCard label={t("Active courses")} value={num(stats.activeCourses)} icon={<BookOpen size={20} />} tone="sky" hint={t("{n} groups running", { n: num(stats.groups) })} />
        <StatCard label={t("Collected this month")} value={money(stats.collected)} icon={<Wallet size={20} />} tone="green"
          hintClass={stats.change !== null && stats.change < 0 ? "text-red-600" : "text-emerald-600"}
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

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <div className="card xl:col-span-2">
          <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800">
            <h2 className="font-semibold">{t("Monthly revenue")}</h2>
            <p className="text-sm text-slate-500">{t("Payments collected, last 12 months")}</p>
          </div>
          <div className="p-5"><BarChart data={chart} format={money} /></div>
        </div>

        <div className="card">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
            <h2 className="font-semibold">{t("Upcoming classes")}</h2>
            <Link to="/attendance" className="text-sm font-medium text-brand-600 hover:underline">{t("Attendance")}</Link>
          </div>
          {upcoming.length ? (
            <ul>
              {upcoming.map((u, i) => (
                <li key={i} className="flex items-center gap-3 border-b border-slate-100 px-5 py-3 last:border-0 dark:border-slate-800">
                  <div className="w-12 shrink-0 rounded-lg bg-slate-100 py-1 text-center dark:bg-slate-800">
                    <div className="text-[11px] font-semibold text-slate-500 uppercase">{weekday(fromISO(u.d).getDay())}</div>
                    <div className="font-bold">{num(fromISO(u.d).getDate())}</div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium" dir="auto">{u.course} · {u.group}</div>
                    <div className="truncate text-sm text-slate-500" dir="auto">{time(u.time)} – {time(u.end)} · {u.room} · {u.instructor}</div>
                  </div>
                  {u.d === T && <Badge tone="green">{t("Today")}</Badge>}
                </li>
              ))}
            </ul>
          ) : <p className="p-5 text-sm text-slate-500">{t("No classes in the next 7 days.")}</p>}
        </div>
      </div>

      <div className="card mt-6">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <h2 className="font-semibold">{t("Recent transactions")}</h2>
          <Link to="/payments" className="text-sm font-medium text-brand-600 hover:underline">{t("View all")}</Link>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t("Receipt")}</th><th>{t("Student")}</th><th>{t("Course")}</th><th>{t("Date")}</th><th>{t("Method")}</th><th className="num">{t("Amount")}</th></tr></thead>
            <tbody>
              {recent.map(({ p, s, info }) => (
                <tr key={p.id}>
                  <td><Link to={`/receipt/${p.id}`} className="text-brand-600 hover:underline">#{p.receiptNo}</Link></td>
                  <td><Link to={`/students/${s.id}`} className="font-medium hover:underline">{s.name}</Link></td>
                  <td className="text-slate-600 dark:text-slate-400">{info.courseName}</td>
                  <td className="whitespace-nowrap">{date(p.date)}</td>
                  <td>{t(METHOD_LABEL[p.method])}</td>
                  <td className="num font-semibold text-emerald-600">{money(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {addOpen && <StudentDialog open onClose={() => setAddOpen(false)} />}
      {payOpen && <PaymentDialog open onClose={() => setPayOpen(false)} />}
    </>
  );
}
