import { useState } from "react";
import { Plus, Pencil, Trash2, HandCoins, KeyRound, Copy, Send, UserX } from "lucide-react";
import { mutate, useAppState, useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { instructorEarnings, newId, round2 } from "../lib/logic";
import type { Instructor } from "../lib/types";
import { PageHeader, Empty, Modal, Field, Badge, confirmDialog } from "../components/ui";

export default function Instructors() {
  const db = useDb();
  const { t, money, num } = useI18n();
  const [editing, setEditing] = useState<Instructor | null | undefined>(undefined);
  const [payout, setPayout] = useState<Instructor | null>(null);
  const [account, setAccount] = useState<Instructor | null>(null);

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
          <thead><tr><th>{t("Name")}</th><th>{t("Commission")}</th><th className="num">{t("Students")}</th><th className="num">{t("Earned")}</th><th className="num">{t("Paid out")}</th><th className="num">{t("Owed")}</th><th>{t("Account")}</th><th /></tr></thead>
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
                  <td>
                    <button className="flex items-center gap-1" onClick={() => setAccount(i)} title={t("Instructor account")}>
                      {i.portal === "active" ? <Badge tone="green">{t("Active")}</Badge> : i.portal === "invited" ? <Badge tone="amber">{t("Invitation pending")}</Badge> : <Badge>{t("No account")}</Badge>}
                      <KeyRound size={14} className="text-slate-400" />
                    </button>
                  </td>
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
      {account && <AccountDialog id={account.id} onClose={() => setAccount(null)} />}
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
        <Field label={t("Email")} hint={instructor?.portal === "active" ? t("Used to sign in, so it can't be changed.") : undefined}><input className="input" dir="ltr" type="email" disabled={instructor?.portal === "active"} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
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

/** Link an invited instructor opens to create their account. */
function instructorSignupLink(email: string) {
  return `${location.origin}${location.pathname}#/teach/signup?email=${encodeURIComponent(email)}`;
}

/** Invite an instructor to post course material, or take their access away. */
function AccountDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const db = useDb();
  const { mode } = useAppState();
  const { t } = useI18n();
  const i = db.instructors.find((x) => x.id === id);
  const [email, setEmail] = useState(i?.email ?? "");
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  if (!i) return null;
  const portal = i.portal ?? "none";
  const link = instructorSignupLink(i.email);
  const message = t("Hi {name}, {center} has invited you to ClassCollect to post material and assignments for your courses. Set up your account here: {link}", { name: i.name.split(" ")[0], center: db.center.name, link });
  const intl = i.phone.replace(/\D/g, "").replace(/^0/, "20");

  const invite = () => {
    const e = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return setErr(t("Enter a valid email address."));
    if (db.instructors.some((x) => x.id !== i.id && x.email.trim().toLowerCase() === e && x.portal && x.portal !== "none")
      || db.staff.some((x) => x.email.trim().toLowerCase() === e) || db.students.some((x) => x.email.trim().toLowerCase() === e && x.portal !== "none")) {
      return setErr(t("This email is already used by another account in your center."));
    }
    mutate((d) => { const x = d.instructors.find((y) => y.id === i.id)!; x.email = e; x.portal = "invited"; });
  };
  const revoke = () => {
    if (!confirmDialog(t("Remove {name}'s instructor account? They will be signed out right away. Their posts stay.", { name: i.name }))) return;
    mutate((d) => { const x = d.instructors.find((y) => y.id === i.id)!; x.portal = "none"; delete x.portalPassword; });
  };

  return (
    <Modal open onClose={onClose} title={t("Instructor account: {name}", { name: i.name })}
      footer={<button className="btn-secondary" onClick={onClose}>{t("Close")}</button>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-300">{t("With an account, the instructor posts material and assignments for their courses and grades what students hand in. They don't see fees or payments.")}</p>
        {portal === "none" && (
          <>
            <Field label={t("Email")} required><input className="input" dir="ltr" type="email" value={email} onChange={(e) => { setEmail(e.target.value); setErr(""); }} /></Field>
            {err && <p className="text-red-600">{err}</p>}
            <button className="btn-primary" onClick={invite}><KeyRound size={16} />{t("Invite to ClassCollect")}</button>
          </>
        )}
        {portal === "invited" && (
          <>
            <div>{t("Email")}: <b dir="ltr">{i.email}</b> <Badge tone="amber">{t("Invitation pending")}</Badge></div>
            <div>
              <div className="mb-1 text-slate-500">{t("Sign-up link")}</div>
              <code className="block overflow-x-auto rounded-lg bg-slate-100 px-3 py-2 text-xs whitespace-nowrap dark:bg-slate-800" dir="ltr">{link}</code>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className="btn-secondary" onClick={() => { navigator.clipboard?.writeText(message); setCopied(true); }}><Copy size={16} />{t(copied ? "Copied" : "Copy invite message")}</button>
              {intl && <a className="btn bg-emerald-600 text-white hover:bg-emerald-700" href={`https://wa.me/${intl}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener"><Send size={16} />{t("Send on WhatsApp")}</a>}
              <button className="btn-ghost hover:text-red-600" onClick={revoke}><UserX size={16} />{t("Cancel invitation")}</button>
            </div>
            {mode === "demo" && <p className="text-xs text-slate-500">{t("Demo: the link works in this browser only, because demo data isn't shared between devices.")}</p>}
          </>
        )}
        {portal === "active" && (
          <>
            <div>{t("{name} signs in with {email}.", { name: i.name.split(" ")[0], email: i.email })} <Badge tone="green">{t("Active")}</Badge></div>
            <button className="btn-secondary" onClick={revoke}><UserX size={16} />{t("Remove account")}</button>
          </>
        )}
      </div>
    </Modal>
  );
}
