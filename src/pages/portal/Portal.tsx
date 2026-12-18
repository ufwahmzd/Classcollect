import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import {
  Wallet, Smartphone, CalendarClock, CalendarCheck, User, MapPin, CalendarDays, Download, BookOpen, ClipboardList, ArrowRight,
  LayoutGrid, Library, CalendarRange, FileBarChart, Settings,
} from "lucide-react";
import { useDb, useUser } from "../../lib/store";
import { useI18n } from "../../lib/i18n";
import { assignmentsToDo, attendanceFor, installmentsForEnrollment, materialAccess, materialsForGroup, studentEnrollments, studentTotals, upcomingClasses } from "../../lib/logic";
import { addDays, fromISO, today } from "../../lib/dates";
import { StatCard, Badge, Empty, Hero, HeroPanel, PageHeader, greeting } from "../../components/ui";
import { CheckInButton, useCheckInFromLink } from "../../components/QrAttendance";
import { ScheduleChips, InstallmentBadge, ActiveBadge } from "../../components/bits";
import { Shell, type NavGroup } from "../../components/Layout";
import { METHOD_LABEL } from "../../components/dialogs";
import { MyInstaPayPayments, PayWithInstaPay, payableEnrollments } from "../../components/InstaPay";
import { StudentClassroom } from "../../components/Materials";
import { ReportList } from "../../components/Reports";
import { Timetable, timetableFor } from "../../components/Timetable";
import { byId } from "../../lib/lookup";

/** Everything the student's pages share, worked out once per render. */
function usePortal() {
  const db = useDb();
  const user = useUser();
  const s = user?.kind === "student" ? byId(db.students, user.studentId) : undefined;
  return useMemo(() => {
    if (!s) return null;
    const enrolls = studentEnrollments(db, s.id).filter((e) => e.enrollment.status !== "withdrawn");
    const ids = enrolls.map((e) => e.enrollment.id);
    const insts = enrolls.flatMap((e) => installmentsForEnrollment(db, e.enrollment.id).map((i) => ({ ...i, info: e }))).sort((a, b) => a.installment.dueDate.localeCompare(b.installment.dueDate));
    const instapayOn = !!db.center.instapay?.enabled && !!db.center.instapay.address;
    const T = today();
    const openPosts = enrolls.flatMap((e) => (materialAccess(db, e.enrollment).open ? materialsForGroup(db, e.enrollment.groupId) : []));
    const myRequests = db.paymentRequests.filter((r) => r.studentId === s.id);
    return {
      db, s, T, enrolls, insts, openPosts,
      totals: studentTotals(db, s.id),
      att: attendanceFor(db, s.id),
      payments: db.payments.filter((p) => ids.includes(p.enrollmentId)).sort((a, b) => b.date.localeCompare(a.date)),
      next: insts.find((i) => i.remaining > 0),
      overdue: insts.some((i) => i.status === "overdue"),
      canPay: instapayOn && payableEnrollments(db, s.id).length > 0,
      waiting: myRequests.filter((r) => r.status === "pending").length,
      sessions: db.sessions.filter((x) => x.marks[s.id]).sort((a, b) => b.date.localeCompare(a.date)),
      classes: upcomingClasses(db, T, 14, enrolls.map((e) => e.enrollment.groupId), 3),
      todo: assignmentsToDo(db, s.id),
      newThisWeek: openPosts.filter((m) => m.createdAt.slice(0, 10) >= addDays(T, -7)).length,
      reports: db.reports.filter((r) => r.studentId === s.id && r.published),
    };
  }, [db, s]);
}

