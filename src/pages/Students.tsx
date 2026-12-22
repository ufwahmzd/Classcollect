import { useDeferredValue, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Pencil, Trash2, Upload } from "lucide-react";
import { mutate, useDb, useUser } from "../lib/store";
import { roleOf } from "../lib/roles";
import { useI18n } from "../lib/i18n";
import { studentTotals } from "../lib/logic";
import type { Student } from "../lib/types";
import { downloadCsv } from "../lib/csv";
import { PageHeader, SearchInput, Empty, confirmDialog, useShowMore } from "../components/ui";
import { ActiveBadge } from "../components/bits";
import { StudentDialog } from "../components/dialogs";
import { byId } from "../lib/lookup";

export default function Students() {
  const db = useDb();
  const { t, money, date } = useI18n();
  const role = roleOf(db, useUser());
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "inactive" | "owing">("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [editing, setEditing] = useState<Student | null | undefined>(undefined);

  // Typing stays smooth with thousands of students: the list catches up after.
  const query = useDeferredValue(q);
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return db.students
      .map((s) => ({ s, ...studentTotals(db, s.id) }))
      .filter(({ s, balance }) => {
        if (needle && !`${s.name} ${s.phone} ${s.email}`.toLowerCase().includes(needle)) return false;
        if (status === "active" || status === "inactive") { if (s.status !== status) return false; }
        if (status === "owing" && balance <= 0) return false;
        if (from && s.registeredAt < from) return false;
        if (to && s.registeredAt > to) return false;
        return true;
      })
      .sort((a, b) => a.s.name.localeCompare(b.s.name));
  }, [db, query, status, from, to]);
  const [shown, more] = useShowMore(rows, [query, status, from, to]);

  const remove = (s: Student) => {
    const hasPayments = db.enrollments.some((e) => e.studentId === s.id && db.payments.some((p) => p.enrollmentId === e.id));
    if (hasPayments) {
      if (confirmDialog(t("{name} has payments on record, so they can't be deleted. Mark them as inactive instead?", { name: s.name }))) {
        mutate((d) => { byId(d.students, s.id)!.status = "inactive"; });
      }
      return;
    }
    if (db.paymentRequests.some((r) => r.studentId === s.id && r.status === "pending")) return alert(t("There's an InstaPay payment waiting to be checked. Approve or reject it on the Payments page first."));
    if (!confirmDialog(t("Delete {name}? This can't be undone.", { name: s.name }))) return;
    mutate((d) => {
      const ids = d.enrollments.filter((e) => e.studentId === s.id).map((e) => e.id);
      d.installments = d.installments.filter((i) => !ids.includes(i.enrollmentId));
      d.enrollments = d.enrollments.filter((e) => e.studentId !== s.id);
      d.sessions.forEach((ses) => delete ses.marks[s.id]);
      d.students = d.students.filter((x) => x.id !== s.id);
    });
  };

  const exportCsv = () =>
    downloadCsv("students.csv", [t("Name"), t("Phone"), t("Email"), t("Registration date"), t("Status"), t("Total fees"), t("Paid"), t("Balance")],
      rows.map(({ s, fees, paid, balance }) => [s.name, s.phone, s.email, s.registeredAt, t(s.status === "active" ? "Active" : "Inactive"), fees, paid, balance]));

  return (
    <>
      <PageHeader
        title={t("Students")}
        subtitle={t("Manage student records, enrollments and balances")}
        actions={<>
          {(role === "owner" || role === "admin") && <Link to="/settings?tab=data" className="btn-secondary" data-testid="students-import"><Upload size={16} />{t("Import from Excel")}</Link>}
          <button className="btn-secondary" onClick={exportCsv}>{t("Export CSV")}</button>
          <button className="btn-primary" onClick={() => setEditing(null)}><Plus size={16} />{t("Add student")}</button>
        </>}
      />
      <div className="card">
        <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto] dark:border-slate-800">
          <SearchInput value={q} onChange={setQ} placeholder={t("Search by name, phone or email")} className="sm:col-span-2 lg:col-span-1" />
          <select className="input lg:w-44" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label={t("Status")}>
            <option value="all">{t("All")}</option>
            <option value="active">{t("Active")}</option>
            <option value="inactive">{t("Inactive")}</option>
            <option value="owing">{t("Has balance")}</option>
          </select>
          <input className="input lg:w-44" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={t("Registered from")} title={t("Registered from")} />
          <input className="input lg:w-44" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label={t("Registered to")} title={t("Registered to")} />
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t("Name")}</th><th>{t("Phone")}</th><th>{t("Registration date")}</th><th>{t("Status")}</th><th className="num">{t("Balance")}</th><th /></tr></thead>
            <tbody>
              {shown.map(({ s, balance }) => (
                <tr key={s.id}>
                  <td>
                    <Link to={`/students/${s.id}`} className="font-medium hover:text-brand-600">{s.name}</Link>
                    {s.email && <div className="text-xs text-slate-500" dir="ltr" style={{ textAlign: "start" }}>{s.email}</div>}
                  </td>
                  <td dir="ltr" className="whitespace-nowrap" style={{ textAlign: "start" }}>{s.phone}</td>
                  <td className="whitespace-nowrap">{date(s.registeredAt)}</td>
                  <td><ActiveBadge status={s.status} /></td>
                  <td className={`num font-medium ${balance > 0 ? "" : "text-slate-500"}`}>{money(balance)}</td>
                  <td className="whitespace-nowrap text-end">
                    <button className="icon-btn" onClick={() => setEditing(s)} aria-label={t("Edit")}><Pencil size={16} /></button>
                    <button className="icon-btn hover:text-red-600" onClick={() => remove(s)} aria-label={t("Delete")}><Trash2 size={16} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <Empty>{t("No students match your filters.")}</Empty>}
        </div>
        {more}
        <div className="border-t border-slate-100 px-4 py-3 text-sm text-slate-500 dark:border-slate-800">{t("{n} students", { n: rows.length })}</div>
      </div>
      {editing !== undefined && <StudentDialog open student={editing ?? undefined} onClose={() => setEditing(undefined)} />}
    </>
  );
}
