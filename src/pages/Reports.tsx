import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { addMonths, monthKey, today } from "../lib/dates";
import { attendanceFor, enrollmentInfo, groupEnrollments, instructorEarnings, round2 } from "../lib/logic";
import { downloadCsv } from "../lib/csv";
import { PageHeader, Tabs } from "../components/ui";
import { BarChart } from "../components/bits";
import { METHOD_LABEL } from "../components/dialogs";
import { byId } from "../lib/lookup";

type Tab = "revenue" | "balances" | "history" | "attendance" | "courses" | "instructors";

export default function Reports() {
  const db = useDb();
  const { t, money, num, date } = useI18n();
  const [tab, setTab] = useState<Tab>("revenue");
  const T = today();

  const report = useMemo(() => {
    const months = Array.from({ length: 12 }, (_, k) => monthKey(addMonths(T.slice(0, 8) + "01", k - 11)));
    const revenue = months.map((m) => {
      const income = round2(db.payments.filter((p) => monthKey(p.date) === m).reduce((s, p) => s + p.amount, 0));
      const spent = round2(db.expenses.filter((x) => monthKey(x.date) === m).reduce((s, x) => s + x.amount, 0));
      return { m, income, spent, net: round2(income - spent), count: db.payments.filter((p) => monthKey(p.date) === m).length };
    });
    const balances = db.students
      .map((s) => {
        const es = db.enrollments.filter((e) => e.studentId === s.id && e.status !== "withdrawn").map((e) => enrollmentInfo(db, e));
        return { s, fees: round2(es.reduce((a, e) => a + e.enrollment.agreedPrice, 0)), paid: round2(es.reduce((a, e) => a + e.paid, 0)), balance: round2(es.reduce((a, e) => a + e.balance, 0)) };
      })
      .filter((x) => x.balance > 0)
      .sort((a, b) => b.balance - a.balance);
    const history = [...db.payments].sort((a, b) => b.date.localeCompare(a.date)).map((p) => {
      const e = byId(db.enrollments, p.enrollmentId)!;
      return { p, s: byId(db.students, e.studentId)!, info: enrollmentInfo(db, e) };
    });
    const attendance = db.groups.map((g) => {
      const c = byId(db.courses, g.courseId)!;
      const sessions = db.sessions.filter((s) => s.groupId === g.id);
      const marks = sessions.flatMap((s) => Object.values(s.marks));
      const ok = marks.filter((m) => m !== "absent").length;
      const low = groupEnrollments(db, g.id).filter((e) => { const r = attendanceFor(db, e.studentId, g.id).rate; return r !== null && r < 70; }).length;
      return { g, c, sessions: sessions.length, rate: marks.length ? (ok / marks.length) * 100 : null, low };
    });
    const courses = db.courses.map((c) => {
      const gs = db.groups.filter((g) => g.courseId === c.id);
      const es = gs.flatMap((g) => groupEnrollments(db, g.id));
      const expected = round2(es.reduce((s, e) => s + e.agreedPrice, 0));
      const collected = round2(es.reduce((s, e) => s + enrollmentInfo(db, e).paid, 0));
      // Each group's own instructor earns from it, as in instructorEarnings(), so the two reports agree.
      const cost = gs.reduce((sum, g) => {
        const ins = byId(db.instructors, g.instructorId);
        if (!ins) return sum;
        const ge = groupEnrollments(db, g.id);
        return sum + (ins.commissionType === "fixed" ? ge.length * ins.commissionValue
          : (ge.reduce((s, e) => s + enrollmentInfo(db, e).paid, 0) * ins.commissionValue) / 100);
      }, 0);
      return { c, groups: gs.length, students: es.length, expected, collected, cost: round2(cost), profit: round2(collected - cost) };
    });
    const instructors = db.instructors.map((i) => ({ i, ...instructorEarnings(db, i.id) }));
    return { revenue, balances, history, attendance, courses, instructors };
  }, [db, T]);

  const exportCsv = () => {
    const r = report;
    switch (tab) {
      case "revenue": return downloadCsv("monthly-revenue.csv", [t("Month"), t("Payments"), t("Collected"), t("Expenses"), t("Net profit")], r.revenue.map((x) => [x.m, x.count, x.income, x.spent, x.net]));
      case "balances": return downloadCsv("outstanding-balances.csv", [t("Student"), t("Phone"), t("Total fees"), t("Paid"), t("Balance")], r.balances.map((x) => [x.s.name, x.s.phone, x.fees, x.paid, x.balance]));
      case "history": return downloadCsv("payment-history.csv", [t("Receipt"), t("Date"), t("Student"), t("Course"), t("Group"), t("Method"), t("Amount")], r.history.map(({ p, s, info }) => [p.receiptNo, p.date, s.name, info.courseName, info.groupName, t(METHOD_LABEL[p.method]), p.amount]));
      case "attendance": return downloadCsv("attendance.csv", [t("Course"), t("Group"), t("Sessions"), t("Attendance %"), t("Students below 70%")], r.attendance.map((x) => [x.c.name, x.g.name, x.sessions, x.rate == null ? "" : x.rate.toFixed(1), x.low]));
      case "courses": return downloadCsv("course-profitability.csv", [t("Course"), t("Groups"), t("Students"), t("Expected"), t("Collected"), t("Instructor cost"), t("Profit")], r.courses.map((x) => [x.c.name, x.groups, x.students, x.expected, x.collected, x.cost, x.profit]));
      case "instructors": return downloadCsv("instructor-earnings.csv", [t("Instructor"), t("Students"), t("Earned"), t("Paid out"), t("Owed")], r.instructors.map((x) => [x.i.name, x.students, x.earned, x.paidOut, x.owed]));
    }
  };

  const tabs: { key: Tab; label: string }[] = [
    { key: "revenue", label: t("Monthly revenue") }, { key: "balances", label: t("Outstanding balances") },
    { key: "history", label: t("Payment history") }, { key: "attendance", label: t("Attendance") },
    { key: "courses", label: t("Course profitability") }, { key: "instructors", label: t("Instructor earnings") },
  ];

  return (
    <>
      <PageHeader title={t("Reports")} subtitle={t("Financial and attendance reports, each exportable to CSV")}
        actions={<button className="btn-secondary" onClick={exportCsv}><Download size={16} />{t("Export CSV")}</button>} />
      <div className="card">
        <Tabs value={tab} onChange={setTab} tabs={tabs} />
        {tab === "revenue" && (
          <>
            <div className="p-5"><BarChart data={report.revenue.map((x) => ({ label: date(x.m + "-01", { month: "short" }), value: x.income }))} format={money} /></div>
            <Table head={[t("Month"), t("Payments"), t("Collected"), t("Expenses"), t("Net profit")]} numeric={[1, 2, 3, 4]}
              rows={[...report.revenue].reverse().map((x) => [date(x.m + "-01", { month: "long", year: "numeric" }), num(x.count), money(x.income), money(x.spent), <span className={x.net < 0 ? "text-red-600" : "text-emerald-700 dark:text-emerald-400"}>{money(x.net)}</span>])} />
          </>
        )}
        {tab === "balances" && <Table head={[t("Student"), t("Phone"), t("Total fees"), t("Paid"), t("Balance")]} numeric={[2, 3, 4]}
          rows={report.balances.map((x) => [x.s.name, <span dir="ltr">{x.s.phone}</span>, money(x.fees), money(x.paid), <b>{money(x.balance)}</b>])} />}
        {tab === "history" && <Table head={[t("Receipt"), t("Date"), t("Student"), t("Course / group"), t("Method"), t("Amount")]} numeric={[5]}
          rows={report.history.slice(0, 200).map(({ p, s, info }) => [`#${p.receiptNo}`, date(p.date), s.name, `${info.courseName} — ${info.groupName}`, t(METHOD_LABEL[p.method]), money(p.amount)])} />}
        {tab === "attendance" && <Table head={[t("Course / group"), t("Sessions"), t("Attendance %"), t("Students below 70%")]} numeric={[1, 2, 3]}
          rows={report.attendance.map((x) => [`${x.c.name} — ${x.g.name}`, num(x.sessions), x.rate == null ? "—" : `${num(x.rate, 1)}%`, num(x.low)])} />}
        {tab === "courses" && <Table head={[t("Course"), t("Groups"), t("Students"), t("Expected"), t("Collected"), t("Instructor cost"), t("Profit")]} numeric={[1, 2, 3, 4, 5, 6]}
          rows={report.courses.map((x) => [x.c.name, num(x.groups), num(x.students), money(x.expected), money(x.collected), money(x.cost), <b className="text-emerald-700 dark:text-emerald-400">{money(x.profit)}</b>])} />}
        {tab === "instructors" && <Table head={[t("Instructor"), t("Students"), t("Earned"), t("Paid out"), t("Owed")]} numeric={[1, 2, 3, 4]}
          rows={report.instructors.map((x) => [x.i.name, num(x.students), money(x.earned), money(x.paidOut), <b>{money(x.owed)}</b>])} />}
      </div>
    </>
  );
}

function Table({ head, rows, numeric }: { head: string[]; rows: React.ReactNode[][]; numeric: number[] }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr>{head.map((h, i) => <th key={i} className={numeric.includes(i) ? "num" : ""}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={numeric.includes(j) ? "num" : ""}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
