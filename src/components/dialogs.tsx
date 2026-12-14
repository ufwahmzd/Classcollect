import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, Printer, Plus, Trash2 } from "lucide-react";
import { getDb, mutate, useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { addMonths, today } from "../lib/dates";
import { activeStudents, enrollmentInfo, groupEnrollments, newId, round2, studentLimit } from "../lib/logic";
import type { ClassSlot, Course, Group, PaymentMethod, Student } from "../lib/types";
import { Field, Modal } from "./ui";

// ---------- Student ----------

export function StudentDialog({ open, onClose, student }: { open: boolean; onClose: () => void; student?: Student }) {
  const { t } = useI18n();
  const nav = useNavigate();
  const [form, setForm] = useState(() => ({
    name: student?.name ?? "",
    phone: student?.phone ?? "",
    email: student?.email ?? "",
    status: student?.status ?? "active",
    registeredAt: student?.registeredAt ?? today(),
    notes: student?.notes ?? "",
  }));
  const [err, setErr] = useState("");
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const save = () => {
    if (!form.name.trim()) return setErr(t("Name is required."));
    if (!/^[0-9+\s-]{7,}$/.test(form.phone.trim())) return setErr(t("Enter a valid phone number."));
    if (form.email && !/^\S+@\S+\.\S+$/.test(form.email)) return setErr(t("Enter a valid email address."));
    const data = { ...form, name: form.name.trim(), phone: form.phone.trim(), email: form.email.trim(), status: form.status as Student["status"] };
    if (data.status === "active" && student?.status !== "active" && activeStudents(getDb()) >= studentLimit(getDb())) {
      return setErr(t("Your plan allows {max} active students and you've reached that. Upgrade in Settings → Subscription, or save this student as inactive.", { max: studentLimit(getDb()) }));
    }
    if (student) {
      mutate((db) => Object.assign(db.students.find((s) => s.id === student.id)!, data));
      onClose();
    } else {
      const id = newId("stu");
      mutate((db) => db.students.push({ id, portal: "none", ...data }));
      onClose();
      nav(`/students/${id}`);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={t(student ? "Edit student" : "Add student")}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" onClick={save}>{t("Save")}</button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Full name")} required className="sm:col-span-2"><input className="input" dir="auto" maxLength={200} value={form.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label={t("Phone")} required><input className="input" dir="ltr" inputMode="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
        <Field label={t("Email")}><input className="input" dir="ltr" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} /></Field>
        <Field label={t("Registration date")}><input className="input" type="date" value={form.registeredAt} onChange={(e) => set("registeredAt", e.target.value)} /></Field>
        <Field label={t("Status")}>
          <select className="input" value={form.status} onChange={(e) => set("status", e.target.value)}>
            <option value="active">{t("Active")}</option>
            <option value="inactive">{t("Inactive")}</option>
          </select>
        </Field>
        <Field label={t("Notes")} className="sm:col-span-2"><textarea className="input" rows={3} value={form.notes} onChange={(e) => set("notes", e.target.value)} /></Field>
      </div>
      {err && <p className="mt-4 text-sm text-red-600">{err}</p>}
    </Modal>
  );
}

// ---------- Payment ----------