/** The student's frame: the same floating side menu, search and phone tab bar as staff and instructors. */
export function PortalLayout() {
  const p = usePortal();
  const { t, setLang, money } = useI18n();
  const db = useDb();
  const checkInFromLink = useCheckInFromLink();
  // First visit opens in the center's default language.
  useEffect(() => {
    if (!localStorage.getItem("classcollect.lang")) setLang(db.center.defaultLang);
  }, [db.center.defaultLang, setLang]);
  if (!p) return <Empty>{t("Student not found.")}</Empty>;

  const count = (n: number, title: string, amber?: boolean) => n > 0
    ? <span className={`nav-badge ms-auto rounded-full px-2 text-xs font-semibold ${amber ? "bg-amber-400 text-amber-950" : "bg-white/15 text-white"}`} title={title}>{n}</span>
    : undefined;
  const groups: NavGroup[] = [
    { section: "Learning", items: [
      { to: "/", label: "Home", icon: LayoutGrid, end: true },
      { to: "/material", label: "Course material", short: "Material", icon: Library, badge: count(p.todo.length, t("To hand in"), true) },
      { to: "/timetable", label: "Timetable", short: "Schedule", icon: CalendarRange },
      { to: "/courses", label: "My courses", icon: BookOpen },
    ] },
    { section: "Progress", items: [
      { to: "/attendance", label: "Attendance", icon: CalendarCheck },
      { to: "/reports", label: "Reports", icon: FileBarChart, badge: count(p.reports.length, t("Reports")) },
    ] },
    { section: "Fees", items: [
      { to: "/payments", label: "Payments", icon: Wallet, badge: count(p.waiting, t("Waiting for confirmation"), true) },
      { to: "/installments", label: "Installments", icon: CalendarClock },
    ] },
    { section: "Account", items: [
      { to: "/settings", label: "Settings", icon: Settings },
    ] },
  ];
  return (
    <>
      <Shell title={db.center.name} subtitle={t("Student portal")} groups={groups}
        person={{ name: p.s.name, sub: t("Student") }}
        searchHint="Search pages, courses and material…"
        tabs={["/", "/material", "/timetable", "/payments"]}
        search={(q) => [
          ...p.enrolls.filter((e) => e.courseName.toLowerCase().includes(q))
            .map((e) => ({ id: "c:" + e.enrollment.id, label: e.courseName, sub: e.groupName, to: "/courses", icon: BookOpen, group: "My courses" })),
          ...p.openPosts.filter((m) => m.title.toLowerCase().includes(q)).slice(0, 6)
            .map((m) => ({ id: "m:" + m.id, label: m.title, sub: byId(db.courses, m.courseId)?.name, to: "/material", icon: Library, group: "Course material" })),
        ]}
        footer={
          <NavLink to="/payments" className="block rounded-2xl border border-white/10 bg-white/[.04] px-4 py-3 text-sm hover:bg-white/[.08]">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">{t("Remaining balance")}</span>
              <span className={`font-semibold ${p.overdue ? "text-red-300" : "text-white"}`}>{money(p.totals.balance)}</span>
            </div>
            {p.overdue && <div className="mt-1 text-xs text-red-300">{t("Overdue")}</div>}
          </NavLink>
        } />
      {checkInFromLink}
    </>
  );
}

/** InstaPay call-to-action, shown on Home and Payments. */
function InstaPayBox({ onPay }: { onPay: () => void }) {
  const p = usePortal()!;
  const { t } = useI18n();
  if (!p.canPay && p.waiting === 0) return null;
  return (
    <div className="card mb-6 flex flex-wrap items-center gap-3 border-[#5b2d90]/20 bg-[#5b2d90]/5 p-4 dark:border-[#a77bd9]/30 dark:bg-[#5b2d90]/15" data-testid="instapay-box">
      <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#5b2d90] text-white"><Smartphone size={20} /></div>
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{t("Pay your fees with InstaPay")}</div>
        <div className="text-sm text-slate-600 dark:text-slate-300">
          {p.waiting > 0 ? t("{n} payment(s) waiting for the center to confirm.", { n: p.waiting }) : t("Send the money from your bank app, then tell us the reference. Your receipt appears once the center confirms.")}
        </div>
      </div>
      {p.canPay && <button className="btn w-full bg-[#5b2d90] text-white hover:bg-[#4a2376] sm:w-auto" onClick={onPay}>{t("Pay with InstaPay")}</button>}
    </div>
  );
}

/** Opens the InstaPay dialog; afterwards the student lands on Payments. */
function usePay(): [() => void, ReactNode] {
  const p = usePortal();
  const nav = useNavigate();
  const [paying, setPaying] = useState(false);
  return [() => setPaying(true), paying && p ? <PayWithInstaPay studentId={p.s.id} onClose={() => { setPaying(false); nav("/payments"); }} /> : null];
}

const Contact = () => {
  const { t } = useI18n();
  return <p className="mt-6 text-center text-sm text-slate-500">{t("For changes to your details or questions, contact your training center.")}</p>;
};

