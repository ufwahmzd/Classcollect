import { useDeferredValue, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, AlertTriangle, Clock, CalendarClock, Wallet, Pencil } from "lucide-react";
import { useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { addDays, today } from "../lib/dates";
import { allInstallments, enrollmentInfo, round2 } from "../lib/logic";
import { downloadCsv } from "../lib/csv";
import { PageHeader, StatCard, Tabs, Empty, SearchInput, useShowMore } from "../components/ui";
import { InstallmentBadge } from "../components/bits";
import { InstallmentPlanDialog, PaymentDialog } from "../components/dialogs";
import { byId } from "../lib/lookup";

type Tab = "overdue" | "soon" | "all";

export default function Installments() {
  const db = useDb();
  const { t, money, date, num } = useI18n();
  const [tab, setTab] = useState<Tab>("overdue");
  const [q, setQ] = useState("");
  const [plan, setPlan] = useState<{ enrollmentId?: string } | null>(null);
  const [pay, setPay] = useState<{ studentId: string; enrollmentId: string } | null>(null);
  const T = today();
  const in30 = addDays(T, 30);

  const all = useMemo(
    () => allInstallments(db).map((i) => ({ ...i, s: byId(db.students, i.enrollment.studentId)!, info: enrollmentInfo(db, i.enrollment) })),
    [db],
  );
  const overdue = useMemo(() => all.filter((i) => i.status === "overdue"), [all]);
  const soon = useMemo(() => all.filter((i) => i.remaining > 0 && i.installment.dueDate >= T && i.installment.dueDate <= in30), [all, T, in30]);
  const query = useDeferredValue(q);
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return ({ overdue, soon, all })[tab]
      .filter((i) => !needle || i.s.name.toLowerCase().includes(needle))
      .sort((a, b) => a.installment.dueDate.localeCompare(b.installment.dueDate));
  }, [overdue, soon, all, tab, query]);
  const [shown, more] = useShowMore(rows, [tab, query]);
  const sum = (l: typeof all) => round2(l.reduce((s, i) => s + i.remaining, 0));

  const exportCsv = () =>
    downloadCsv("installments.csv", [t("Student"), t("Phone"), t("Course"), t("Group"), t("Due date"), t("Amount"), t("Paid"), t("Remaining"), t("Status")],
      rows.map((i) => [i.s.name, i.s.phone, i.info.courseName, i.info.groupName, i.installment.dueDate, i.installment.amount, i.paid, i.remaining, t(i.status.charAt(0).toUpperCase() + i.status.slice(1))]));

  return (
    <>
      <PageHeader title={t("Installments")} subtitle={t("Installment plans, due dates and overdue payments")}
        actions={<>
          <button className="btn-secondary" onClick={exportCsv}>{t("Export CSV")}</button>
          <button className="btn-primary" onClick={() => setPlan({})}><Plus size={16} />{t("Create installment plan")}</button>
        </>} />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label={t("Overdue amount")} value={money(sum(overdue))} icon={<AlertTriangle size={20} />} tone="amber" hint={t("{n} overdue", { n: num(overdue.length) })} />
        <StatCard label={t("Due in 30 days")} value={money(sum(soon))} icon={<Clock size={20} />} tone="sky" hint={t("{n} installments", { n: num(soon.length) })} />
        <StatCard label={t("All installments")} value={money(round2(all.reduce((s, i) => s + i.installment.amount, 0)))} icon={<CalendarClock size={20} />} tone="indigo" hint={t("{n} installments", { n: num(all.length) })} />
      </div>
      <div className="card mt-6">
        <Tabs value={tab} onChange={setTab}
          tabs={[
            { key: "overdue", label: t("Overdue"), count: overdue.length },
            { key: "soon", label: t("Due in next 30 days"), count: soon.length },
            { key: "all", label: t("All installments"), count: all.length },
          ]}
          end={<SearchInput value={q} onChange={setQ} placeholder={t("Search student…")} className="w-64 max-w-full" />}
        />
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t("Student")}</th><th>{t("Course / group")}</th><th>{t("Due date")}</th><th className="num">{t("Amount")}</th><th className="num">{t("Remaining")}</th><th>{t("Status")}</th><th /></tr></thead>
            <tbody>
              {shown.map((i) => (
                <tr key={i.installment.id}>
                  <td><Link to={`/students/${i.s.id}`} className="font-medium hover:text-brand-600">{i.s.name}</Link></td>
                  <td className="text-slate-600 dark:text-slate-400">{i.info.courseName} — {i.info.groupName}</td>
                  <td className="whitespace-nowrap">{date(i.installment.dueDate)}{i.status === "overdue" && <div className="text-xs text-red-600">{t("{n} days late", { n: num(i.daysLate) })}</div>}</td>
                  <td className="num">{money(i.installment.amount)}</td>
                  <td className="num font-semibold">{money(i.remaining)}</td>
                  <td><InstallmentBadge status={i.status} /></td>
                  <td className="whitespace-nowrap text-end">
                    {i.remaining > 0 && <button className="icon-btn" title={t("Record payment")} aria-label={t("Record payment")} onClick={() => setPay({ studentId: i.s.id, enrollmentId: i.enrollment.id })}><Wallet size={16} /></button>}
                    <button className="icon-btn" title={t("Edit plan")} aria-label={t("Edit plan")} onClick={() => setPlan({ enrollmentId: i.enrollment.id })}><Pencil size={16} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <Empty>{t("Nothing here.")}</Empty>}
        </div>
        {more}
      </div>
      {plan && <InstallmentPlanDialog open enrollmentId={plan.enrollmentId} onClose={() => setPlan(null)} />}
      {pay && <PaymentDialog open studentId={pay.studentId} enrollmentId={pay.enrollmentId} onClose={() => setPay(null)} />}
    </>
  );
}