export function PaymentDialog({ open, onClose, studentId, enrollmentId }: { open: boolean; onClose: () => void; studentId?: string; enrollmentId?: string }) {
  const db = useDb();
  const { t, money } = useI18n();
  const nav = useNavigate();
  const [sid, setSid] = useState(studentId ?? "");
  const [eid, setEid] = useState(enrollmentId ?? "");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [notes, setNotes] = useState("");
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState<{ id: string; receiptNo: number } | null>(null);

  const students = useMemo(() => [...db.students].sort((a, b) => a.name.localeCompare(b.name)), [db.students]);
  const enrolls = useMemo(
    () => db.enrollments.filter((e) => e.studentId === sid && e.status !== "withdrawn").map((e) => enrollmentInfo(db, e)),
    [db, sid],
  );
  const current = enrolls.find((x) => x.enrollment.id === eid) ?? (enrolls.length === 1 ? enrolls[0] : undefined);

  const save = () => {
    const amt = Number(amount);
    if (!current) return setErr(t("Choose a student and course."));
    if (!(amt > 0)) return setErr(t("Enter an amount greater than zero."));
    if (round2(amt) > current.balance) return setErr(t("Amount is more than the remaining balance ({b}).", { b: money(current.balance) }));
    const id = newId("pay");
    let receiptNo = 0;
    mutate((d) => {
      receiptNo = d.center.nextReceiptNo++;
      d.payments.push({ id, receiptNo, enrollmentId: current.enrollment.id, amount: round2(amt), date, method, notes: notes.trim() });
    });
    setSaved({ id, receiptNo });
  };

  if (saved) {
    return (
      <Modal open={open} onClose={onClose} title={t("Payment saved")}
        footer={<><button className="btn-secondary" onClick={onClose}>{t("Done")}</button><button className="btn-primary" onClick={() => nav(`/receipt/${saved.id}`)}><Printer size={16} />{t("Print receipt")}</button></>}>
        <div className="flex items-center gap-3">
          <CheckCircle2 className="text-emerald-600" size={28} />
          <div>
            <div className="font-medium">{t("Receipt #{n} was created.", { n: saved.receiptNo })}</div>
            <div className="text-sm text-slate-500">{t("You can print it or save it as a PDF.")}</div>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open={open} onClose={onClose} title={t("Record payment")}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" onClick={save}>{t("Save")}</button></>}>
      <div className="space-y-4">
        <Field label={t("Student")} required>
          <select className="input" value={sid} onChange={(e) => { setSid(e.target.value); setEid(""); setErr(""); }} disabled={!!studentId}>
            <option value="">{t("Choose a student…")}</option>
            {students.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.phone}</option>)}
          </select>
        </Field>
        <Field label={t("Course / group")} required>
          <select className="input" value={current?.enrollment.id ?? ""} onChange={(e) => { setEid(e.target.value); setErr(""); }} disabled={!sid}>
            {!current && <option value="">{sid && !enrolls.length ? t("This student has no enrollments") : t("Choose…")}</option>}
            {enrolls.map((x) => (
              <option key={x.enrollment.id} value={x.enrollment.id}>
                {x.courseName} — {x.groupName} ({t("Remaining balance")}: {money(x.balance)})
              </option>
            ))}
          </select>
        </Field>
        {current && (
          <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-center text-sm dark:bg-slate-800/50">
            <div><div className="text-slate-500">{t("Agreed price")}</div><div className="font-semibold">{money(current.enrollment.agreedPrice)}</div></div>
            <div><div className="text-slate-500">{t("Already paid")}</div><div className="font-semibold text-emerald-600">{money(current.paid)}</div></div>
            <div><div className="text-slate-500">{t("Remaining balance")}</div><div className="font-semibold text-amber-600">{money(current.balance)}</div></div>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Amount")} required hint={current && current.balance > 0 ? (
            <button type="button" className="font-medium text-brand-600 hover:underline" onClick={() => setAmount(String(current.balance))}>{t("Pay full balance ({b})", { b: money(current.balance) })}</button>
          ) : undefined}>
            <input className="input" type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setErr(""); }} />
          </Field>
          <Field label={t("Payment date")} required><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label={t("Method")}>
            <select className="input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {(["cash", "instapay", "card", "transfer", "wallet"] as const).map((m) => <option key={m} value={m}>{t(METHOD_LABEL[m])}</option>)}
            </select>
          </Field>
        </div>
        <Field label={t("Notes")}><textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        {err && <p className="text-sm text-red-600">{err}</p>}
      </div>
    </Modal>
  );
}

export const METHOD_LABEL: Record<PaymentMethod, string> = { cash: "Cash", card: "Card", transfer: "Bank transfer", wallet: "Mobile wallet", instapay: "InstaPay" };

// ---------- Enrollment ----------