export function PortalHome() {
  const p = usePortal()!;
  const { t, money, date, num, time, weekday } = useI18n();
  const [pay, payDialog] = usePay();
  const { s, T, enrolls, totals, att, next, overdue, classes, todo, newThisWeek } = p;
  return (
    <>
      <Hero eyebrow={<>{t("Student portal")} · {date(T, { weekday: "long", day: "numeric", month: "long" })}</>}
        title={greeting(t, s.name.split(" ")[0])}
        subtitle={t("Your learning at {center}", { center: p.db.center.name })}
        actions={<>
          {enrolls.length > 0 && <CheckInButton variant="btn-cloud" />}
          <Link to="/material" className="btn-glass"><BookOpen size={16} />{t("Course material")}</Link>
        </>}
        aside={classes[0] && <HeroPanel label={t("Next class")}>
          <div className="truncate text-lg font-semibold" dir="auto">{classes[0].course}</div>
          <div className="truncate text-sm text-slate-300" dir="auto">{classes[0].group}{classes[0].instructor && <> · {classes[0].instructor}</>}</div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="rounded-full bg-cloud px-2.5 py-0.5 font-semibold text-brand-900">{classes[0].date === T ? t("Today") : date(classes[0].date, { weekday: "short", day: "numeric", month: "short" })}</span>
            <span className="text-slate-200">{time(classes[0].start)} – {time(classes[0].end)}</span>
            {classes[0].room && <span className="text-slate-400">· {classes[0].room}</span>}
          </div>
        </HeroPanel>} />

    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" data-testid="learning-stats">
      <StatCard label={t("My courses")} value={num(enrolls.length)} icon={<BookOpen size={20} />} tone="indigo"
        hint={t("{n} new posts this week", { n: num(newThisWeek) })} />
      <StatCard label={t("To hand in")} href="/material" value={num(todo.length)} icon={<ClipboardList size={20} />} tone={todo.some((x) => x.m.dueDate && x.m.dueDate < T) ? "red" : "amber"}
        hint={todo[0]?.m.dueDate ? t("Next due {d}", { d: date(todo[0].m.dueDate) }) : t("Nothing due")} />
      <StatCard label={t("Attendance")} value={att.rate == null ? "—" : `${num(att.rate, 1)}%`} icon={<CalendarCheck size={20} />} tone="sky" hint={t("Present or late, across all classes")} />
      <StatCard label={t("Remaining balance")} href="/payments" value={<span className={overdue ? "text-red-600" : ""}>{money(totals.balance)}</span>} icon={<Wallet size={20} />} tone={overdue ? "red" : "green"}
        hint={next ? (next.status === "overdue" ? <span className="text-red-600">{t("Overdue since {d}", { d: date(next.installment.dueDate) })}</span> : t("Next {a} due {d}", { a: money(next.remaining), d: date(next.installment.dueDate) })) : t("All paid")} />
    </div>


      <div className="mt-6 grid gap-6 lg:grid-cols-2" data-testid="up-next">
      <div className="card min-w-0">
        <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800"><h2 className="font-semibold">{t("Next classes")}</h2></div>
        {classes.length ? (
          <ul>
            {classes.map((u, i) => (
              <li key={i} className="flex items-center gap-3 border-b border-slate-100 px-5 py-3 last:border-0 dark:border-slate-800">
                <div className="w-12 shrink-0 rounded-lg bg-slate-100 py-1 text-center dark:bg-slate-800">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase">{weekday(fromISO(u.date).getDay())}</div>
                  <div className="font-bold">{num(fromISO(u.date).getDate())}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium" dir="auto">{u.course}</div>
                  <div className="truncate text-sm text-slate-500" dir="auto">{time(u.start)} – {time(u.end)}{u.room && <> · {u.room}</>}{u.instructor && <> · {u.instructor}</>}</div>
                </div>
                {u.date === T && <Badge tone="green">{t("Today")}</Badge>}
              </li>
            ))}
          </ul>
        ) : <p className="p-5 text-sm text-slate-500">{t("No classes in the next two weeks.")}</p>}
      </div>
      <div className="card min-w-0">
        <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800"><h2 className="font-semibold">{t("Assignments to hand in")}</h2></div>
        {todo.length ? (
          <ul>
            {todo.slice(0, 4).map(({ m, enrollment }) => {
              const late = !!m.dueDate && m.dueDate < T;
              return (
                <li key={m.id} className="flex items-center gap-3 border-b border-slate-100 px-5 py-3 last:border-0 dark:border-slate-800">
                  <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-700 dark:text-amber-400 dark:bg-amber-500/10"><ClipboardList size={17} /></div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium" dir="auto">{m.title}</div>
                    <div className={`truncate text-sm ${late ? "text-red-600" : "text-slate-500"}`}>
                      {enrolls.find((e) => e.enrollment.id === enrollment.id)?.courseName} · {m.dueDate ? (late ? `${t("Late")} · ` : "") + t(late ? "Was due {d}" : "Due {d}", { d: date(m.dueDate) }) : t("No due date")}
                    </div>
                  </div>
                  <Link to="/material" className="btn-secondary btn-sm shrink-0">{t("Open")}<ArrowRight size={14} className="rtl:rotate-180" /></Link>
                </li>
              );
            })}
          </ul>
        ) : <p className="p-5 text-sm text-slate-500">{t("You're all caught up. New assignments show up here.")}</p>}
      </div>
      </div>
      <div className="mt-6"><InstaPayBox onPay={pay} /></div>
      {payDialog}
      <Contact />
    </>
  );
}

