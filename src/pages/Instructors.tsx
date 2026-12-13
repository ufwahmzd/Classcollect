import { useState } from "react";
import { Plus, Pencil, Trash2, HandCoins } from "lucide-react";
import { mutate, useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { instructorEarnings, newId, round2 } from "../lib/logic";
import type { Instructor } from "../lib/types";
import { PageHeader, Empty, Modal, Field, confirmDialog } from "../components/ui";

export default function Instructors() {
  const db = useDb();
  const { t, money, num } = useI18n();
  const [editing, setEditing] = useState<Instructor | null | undefined>(undefined);
  const [payout, setPayout] = useState<Instructor | null>(null);

  const remove = (i: Instructor) => {
    if (db.groups.some((g) => g.instructorId === i.id) || db.courses.some((c) => c.instructorId === i.id)) return alert(t("This instructor is assigned to courses or groups. Reassign them first."));
    if (confirmDialog(t("Delete {name}?", { name: i.name }))) mutate((d) => { d.instructors = d.instructors.filter((x) => x.id !== i.id); });
  };

  return (
    <>
      <PageHeader title={t("Instructors")} subtitle={t("Commissions, earnings and payouts")}
        actions={<button className="btn-primary" onClick={() => setEditing(null)}><Plus size={16} />{t("Add instructor")}</button>} />
      <div className="card table-wrap">
        <table className="table">
          <thead><tr><th>{t("Name")}</th><th>{t("Commission")}</th><th className="num">{t("Students")}</th><th className="num">{t("Earned")}</th><th className="num">{t("Paid out")}</th><th className="num">{t("Owed")}</th><th /></tr></thead>
          <tbody>
            {db.instructors.map((i) => {
              const e = instructorEarnings(db, i.id);
              return (
                <tr key={i.id}>
                  <td><div className="font-medium">{i.name}</div><div className="text-xs text-slate-500" dir="ltr" style={{ textAlign: "start" }}>{i.phone}</div></td>
                  <td>{i.commissionType === "fixed" ? t("{a} per student", { a: money(i.commissionValue) }) : t("{p}% of collected fees", { p: num(i.commissionValue) })}</td>
                  <td className="num">{num(e.students)}</td>
                  <td className="num">{money(e.earned)}</td>
                  <td className="num">{money(e.paidOut)}</td>
                  <td className={`num font-semibold ${e.owed > 0 ? "text-amber-600" : ""}`}>{money(e.owed)}</td>
                  <td className="whitespace-nowrap text-end">
                    <button className="icon-btn" title={t("Record payout")} aria-label={t("Record payout")} onClick={() => setPayout(i)} disabled={e.owed <= 0}><HandCoins size={16} /></button>
                    <button className="icon-btn" title={t("Edit")} aria-label={t("Edit")} onClick={() => setEditing(i)}><Pencil size={16} /></button>
                    <button className="icon-btn hover:text-red-600" title={t("Delete")} aria-label={t("Delete")} onClick={() => remove(i)}><Trash2 size={16} /></button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!db.instructors.length && <Empty>{t("No instructors yet.")}</Empty>}
      </div>
      {editing !== undefined && <InstructorDialog instructor={editing ?? undefined} onClose={() => setEditing(undefined)} />}
      {payout && <PayoutDialog instructor={payout} onClose={() => setPayout(null)} />}
    </>
  );
}

function InstructorDialog({ instructor, onClose }: { instructor?: Instructor; onClose: () => void }) {
  const { t } = useI18n();
  const [f, setF] = useState({
    name: instructor?.name ?? "", phone: instructor?.phone ?? "", email: instructor?.email ?? "",
    commissionType: instructor?.commissionType ?? "percent", commissionValue: String(instructor?.commissionValue ?? 30),
  });
  const [err, setErr] = useState("");
  const save = () => {
    if (!f.name.trim()) return setErr(t("Name is required."));
    const v = Number(f.commissionValue);
    if (!(v >= 0) || (f.commissionType === "percent" && v > 100)) return setErr(t("Enter a valid commission."));
    const data = { name: f.name.trim(), phone: f.phone.trim(), email: f.email.trim(), commissionType: f.commissionType as Instructor["commissionType"], commissionValue: v };
    if (instructor) mutate((d) => Object.assign(d.instructors.find((x) => x.id === instructor.id)!, data));
    else mutate((d) => d.instructors.push({ id: newId("ins"), paidOut: 0, ...data }));
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={t(instructor ? "Edit instructor" : "Add instructor")}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" onClick={save}>{t("Save")}</button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Full name")} required className="sm:col-span-2"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label={t("Phone")}><input className="input" dir="ltr" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label={t("Email")}><input className="input" dir="ltr" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label={t("Commission type")}>
          <select className="input" value={f.commissionType} onChange={(e) => setF({ ...f, commissionType: e.target.value as Instructor["commissionType"] })}>
            <option value="percent">{t("Percentage of collected fees")}</option>
            <option value="fixed">{t("Fixed amount per student")}</option>
          </select>
        </Field>
        <Field label={f.commissionType === "percent" ? t("Percentage (%)") : t("Amount per student (EGP)")}>
          <input className="input" type="number" min="0" value={f.commissionValue} onChange={(e) => setF({ ...f, commissionValue: e.target.value })} />
        </Field>
      </div>
      {err && <p className="mt-4 text-sm text-red-600">{err}</p>}
    </Modal>
  );
}

function PayoutDialog({ instructor, onClose }: { instructor: Instructor; onClose: () => void }) {
  const db = useDb();
  const { t, money } = useI18n();
  const owed = instructorEarnings(db, instructor.id).owed;
  const [amount, setAmount] = useState(String(owed));
  const [err, setErr] = useState("");
  const save = () => {
    const a = Number(amount);
    if (!(a > 0) || a > owed) return setErr(t("Enter an amount up to {b}.", { b: money(owed) }));
    mutate((d) => { const i = d.instructors.find((x) => x.id === instructor.id)!; i.paidOut = round2(i.paidOut + a); });
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={t("Record payout to {name}", { name: instructor.name })}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" onClick={save}>{t("Save")}</button></>}>
      <Field label={t("Amount")} hint={t("Still owed: {b}", { b: money(owed) })}><input className="input" type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      {err && <p className="mt-3 text-sm text-red-600">{err}</p>}
    </Modal>
  );
}
