import { useDeferredValue, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Printer, Trash2 } from "lucide-react";
import { mutate, useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { enrollmentInfo, round2 } from "../lib/logic";
import { addMonths, today } from "../lib/dates";
import { downloadCsv } from "../lib/csv";
import type { PaymentMethod } from "../lib/types";
import { PageHeader, Tabs, Empty, SearchInput, confirmDialog, useShowMore } from "../components/ui";
import { ActiveBadge } from "../components/bits";
import { PaymentDialog, METHOD_LABEL } from "../components/dialogs";
import { InstaPayReview } from "../components/InstaPay";
import { byId } from "../lib/lookup";

export default function Payments() {
  const db = useDb();
  const { t, money, date, num } = useI18n();
  const [tab, setTab] = useState<"history" | "outstanding">("history");
  const [from, setFrom] = useState(addMonths(today(), -3));
  const [to, setTo] = useState(today());
  const [q, setQ] = useState("");
  const [method, setMethod] = useState<"" | PaymentMethod>("");
  const [pay, setPay] = useState<{ studentId?: string; enrollmentId?: string } | null>(null);

  const query = useDeferredValue(q);
  const history = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return db.payments
      .filter((p) => (!from || p.date >= from) && (!to || p.date <= to) && (!method || p.method === method))
      .map((p) => {
        const e = byId(db.enrollments, p.enrollmentId)!;
        return { p, s: byId(db.students, e.studentId)!, info: enrollmentInfo(db, e) };
      })
      .filter(({ s }) => !needle || `${s.name} ${s.phone}`.toLowerCase().includes(needle))
      .sort((a, b) => b.p.date.localeCompare(a.p.date) || b.p.receiptNo - a.p.receiptNo);
  }, [db, from, to, query, method]);

  const outstanding = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return db.enrollments
      .filter((e) => e.status !== "withdrawn")
      .map((e) => ({ e, info: enrollmentInfo(db, e), s: byId(db.students, e.studentId)! }))
      .filter(({ info, s }) => info.balance > 0 && (!needle || `${s.name} ${s.phone}`.toLowerCase().includes(needle)))
      .sort((a, b) => b.info.balance - a.info.balance);
  }, [db, query]);
  const [historyShown, moreHistory] = useShowMore(history, [tab, query, from, to, method]);
  const [outShown, moreOut] = useShowMore(outstanding, [tab, query]);

  const total = round2(history.reduce((s, x) => s + x.p.amount, 0));
  const totalOut = round2(outstanding.reduce((s, x) => s + x.info.balance, 0));

  const exportCsv = () => {
    if (tab === "history") {
      downloadCsv("payments.csv", [t("Receipt"), t("Date"), t("Student"), t("Phone"), t("Course"), t("Group"), t("Method"), t("Amount"), t("Notes")],
        history.map(({ p, s, info }) => [p.receiptNo, p.date, s.name, s.phone, info.courseName, info.groupName, t(METHOD_LABEL[p.method]), p.amount, p.notes]));
    } else {
      downloadCsv("outstanding-balances.csv", [t("Student"), t("Phone"), t("Course"), t("Group"), t("Agreed price"), t("Paid"), t("Balance")],
        outstanding.map(({ s, info, e }) => [s.name, s.phone, info.courseName, info.groupName, e.agreedPrice, info.paid, info.balance]));
    }
  };

  const remove = (id: string, receiptNo: number) => {
    if (!confirmDialog(t("Delete receipt #{n}? Its number will not be reused.", { n: receiptNo }))) return;
    mutate((d) => { d.payments = d.payments.filter((p) => p.id !== id); });
  };

  return (
    <>
      <PageHeader title={t("Payments")} subtitle={t("Record payments, print receipts and track balances")}
        actions={<>
          <button className="btn-secondary" onClick={exportCsv}>{t("Export CSV")}</button>
          <button className="btn-primary" onClick={() => setPay({})}><Plus size={16} />{t("Record payment")}</button>
        </>} />
      <InstaPayReview />
      <div className="card">
        <Tabs value={tab} onChange={setTab} tabs={[
          { key: "history", label: t("Payment history"), count: history.length },
          { key: "outstanding", label: t("Outstanding balances"), count: outstanding.length },
        ]} />
        <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto] dark:border-slate-800">
          <SearchInput value={q} onChange={setQ} placeholder={t("Search student…")} className="sm:col-span-2 lg:col-span-1" />
          {tab === "history" && <>
            <select className="input lg:w-40" value={method} onChange={(e) => setMethod(e.target.value as typeof method)} aria-label={t("Method")}>
              <option value="">{t("All methods")}</option>
              {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => <option key={m} value={m}>{t(METHOD_LABEL[m])}</option>)}
            </select>
            <input className="input lg:w-44" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={t("From")} title={t("From")} />
            <input className="input lg:w-44" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label={t("To")} title={t("To")} />
          </>}
        </div>

        {tab === "history" ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t("Receipt")}</th><th>{t("Date")}</th><th>{t("Student")}</th><th>{t("Course / group")}</th><th>{t("Method")}</th><th className="num">{t("Amount")}</th><th /></tr></thead>
              <tbody>
                {historyShown.map(({ p, s, info }) => (
                  <tr key={p.id}>
                    <td className="tabular-nums">#{p.receiptNo}</td>
                    <td className="whitespace-nowrap">{date(p.date)}</td>
                    <td><Link to={`/students/${s.id}`} className="font-medium hover:text-brand-600">{s.name}</Link></td>
                    <td className="text-slate-600 dark:text-slate-400">{info.courseName} — {info.groupName}</td>
                    <td>{t(METHOD_LABEL[p.method])}</td>
                    <td className="num font-semibold text-emerald-700 dark:text-emerald-400">{money(p.amount)}</td>
                    <td className="whitespace-nowrap text-end">
                      <Link className="icon-btn" to={`/receipt/${p.id}`} title={t("Receipt")} aria-label={t("Receipt")}><Printer size={16} /></Link>
                      <button className="icon-btn hover:text-red-600" onClick={() => remove(p.id, p.receiptNo)} title={t("Delete")} aria-label={t("Delete")}><Trash2 size={16} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!history.length && <Empty>{t("No payments in this period.")}</Empty>}
            {moreHistory}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t("Student")}</th><th>{t("Course / group")}</th><th>{t("Status")}</th><th className="num">{t("Agreed price")}</th><th className="num">{t("Paid")}</th><th className="num">{t("Balance")}</th><th /></tr></thead>
              <tbody>
                {outShown.map(({ e, s, info }) => (
                  <tr key={e.id}>
                    <td><Link to={`/students/${s.id}`} className="font-medium hover:text-brand-600">{s.name}</Link><div className="text-xs text-slate-500" dir="ltr" style={{ textAlign: "start" }}>{s.phone}</div></td>
                    <td className="text-slate-600 dark:text-slate-400">{info.courseName} — {info.groupName}</td>
                    <td><ActiveBadge status={e.status} /></td>
                    <td className="num">{money(e.agreedPrice)}</td>
                    <td className="num">{money(info.paid)}</td>
                    <td className="num font-semibold">{money(info.balance)}</td>
                    <td className="text-end"><button className="btn-secondary btn-sm" onClick={() => setPay({ studentId: s.id, enrollmentId: e.id })}>{t("Record payment")}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!outstanding.length && <Empty>{t("No outstanding balances.")}</Empty>}
            {moreOut}
          </div>
        )}
        <div className="flex justify-between border-t border-slate-100 px-4 py-3 text-sm dark:border-slate-800">
          <span className="text-slate-500">{tab === "history" ? t("{n} payments", { n: num(history.length) }) : t("{n} enrollments", { n: num(outstanding.length) })}</span>
          <span className="font-semibold">{t("Total")}: <span className={tab === "history" ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}>{money(tab === "history" ? total : totalOut)}</span></span>
        </div>
      </div>
      {pay && <PaymentDialog open studentId={pay.studentId} enrollmentId={pay.enrollmentId} onClose={() => setPay(null)} />}
    </>
  );
}