export function PortalMaterial() {
  const p = usePortal()!;
  const { t } = useI18n();
  const [pay, payDialog] = usePay();
  return (
    <>
      <PageHeader title={t("Course material")} subtitle={t("{n} new posts this week", { n: p.newThisWeek })} />
      <div className="card"><StudentClassroom studentId={p.s.id} onPay={p.canPay ? pay : undefined} /></div>
      {payDialog}
    </>
  );
}

export function PortalTimetable() {
  const p = usePortal()!;
  const { t } = useI18n();
  const { db, s } = p;
  return (
    <>
      <PageHeader title={t("Timetable")} subtitle={t("Your classes this week")} />
      <div className="card overflow-hidden">
        <Timetable items={timetableFor(db, db.groups.filter((g) => db.enrollments.some((e) => e.studentId === s.id && e.groupId === g.id && e.status !== "withdrawn")))} />
      </div>
    </>
  );
}

export function PortalCourses() {
  const p = usePortal()!;
  const { t, money, date, num } = useI18n();
  const { db, s, enrolls } = p;
  return (
    <>
      <PageHeader title={t("My courses")} />
      <div className="card">
        <div className="grid gap-4 p-4 md:grid-cols-2">
          {enrolls.map((e) => {
            const g = byId(db.groups, e.enrollment.groupId)!;
            const ins = byId(db.instructors, g.instructorId);
            const a = attendanceFor(db, s.id, g.id);
            const pct = e.enrollment.agreedPrice ? (e.paid / e.enrollment.agreedPrice) * 100 : 100;
            return (
              <div key={e.enrollment.id} className="rounded-xl border border-slate-200 p-5 dark:border-slate-800">
                <div className="flex items-start justify-between gap-3">
                  <div><div className="text-lg font-semibold">{e.courseName}</div><div className="text-slate-500">{e.groupName}</div></div>
                  <ActiveBadge status={e.enrollment.status} />
                </div>
                <div className="mt-4 space-y-2.5 text-sm">
                  {ins && <div className="flex items-center gap-2.5"><User size={16} className="text-slate-400" />{ins.name}</div>}
                  <div className="flex items-start gap-2.5"><CalendarClock size={16} className="mt-0.5 shrink-0 text-slate-400" /><ScheduleChips schedule={g.schedule} /></div>
                  {g.room && <div className="flex items-center gap-2.5"><MapPin size={16} className="text-slate-400" />{g.room}</div>}
                  <div className="flex items-center gap-2.5"><CalendarDays size={16} className="text-slate-400" />{date(g.startDate)} – {date(g.endDate)}</div>
                </div>
                <div className="mt-4">
                  <div className="flex justify-between text-sm"><span className="text-slate-500">{t("{a} paid of {b}", { a: money(e.paid), b: money(e.enrollment.agreedPrice) })}</span>{e.balance > 0 && <b className="text-amber-700 dark:text-amber-400">{t("{b} left", { b: money(e.balance) })}</b>}</div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} /></div>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-sm dark:border-slate-800">
                  <span className="text-slate-500">{t("{n} sessions recorded", { n: num(a.total) })}</span>
                  {a.rate != null && <Badge tone={a.rate >= 85 ? "green" : a.rate >= 70 ? "amber" : "red"}>{num(a.rate, 1)}%</Badge>}
                </div>
              </div>
            );
          })}
          {!enrolls.length && <Empty>{t("You are not enrolled in any course yet.")}</Empty>}
        </div>
      </div>
    </>
  );
}