export function EnrollDialog({ open, onClose, studentId }: { open: boolean; onClose: () => void; studentId: string }) {
  const db = useDb();
  const { t, money, date: fmtDate } = useI18n();
  const options = db.groups
    .filter((g) => g.endDate >= today())
    .map((g) => ({ g, c: db.courses.find((c) => c.id === g.courseId)!, n: groupEnrollments(db, g.id).length }));
  const [gid, setGid] = useState(options[0]?.g.id ?? "");
  const sel = options.find((o) => o.g.id === gid);
  const [price, setPrice] = useState<string>(sel ? String(sel.c.price) : "");
  const [parts, setParts] = useState("1");
  const [err, setErr] = useState("");

  const save = () => {
    if (!sel) return setErr(t("Choose a group."));
    if (db.enrollments.some((e) => e.studentId === studentId && e.groupId === sel.g.id && e.status !== "withdrawn")) return setErr(t("Already enrolled in this group."));
    if (sel.n >= sel.g.capacity) return setErr(t("This group is full."));
    if (db.students.find((x) => x.id === studentId)?.status !== "active" && activeStudents(db) >= studentLimit(db)) {
      return setErr(t("Enrolling makes this student active, but your plan allows {max} active students and you've reached that. Upgrade in Settings → Subscription.", { max: studentLimit(db) }));
    }
    const p = Number(price);
    if (!(p >= 0)) return setErr(t("Enter a valid price."));
    const n = Math.max(1, Math.min(12, Number(parts) || 1));
    const id = newId("enr");
    const start = today();
    mutate((d) => {
      d.enrollments.push({ id, studentId, groupId: sel.g.id, agreedPrice: p, enrolledAt: start, status: "active" });
      const each = round2(p / n);
      for (let k = 0; k < n; k++) {
        d.installments.push({ id: newId("ins"), enrollmentId: id, dueDate: addMonths(start, k), amount: k === n - 1 ? round2(p - each * (n - 1)) : each });
      }
      const s = d.students.find((x) => x.id === studentId);
      if (s) s.status = "active";
    });
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={t("Enroll in group")}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" onClick={save}>{t("Enroll")}</button></>}>
      <div className="space-y-4">
        <Field label={t("Course / group")} required>
          <select className="input" value={gid} onChange={(e) => { setGid(e.target.value); const o = options.find((x) => x.g.id === e.target.value); if (o) setPrice(String(o.c.price)); setErr(""); }}>
            {options.map(({ g, c, n }) => <option key={g.id} value={g.id}>{c.name} — {g.name} ({n}/{g.capacity}) · {fmtDate(g.startDate)}</option>)}
          </select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Agreed price")} required hint={sel ? t("Course price: {p}", { p: money(sel.c.price) }) : undefined}>
            <input className="input" type="number" min="0" value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
          <Field label={t("Installments")} hint={t("Split into monthly installments, starting today.")}>
            <select className="input" value={parts} onChange={(e) => setParts(e.target.value)}>
              {[1, 2, 3, 4, 6].map((n) => <option key={n} value={n}>{n === 1 ? t("Pay in full") : t("{n} monthly installments", { n })}</option>)}
            </select>
          </Field>
        </div>
        {err && <p className="text-sm text-red-600">{err}</p>}
      </div>
    </Modal>
  );
}

// ---------- Installment plan ----------

