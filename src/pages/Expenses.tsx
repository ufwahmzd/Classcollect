import { useMemo, useState } from "react";
import { Plus, Pencil, Trash2, Receipt as ReceiptIcon, TrendingUp, Scale } from "lucide-react";
import { mutate, useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { monthKey, today } from "../lib/dates";
import { newId, round2 } from "../lib/logic";
import { downloadCsv } from "../lib/csv";
import type { Expense } from "../lib/types";
import { PageHeader, StatCard, Empty, Modal, Field, Badge, confirmDialog } from "../components/ui";
import { byId } from "../lib/lookup";

const CATS: Expense["category"][] = ["rent", "salaries", "utilities", "marketing", "supplies", "other"];
const CAT_LABEL: Record<Expense["category"], string> = { rent: "Rent", salaries: "Salaries", utilities: "Utilities", marketing: "Marketing", supplies: "Supplies", other: "Other" };

export default function Expenses() {
  const db = useDb();
  const { t, money, date } = useI18n();
  const [month, setMonth] = useState(monthKey(today()));
  const [editing, setEditing] = useState<Expense | null | undefined>(undefined);

  const rows = useMemo(() => db.expenses.filter((x) => monthKey(x.date) === month).sort((a, b) => b.date.localeCompare(a.date)), [db.expenses, month]);
  const spent = round2(rows.reduce((s, x) => s + x.amount, 0));
  const income = round2(db.payments.filter((p) => monthKey(p.date) === month).reduce((s, p) => s + p.amount, 0));

  const remove = (x: Expense) => confirmDialog(t("Delete this expense?")) && mutate((d) => { d.expenses = d.expenses.filter((e) => e.id !== x.id); });

  return (
    <>
      <PageHeader title={t("Expenses")} subtitle={t("Track running costs and see your monthly profit")}
        actions={<>
          <input type="month" className="input w-44" value={month} onChange={(e) => setMonth(e.target.value)} aria-label={t("Month")} />
          <button className="btn-secondary" onClick={() => downloadCsv(`expenses-${month}.csv`, [t("Date"), t("Category"), t("Description"), t("Amount")], rows.map((x) => [x.date, t(CAT_LABEL[x.category]), x.description, x.amount]))}>{t("Export CSV")}</button>
          <button className="btn-primary" onClick={() => setEditing(null)}><Plus size={16} />{t("Add expense")}</button>
        </>} />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label={t("Collected")} value={money(income)} icon={<TrendingUp size={20} />} tone="green" />
        <StatCard label={t("Expenses")} value={money(spent)} icon={<ReceiptIcon size={20} />} tone="red" />
        <StatCard label={t("Net profit")} value={<span className={income - spent < 0 ? "text-red-600" : ""}>{money(round2(income - spent))}</span>} icon={<Scale size={20} />} tone="indigo" />
      </div>
      <div className="card mt-6 table-wrap">
        <table className="table">
          <thead><tr><th>{t("Date")}</th><th>{t("Category")}</th><th>{t("Description")}</th><th className="num">{t("Amount")}</th><th /></tr></thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.id}>
                <td className="whitespace-nowrap">{date(x.date)}</td>
                <td><Badge>{t(CAT_LABEL[x.category])}</Badge></td>
                <td>{x.description}</td>
                <td className="num font-semibold">{money(x.amount)}</td>
                <td className="whitespace-nowrap text-end">
                  <button className="icon-btn" onClick={() => setEditing(x)} aria-label={t("Edit")}><Pencil size={16} /></button>
                  <button className="icon-btn hover:text-red-600" onClick={() => remove(x)} aria-label={t("Delete")}><Trash2 size={16} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <Empty>{t("No expenses this month.")}</Empty>}
      </div>
      {editing !== undefined && <ExpenseDialog expense={editing ?? undefined} onClose={() => setEditing(undefined)} />}
    </>
  );
}

function ExpenseDialog({ expense, onClose }: { expense?: Expense; onClose: () => void }) {
  const { t } = useI18n();
  const [f, setF] = useState({ date: expense?.date ?? today(), category: expense?.category ?? "other", amount: String(expense?.amount ?? ""), description: expense?.description ?? "" });
  const [err, setErr] = useState("");
  const save = () => {
    if (!(Number(f.amount) > 0)) return setErr(t("Enter an amount greater than zero."));
    if (!f.date) return setErr(t("Choose a date."));
    const data = { date: f.date, category: f.category as Expense["category"], amount: round2(Number(f.amount)), description: f.description.trim() };
    if (expense) mutate((d) => Object.assign(byId(d.expenses, expense.id)!, data));
    else mutate((d) => d.expenses.push({ id: newId("exp"), ...data }));
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={t(expense ? "Edit expense" : "Add expense")}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" onClick={save}>{t("Save")}</button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Date")} required><input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label={t("Category")}>
          <select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as Expense["category"] })}>
            {CATS.map((c) => <option key={c} value={c}>{t(CAT_LABEL[c])}</option>)}
          </select>
        </Field>
        <Field label={t("Amount")} required><input className="input" type="number" inputMode="decimal" min="0" step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label={t("Description")}><input className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      </div>
      {err && <p className="mt-4 text-sm text-red-600">{err}</p>}
    </Modal>
  );
}