export function PortalAttendance() {
  const p = usePortal()!;
  const { t, date, num } = useI18n();
  const { db, s, sessions, att } = p;
  return (
    <>
      <PageHeader title={t("Attendance")} subtitle={att.rate == null ? undefined : t("{p} present or late", { p: `${num(att.rate, 1)}%` })} />
      <div className="card">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t("Date")}</th><th>{t("Course")}</th><th>{t("Status")}</th></tr></thead>
            <tbody>
              {sessions.map((x) => {
                const g = byId(db.groups, x.groupId);
                const c = byId(db.courses, g?.courseId);
                const m = x.marks[s.id];
                return (
                  <tr key={x.id}>
                    <td className="whitespace-nowrap">{date(x.date, { weekday: "short", day: "numeric", month: "short" })}</td>
                    <td>{c?.name}</td>
                    <td><Badge tone={m === "present" ? "green" : m === "late" ? "amber" : "red"}>{t(m === "present" ? "Present" : m === "late" ? "Late" : "Absent")}</Badge></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!sessions.length && <Empty>{t("No attendance recorded yet.")}</Empty>}
        </div>
      </div>
    </>
  );
}

export function PortalReports() {
  const p = usePortal()!;
  const { t } = useI18n();
  return (
    <>
      <PageHeader title={t("Reports")} subtitle={t("Monthly reports from your instructors")} />
      <div className="card"><ReportList reports={p.reports} /></div>
    </>
  );
}

export function PortalPayments() {
  const p = usePortal()!;
  const { t, money, date } = useI18n();
  const [pay, payDialog] = usePay();
  const { s, enrolls, payments, totals } = p;
  return (
    <>
      <PageHeader title={t("Payments")} subtitle={t("Remaining balance: {b}", { b: money(totals.balance) })} />
      <InstaPayBox onPay={pay} />
      <div className="card">
        <MyInstaPayPayments studentId={s.id} />
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t("Receipt")}</th><th>{t("Date")}</th><th>{t("Course")}</th><th>{t("Method")}</th><th className="num">{t("Amount")}</th><th /></tr></thead>
              <tbody>
                {payments.map((p) => {
                  const e = enrolls.find((x) => x.enrollment.id === p.enrollmentId);
                  return (
                    <tr key={p.id}>
                      <td>#{p.receiptNo}</td>
                      <td className="whitespace-nowrap">{date(p.date)}</td>
                      <td>{e?.courseName}</td>
                      <td>{t(METHOD_LABEL[p.method])}</td>
                      <td className="num font-semibold text-emerald-700 dark:text-emerald-400">{money(p.amount)}</td>
                      <td className="text-end"><Link to={`/receipt/${p.id}`} className="btn-secondary btn-sm"><Download size={14} />{t("Receipt")}</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!payments.length && <Empty>{t("No payments yet.")}</Empty>}
          </div>
      </div>
      {payDialog}
      <Contact />
    </>
  );
}

export function PortalInstallments() {
  const p = usePortal()!;
  const { t, money, date } = useI18n();
  const { insts } = p;
  return (
    <>
      <PageHeader title={t("Installments")} />
      <div className="card">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t("Course")}</th><th>{t("Due date")}</th><th className="num">{t("Amount")}</th><th className="num">{t("Paid")}</th><th className="num">{t("Remaining")}</th><th>{t("Status")}</th></tr></thead>
            <tbody>
              {insts.map((i) => (
                <tr key={i.installment.id}>
                  <td>{i.info.courseName}</td>
                  <td className="whitespace-nowrap">{date(i.installment.dueDate)}</td>
                  <td className="num">{money(i.installment.amount)}</td>
                  <td className="num">{money(i.paid)}</td>
                  <td className="num font-semibold">{money(i.remaining)}</td>
                  <td><InstallmentBadge status={i.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!insts.length && <Empty>{t("No installments.")}</Empty>}
        </div>
      </div>
    </>
  );
}
