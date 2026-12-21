import { useState } from "react";
import { Plus, Pencil, Trash2, HandCoins, KeyRound, Copy, Send, UserX, Clock, LogOut } from "lucide-react";
import { mutate, useAppState, useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { hoursText, instructorEarnings, monthShifts, newId, openShift, round2, shiftMinutes, teacherCourses } from "../lib/logic";
import { monthKey, toISO, today } from "../lib/dates";
import { canWrite, roleOf } from "../lib/roles";
import { MonthPicker } from "../components/Reports";
import { useClockTime } from "./teacher/Teacher";
import type { Instructor, Shift } from "../lib/types";
import { PageHeader, Empty, Modal, Field, Badge, confirmDialog } from "../components/ui";
import { byId } from "../lib/lookup";

export default function Instructors() {
  const db = useDb();
  const { t, money, num } = useI18n();
  const [editing, setEditing] = useState<Instructor | null | undefined>(undefined);
  const [payout, setPayout] = useState<Instructor | null>(null);
  const [account, setAccount] = useState<Instructor | null>(null);
  const [sheet, setSheet] = useState<Instructor | null>(null);
  const month = monthKey(today());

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
          <thead><tr><th>{t("Name")}</th><th>{t("Teaches")}</th><th>{t("Hours this month")}</th><th>{t("Commission")}</th><th className="num">{t("Students")}</th><th className="num">{t("Earned")}</th><th className="num">{t("Paid out")}</th><th className="num">{t("Owed")}</th><th>{t("Account")}</th><th /></tr></thead>
          <tbody>
            {db.instructors.map((i) => {
              const e = instructorEarnings(db, i.id);
              return (
                <tr key={i.id}>
                  <td><div className="font-medium">{i.name}</div><div className="text-xs text-slate-500" dir="ltr" style={{ textAlign: "start" }}>{i.phone}</div></td>
                  <td className="text-sm" data-testid="teaches">
                    {teacherCourses(db, i.id).map(({ course, leads, groups }) => (
                      <div key={course.id} dir="auto">{course.name}<span className="text-xs text-slate-500"> · {leads ? t("Lead") : groups.map((g) => g.name).join(", ")}</span></div>
                    ))}
                    {!teacherCourses(db, i.id).length && <span className="text-slate-400">—</span>}
                  </td>
                  <td>
                    <button className="flex items-center gap-1.5 hover:text-brand-600" onClick={() => setSheet(i)} title={t("Timesheet")} data-testid="hours">
                      {openShift(db, i.id) && <span className="size-2 rounded-full bg-emerald-500" title={t("Clocked in")} />}
                      <span className="font-medium">{hoursText(monthShifts(db, i.id, month).minutes, t)}</span>
                      <Clock size={14} className="text-slate-400" />
                    </button>
                  </td>
                  <td>{i.commissionType === "fixed" ? t("{a} per student", { a: money(i.commissionValue) }) : t("{p}% of collected fees", { p: num(i.commissionValue) })}</td>
                  <td className="num">{num(e.students)}</td>
                  <td className="num">{money(e.earned)}</td>
                  <td className="num">{money(e.paidOut)}</td>
                  <td className={`num font-semibold ${e.owed > 0 ? "text-amber-700 dark:text-amber-400" : ""}`}>{money(e.owed)}</td>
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
      {sheet && <TimesheetDialog instructor={sheet} onClose={() => setSheet(null)} />}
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
    if (instructor) mutate((d) => Object.assign(byId(d.instructors, instructor.id)!, data));
    else mutate((d) => d.instructors.push({ id: newId("ins"), paidOut: 0, ...data }));
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={t(instructor ? "Edit instructor" : "Add instructor")}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" onClick={save}>{t("Save")}</button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Full name")} required className="sm:col-span-2"><input className="input" dir="auto" maxLength={200} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label={t("Phone")}><input className="input" dir="ltr" type="tel" autoComplete="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label={t("Email")} hint={instructor?.portal === "active" ? t("Used to sign in, so it can't be changed.") : undefined}><input className="input" dir="ltr" type="email" disabled={instructor?.portal === "active"} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label={t("Commission type")}>
          <select className="input" value={f.commissionType} onChange={(e) => setF({ ...f, commissionType: e.target.value as Instructor["commissionType"] })}>
            <option value="percent">{t("Percentage of collected fees")}</option>
            <option value="fixed">{t("Fixed amount per student")}</option>
          </select>
        </Field>
        <Field label={f.commissionType === "percent" ? t("Percentage (%)") : t("Amount per student (EGP)")}>
          <input className="input" type="number" inputMode="decimal" min="0" value={f.commissionValue} onChange={(e) => setF({ ...f, commissionValue: e.target.value })} />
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
    mutate((d) => { const i = byId(d.instructors, instructor.id)!; i.paidOut = round2(i.paidOut + a); });
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={t("Record payout to {name}", { name: instructor.name })}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" onClick={save}>{t("Save")}</button></>}>
      <Field label={t("Amount")} hint={t("Still owed: {b}", { b: money(owed) })}><input className="input" type="number" inputMode="decimal" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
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
  const i = byId(db.instructors, id);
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
    mutate((d) => { const x = byId(d.instructors, i.id)!; x.email = e; x.portal = "invited"; });
  };
  const revoke = () => {
    if (!confirmDialog(t("Remove {name}'s instructor account? They will be signed out right away. Their posts stay.", { name: i.name }))) return;
    mutate((d) => { const x = byId(d.instructors, i.id)!; x.portal = "none"; delete x.portalPassword; });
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

/** Local "YYYY-MM-DDTHH:MM" for a datetime-local input. */
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return `${toISO(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** An instructor's clock-ins for a month. Owners and admins can correct them. */
function TimesheetDialog({ instructor, onClose }: { instructor: Instructor; onClose: () => void }) {
  const db = useDb();
  const { user } = useAppState();
  const { t, date } = useI18n();
  const hm = useClockTime();
  const [month, setMonth] = useState(monthKey(today()));
  const [edit, setEdit] = useState<Shift | null>(null);
  const can = canWrite(roleOf(db, user), "shifts", "update");
  const { shifts, minutes } = monthShifts(db, instructor.id, month);
  const clockOut = (s: Shift) => mutate((d) => { byId(d.shifts, s.id)!.end = new Date().toISOString(); });
  const remove = (s: Shift) => { if (confirmDialog(t("Delete this shift?"))) mutate((d) => { d.shifts = d.shifts.filter((x) => x.id !== s.id); }); };
  return (
    <Modal open wide onClose={onClose} title={t("Timesheet: {name}", { name: instructor.name })}
      footer={<button className="btn-secondary" onClick={onClose}>{t("Close")}</button>}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <MonthPicker value={month} onChange={setMonth} />
        <span className="ms-auto text-sm">{t("Total")}: <b>{hoursText(minutes, t)}</b> · {t("{n} shifts", { n: shifts.length })}</span>
      </div>
      {shifts.length ? (
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>{t("Date")}</th><th>{t("In")}</th><th>{t("Out")}</th><th>{t("Duration")}</th><th>{t("Note")}</th>{can && <th />}</tr></thead>
            <tbody>
              {shifts.map((s) => (
                <tr key={s.id} data-testid="timesheet-row">
                  <td>{date(toISO(new Date(s.start)), { weekday: "short", day: "numeric", month: "short" })}</td>
                  <td>{hm(s.start)}</td>
                  <td>{s.end ? hm(s.end) : <Badge tone="green">{t("Still in")}</Badge>}</td>
                  <td className="font-medium">{hoursText(shiftMinutes(s), t)}</td>
                  <td className="text-sm text-slate-500">{s.note ? t(s.note) : ""}</td>
                  {can && (
                    <td className="whitespace-nowrap text-end">
                      {!s.end && <button className="btn-secondary btn-sm" onClick={() => clockOut(s)}><LogOut size={14} />{t("Clock out now")}</button>}
                      <button className="icon-btn" title={t("Edit")} aria-label={t("Edit")} onClick={() => setEdit(s)}><Pencil size={16} /></button>
                      <button className="icon-btn hover:text-red-600" title={t("Delete")} aria-label={t("Delete")} onClick={() => remove(s)}><Trash2 size={16} /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Empty>{t("No shifts this month.")}</Empty>}
      {edit && <ShiftDialog shift={edit} onClose={() => setEdit(null)} />}
    </Modal>
  );
}

function ShiftDialog({ shift, onClose }: { shift: Shift; onClose: () => void }) {
  const { t } = useI18n();
  const [start, setStart] = useState(toLocalInput(shift.start));
  const [end, setEnd] = useState(shift.end ? toLocalInput(shift.end) : "");
  const [note, setNote] = useState(shift.note ?? "");
  const [err, setErr] = useState("");
  const save = () => {
    // Keep the exact time (seconds included) of a field that wasn't changed.
    const s = start === toLocalInput(shift.start) ? new Date(shift.start) : new Date(start);
    const e = !end ? null : shift.end && end === toLocalInput(shift.end) ? new Date(shift.end) : new Date(end);
    if (isNaN(s.getTime()) || (e && isNaN(e.getTime()))) return setErr(t("Enter valid times."));
    if (e && (e < s || e.getTime() - s.getTime() > 24 * 3600000)) return setErr(t("Clock-out must be after clock-in, and within 24 hours."));
    mutate((d) => {
      const x = byId(d.shifts, shift.id)!;
      x.start = s.toISOString();
      x.end = e ? e.toISOString() : null;
      if (note.trim()) x.note = note.trim().slice(0, 300); else delete x.note;
    });
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={t("Correct shift")}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" onClick={save}>{t("Save")}</button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Clocked in")}><input className="input" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label={t("Clocked out")}><input className="input" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
        <Field label={t("Note")} className="sm:col-span-2"><input className="input" dir="auto" maxLength={300} value={note} placeholder={t("Why it was corrected")} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      {err && <p className="mt-3 text-sm text-red-600">{err}</p>}
    </Modal>
  );
}