export function InstallmentPlanDialog({ open, onClose, enrollmentId }: { open: boolean; onClose: () => void; enrollmentId?: string }) {
  const db = useDb();
  const { t, money } = useI18n();
  const enrollOptions = db.enrollments
    .filter((e) => e.status !== "withdrawn")
    .map((e) => ({ e, info: enrollmentInfo(db, e), s: db.students.find((s) => s.id === e.studentId)! }))
    .sort((a, b) => a.s.name.localeCompare(b.s.name));
  const [eid, setEid] = useState(enrollmentId ?? enrollOptions[0]?.e.id ?? "");
  const sel = enrollOptions.find((o) => o.e.id === eid);
  const existing = (id: string) =>
    db.installments.filter((i) => i.enrollmentId === id).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((i) => ({ dueDate: i.dueDate, amount: String(i.amount) }));
  const [rows, setRows] = useState(() => (eid ? existing(eid) : []));
  const [err, setErr] = useState("");
  const total = round2(rows.reduce((s, r) => s + (Number(r.amount) || 0), 0));

  const save = () => {
    if (!sel) return;
    if (rows.some((r) => !r.dueDate || !(Number(r.amount) > 0))) return setErr(t("Every installment needs a date and an amount."));
    if (total !== sel.e.agreedPrice) return setErr(t("Installments add up to {a}, but the agreed price is {b}.", { a: money(total), b: money(sel.e.agreedPrice) }));
    mutate((d) => {
      d.installments = d.installments.filter((i) => i.enrollmentId !== sel.e.id);
      rows.forEach((r) => d.installments.push({ id: newId("ins"), enrollmentId: sel.e.id, dueDate: r.dueDate, amount: round2(Number(r.amount)) }));
    });
    onClose();
  };

  const split = (n: number) => {
    if (!sel) return;
    const p = sel.e.agreedPrice;
    const each = round2(p / n);
    setRows(Array.from({ length: n }, (_, k) => ({ dueDate: addMonths(sel.e.enrolledAt, k), amount: String(k === n - 1 ? round2(p - each * (n - 1)) : each) })));
  };

  return (
    <Modal open={open} onClose={onClose} wide title={t("Installment plan")}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" onClick={save}>{t("Save")}</button></>}>
      <div className="space-y-4">
        <Field label={t("Student and course")} required>
          <select className="input" value={eid} disabled={!!enrollmentId} onChange={(e) => { setEid(e.target.value); setRows(existing(e.target.value)); setErr(""); }}>
            {enrollOptions.map(({ e, info, s }) => <option key={e.id} value={e.id}>{s.name} — {info.courseName} · {info.groupName}</option>)}
          </select>
        </Field>
        {sel && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-slate-500">{t("Agreed price")}: <b className="text-slate-900 dark:text-slate-100">{money(sel.e.agreedPrice)}</b></span>
            <span className="ms-auto text-slate-500">{t("Split evenly:")}</span>
            {[1, 2, 3, 4, 6].map((n) => <button key={n} className="btn-secondary btn-sm" onClick={() => split(n)}>{n}</button>)}
          </div>
        )}
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-6 text-sm text-slate-500">{i + 1}.</span>
              <input className="input" type="date" value={r.dueDate} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, dueDate: e.target.value } : x)))} />
              <input className="input" type="number" min="0" step="0.01" value={r.amount} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
              <button className="icon-btn" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={t("Delete")}><Trash2 size={16} /></button>
            </div>
          ))}
          <button className="btn-ghost btn-sm" onClick={() => setRows([...rows, { dueDate: addMonths(rows.at(-1)?.dueDate ?? today(), rows.length ? 1 : 0), amount: "" }])}><Plus size={14} />{t("Add installment")}</button>
        </div>
        <div className={`text-sm ${sel && total === sel.e.agreedPrice ? "text-emerald-600" : "text-amber-600"}`}>{t("Total")}: {money(total)}</div>
        {err && <p className="text-sm text-red-600">{err}</p>}
      </div>
    </Modal>
  );
}

// ---------- Course ----------

export function CourseDialog({ open, onClose, course }: { open: boolean; onClose: () => void; course?: Course }) {
  const db = useDb();
  const { t } = useI18n();
  const nav = useNavigate();
  const [f, setF] = useState({
    name: course?.name ?? "",
    description: course?.description ?? "",
    price: String(course?.price ?? ""),
    durationWeeks: String(course?.durationWeeks ?? "8"),
    instructorId: course?.instructorId ?? "",
  });
  const [err, setErr] = useState("");
  const save = () => {
    if (!f.name.trim()) return setErr(t("Name is required."));
    if (!(Number(f.price) >= 0) || f.price === "") return setErr(t("Enter a valid price."));
    const data = { name: f.name.trim(), description: f.description.trim(), price: Number(f.price), durationWeeks: Number(f.durationWeeks) || 1, instructorId: f.instructorId || null };
    if (course) mutate((d) => Object.assign(d.courses.find((c) => c.id === course.id)!, data));
    else {
      const id = newId("crs");
      mutate((d) => d.courses.push({ id, ...data }));
      nav(`/courses/${id}`);
    }
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title={t(course ? "Edit course" : "Add course")}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" onClick={save}>{t("Save")}</button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Course name")} required className="sm:col-span-2"><input className="input" dir="auto" maxLength={200} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label={t("Description")} className="sm:col-span-2"><textarea className="input" rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label={t("Price (EGP)")} required><input className="input" type="number" min="0" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        <Field label={t("Duration (weeks)")}><input className="input" type="number" min="1" value={f.durationWeeks} onChange={(e) => setF({ ...f, durationWeeks: e.target.value })} /></Field>
        <Field label={t("Instructor")} className="sm:col-span-2">
          <select className="input" value={f.instructorId} onChange={(e) => setF({ ...f, instructorId: e.target.value })}>
            <option value="">{t("None")}</option>
            {db.instructors.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        </Field>
      </div>
      {err && <p className="mt-4 text-sm text-red-600">{err}</p>}
    </Modal>
  );
}

// ---------- Group ----------

export function GroupDialog({ open, onClose, courseId, group }: { open: boolean; onClose: () => void; courseId: string; group?: Group }) {
  const db = useDb();
  const { t, weekday } = useI18n();
  const course = db.courses.find((c) => c.id === courseId);
  const [f, setF] = useState({
    name: group?.name ?? "",
    instructorId: group?.instructorId ?? course?.instructorId ?? "",
    room: group?.room ?? "",
    capacity: String(group?.capacity ?? 16),
    startDate: group?.startDate ?? today(),
    endDate: group?.endDate ?? addMonths(today(), 2),
  });
  const [slots, setSlots] = useState<ClassSlot[]>(group?.schedule ?? [{ day: 0, start: "18:00", end: "20:00" }]);
  const [err, setErr] = useState("");
  const save = () => {
    if (!f.name.trim()) return setErr(t("Name is required."));
    if (f.endDate < f.startDate) return setErr(t("End date must be after the start date."));
    if (slots.some((s) => s.end <= s.start)) return setErr(t("Each class must end after it starts."));
    const data = { name: f.name.trim(), instructorId: f.instructorId || null, room: f.room.trim(), capacity: Number(f.capacity) || 1, startDate: f.startDate, endDate: f.endDate, schedule: slots };
    if (group) mutate((d) => Object.assign(d.groups.find((g) => g.id === group.id)!, data));
    else mutate((d) => d.groups.push({ id: newId("grp"), courseId, ...data }));
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} wide title={t(group ? "Edit group" : "Add group")}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" onClick={save}>{t("Save")}</button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Group name")} required><input className="input" dir="auto" maxLength={200} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label={t("Instructor")}>
          <select className="input" value={f.instructorId} onChange={(e) => setF({ ...f, instructorId: e.target.value })}>
            <option value="">{t("None")}</option>
            {db.instructors.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        </Field>
        <Field label={t("Room")}><input className="input" value={f.room} onChange={(e) => setF({ ...f, room: e.target.value })} /></Field>
        <Field label={t("Capacity")}><input className="input" type="number" min="1" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} /></Field>
        <Field label={t("Start date")}><input className="input" type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field>
        <Field label={t("End date")}><input className="input" type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></Field>
      </div>
      <div className="mt-5">
        <div className="label">{t("Weekly schedule")}</div>
        <div className="space-y-2">
          {slots.map((s, i) => (
            <div key={i} className="flex items-center gap-2">
              <select className="input" value={s.day} onChange={(e) => setSlots(slots.map((x, j) => (j === i ? { ...x, day: Number(e.target.value) } : x)))}>
                {[6, 0, 1, 2, 3, 4, 5].map((d) => <option key={d} value={d}>{weekday(d, "long")}</option>)}
              </select>
              <input className="input" type="time" value={s.start} onChange={(e) => setSlots(slots.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} />
              <input className="input" type="time" value={s.end} onChange={(e) => setSlots(slots.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} />
              <button className="icon-btn" onClick={() => setSlots(slots.filter((_, j) => j !== i))} aria-label={t("Delete")}><Trash2 size={16} /></button>
            </div>
          ))}
          <button className="btn-ghost btn-sm" onClick={() => setSlots([...slots, { day: 2, start: "18:00", end: "20:00" }])}><Plus size={14} />{t("Add class day")}</button>
        </div>
      </div>
      {err && <p className="mt-4 text-sm text-red-600">{err}</p>}
    </Modal>
  );
}

