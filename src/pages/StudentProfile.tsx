import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Pencil, Wallet, CalendarClock, CalendarCheck, Phone, Mail, Plus, Trash2, GraduationCap, Copy, Send, Printer, UserX } from "lucide-react";
import { mutate, useAppState, useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { attendanceFor, installmentsForEnrollment, studentEnrollments, studentTotals } from "../lib/logic";
import { PageHeader, StatCard, Tabs, Badge, Empty, Modal, confirmDialog } from "../components/ui";
import { ActiveBadge, InstallmentBadge } from "../components/bits";
import { ReportList } from "../components/Reports";
import { canWrite, roleOf } from "../lib/roles";
import { EnrollDialog, InstallmentPlanDialog, PaymentDialog, StudentDialog, METHOD_LABEL } from "../components/dialogs";
import { byId } from "../lib/lookup";
import { whatsappLink } from "../lib/reminders";

type Tab = "enrollments" | "payments" | "installments" | "attendance" | "reports";

export function BackLink({ to, label }: { to: string; label: string }) {
  const { lang } = useI18n();
  return (
    <Link to={to} className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">
      {lang === "ar" ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}{label}
    </Link>
  );
}

export default function StudentProfile() {
  const { id } = useParams();
  const db = useDb();
  const { t, money, date, num } = useI18n();
  const { user } = useAppState();
  const [tab, setTab] = useState<Tab>("enrollments");
  const [edit, setEdit] = useState(false);
  const [pay, setPay] = useState<{ enrollmentId?: string } | null>(null);
  const [enroll, setEnroll] = useState(false);
  const [plan, setPlan] = useState<string | null>(null);
  const [invite, setInvite] = useState(false);

  const s = byId(db.students, id);
  const enrolls = useMemo(() => (s ? studentEnrollments(db, s.id) : []), [db, s]);
  const totals = s ? studentTotals(db, s.id) : { fees: 0, paid: 0, balance: 0 };
  const att = s ? attendanceFor(db, s.id) : null;
  const enrollIds = enrolls.map((e) => e.enrollment.id);
  const payments = db.payments.filter((p) => enrollIds.includes(p.enrollmentId)).sort((a, b) => b.date.localeCompare(a.date));
  const insts = enrolls.flatMap((e) => installmentsForEnrollment(db, e.enrollment.id).map((i) => ({ ...i, info: e })));
  const sessions = db.sessions.filter((ses) => ses.marks[s?.id ?? ""]).sort((a, b) => b.date.localeCompare(a.date));

  if (!s) return <Empty>{t("Student not found.")} <Link to="/students" className="text-brand-600">{t("Back to students")}</Link></Empty>;

  const removeEnrollment = (eid: string) => {
    if (db.payments.some((p) => p.enrollmentId === eid)) {
      if (confirmDialog(t("This enrollment has payments, so it can't be deleted. Mark it as withdrawn instead?"))) {
        mutate((d) => { byId(d.enrollments, eid)!.status = "withdrawn"; });
      }
      return;
    }
    if (db.paymentRequests.some((r) => r.enrollmentId === eid && r.status === "pending")) return alert(t("There's an InstaPay payment waiting to be checked. Approve or reject it on the Payments page first."));
    if (!confirmDialog(t("Remove this enrollment?"))) return;
    mutate((d) => {
      d.enrollments = d.enrollments.filter((e) => e.id !== eid);
      d.installments = d.installments.filter((i) => i.enrollmentId !== eid);
    });
  };

  return (
    <>
      <PageHeader
        back={<BackLink to="/students" label={t("Students")} />}
        title={<span className="flex flex-wrap items-center gap-3">{s.name} <ActiveBadge status={s.status} /></span>}
        subtitle={
          <span className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <span className="inline-flex items-center gap-1.5" dir="ltr"><Phone size={14} />{s.phone}</span>
            {s.email && <span className="inline-flex items-center gap-1.5" dir="ltr"><Mail size={14} />{s.email}</span>}
            <span>{t("Student since {d}", { d: date(s.registeredAt) })}</span>
          </span>
        }
        actions={<>
          <button className="btn-secondary" onClick={() => setEdit(true)}><Pencil size={16} />{t("Edit")}</button>
          <button className="btn-primary" onClick={() => setPay({})}><Wallet size={16} />{t("Record payment")}</button>
        </>}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t("Total fees")} value={money(totals.fees)} icon={<Wallet size={20} />} tone="indigo" />
        <StatCard label={t("Paid")} value={money(totals.paid)} icon={<Wallet size={20} />} tone="green" />
        <StatCard label={t("Balance")} value={money(totals.balance)} icon={<CalendarClock size={20} />} tone="amber" />
        <StatCard label={t("Attendance %")} value={att?.rate == null ? "—" : `${num(att.rate, 1)}%`} icon={<CalendarCheck size={20} />} tone="sky"
          hint={att && att.total ? t("{a} / {b} sessions", { a: num(att.present + att.late), b: num(att.total) }) : undefined} />
      </div>

      <div className="card mt-6">
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          tabs={[
            { key: "enrollments", label: t("Enrollments"), count: enrolls.length },
            { key: "payments", label: t("Payments"), count: payments.length },
            { key: "installments", label: t("Installments"), count: insts.length },
            { key: "attendance", label: t("Attendance"), count: sessions.length },
            { key: "reports", label: t("Reports"), count: db.reports.filter((r) => r.studentId === id).length },
          ]}
        />

        {tab === "enrollments" && (
          <>
            <div className="flex justify-end p-4"><button className="btn-primary btn-sm" onClick={() => setEnroll(true)}><Plus size={14} />{t("Enroll in group")}</button></div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>{t("Course")}</th><th>{t("Enrolled on")}</th><th>{t("Status")}</th><th className="num">{t("Agreed price")}</th><th className="num">{t("Paid")}</th><th className="num">{t("Balance")}</th><th /></tr></thead>
                <tbody>
                  {enrolls.map((e) => (
                    <tr key={e.enrollment.id}>
                      <td><div className="font-medium">{e.courseName}</div><div className="text-xs text-slate-500">{e.groupName}</div></td>
                      <td className="whitespace-nowrap">{date(e.enrollment.enrolledAt)}</td>
                      <td><ActiveBadge status={e.enrollment.status} /></td>
                      <td className="num">{money(e.enrollment.agreedPrice)}</td>
                      <td className="num">{money(e.paid)}</td>
                      <td className="num font-semibold">{money(e.balance)}</td>
                      <td className="whitespace-nowrap text-end">
                        <button className="icon-btn" title={t("Record payment")} aria-label={t("Record payment")} onClick={() => setPay({ enrollmentId: e.enrollment.id })} disabled={e.balance <= 0}><Wallet size={16} /></button>
                        <button className="icon-btn" title={t("Installment plan")} aria-label={t("Installment plan")} onClick={() => setPlan(e.enrollment.id)}><CalendarClock size={16} /></button>
                        <button className="icon-btn hover:text-red-600" title={t("Delete")} aria-label={t("Delete")} onClick={() => removeEnrollment(e.enrollment.id)}><Trash2 size={16} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!enrolls.length && <Empty>{t("Not enrolled in any course yet.")}</Empty>}
            </div>
          </>
        )}

        {tab === "payments" && (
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
                      <td>{e?.courseName} <span className="text-slate-500">· {e?.groupName}</span></td>
                      <td>{t(METHOD_LABEL[p.method])}</td>
                      <td className="num font-semibold text-emerald-700 dark:text-emerald-400">{money(p.amount)}</td>
                      <td className="text-end"><Link className="icon-btn" to={`/receipt/${p.id}`} title={t("Receipt")} aria-label={t("Receipt")}><Printer size={16} /></Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!payments.length && <Empty>{t("No payments yet.")}</Empty>}
          </div>
        )}

        {tab === "installments" && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t("Course")}</th><th>{t("Due date")}</th><th className="num">{t("Amount")}</th><th className="num">{t("Paid")}</th><th className="num">{t("Remaining")}</th><th>{t("Status")}</th></tr></thead>
              <tbody>
                {insts.sort((a, b) => a.installment.dueDate.localeCompare(b.installment.dueDate)).map((i) => (
                  <tr key={i.installment.id}>
                    <td>{i.info.courseName} <span className="text-slate-500">· {i.info.groupName}</span></td>
                    <td className="whitespace-nowrap">{date(i.installment.dueDate)}{i.status === "overdue" && <div className="text-xs text-red-600">{t("{n} days late", { n: num(i.daysLate) })}</div>}</td>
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
        )}

        {tab === "reports" && <ReportList reports={db.reports.filter((r) => r.studentId === id)} canDelete={canWrite(roleOf(db, user), "reports", "delete")} />}
        {tab === "attendance" && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t("Date")}</th><th>{t("Course / group")}</th><th>{t("Status")}</th></tr></thead>
              <tbody>
                {sessions.map((ses) => {
                  const g = byId(db.groups, ses.groupId);
                  const c = byId(db.courses, g?.courseId);
                  const m = ses.marks[s.id];
                  return (
                    <tr key={ses.id}>
                      <td className="whitespace-nowrap">{date(ses.date, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</td>
                      <td>{c?.name} <span className="text-slate-500">· {g?.name}</span></td>
                      <td><Badge tone={m === "present" ? "green" : m === "late" ? "amber" : "red"}>{t(m === "present" ? "Present" : m === "late" ? "Late" : "Absent")}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!sessions.length && <Empty>{t("No attendance recorded yet.")}</Empty>}
          </div>
        )}
      </div>

      <PortalCard studentId={s.id} onInvite={() => setInvite(true)} />

      {edit && <StudentDialog open student={s} onClose={() => setEdit(false)} />}
      {pay && <PaymentDialog open studentId={s.id} enrollmentId={pay.enrollmentId} onClose={() => setPay(null)} />}
      {enroll && <EnrollDialog open studentId={s.id} onClose={() => setEnroll(false)} />}
      {plan && <InstallmentPlanDialog open enrollmentId={plan} onClose={() => setPlan(null)} />}
      {invite && <InviteDialog studentId={s.id} onClose={() => setInvite(false)} />}
    </>
  );
}

/** Sign-up link a student opens to create their portal account. */
function signupLink(email: string) {
  return `${location.origin}${location.pathname}#/portal/signup?email=${encodeURIComponent(email)}`;
}

function PortalCard({ studentId, onInvite }: { studentId: string; onInvite: () => void }) {
  const db = useDb();
  const { mode } = useAppState();
  const { t } = useI18n();
  const s = byId(db.students, studentId)!;
  const [copied, setCopied] = useState(false);
  const link = signupLink(s.email);
  const message = t("Hi {name}, {center} has invited you to the ClassCollect student portal to see your courses, payments and attendance. Set up your account here: {link}", { name: s.name.split(" ")[0], center: db.center.name, link });
  const whatsapp = whatsappLink(s.phone, message);

  const revoke = () => {
    if (!confirmDialog(t("Revoke portal access for {name}? They will be signed out right away.", { name: s.name }))) return;
    mutate((d) => {
      const x = byId(d.students, s.id)!;
      x.portal = "none";
      delete x.portalPassword;
    });
  };

  const badge = s.portal === "active"
    ? <Badge tone="green">{t("Active")}</Badge>
    : s.portal === "invited" ? <Badge tone="amber">{t("Invitation pending")}</Badge> : <Badge>{t("Not invited yet")}</Badge>;

  return (
    <div className="card mt-6">
      <div className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <div className="flex items-center gap-2 font-semibold"><GraduationCap size={20} className="text-brand-600" />{t("Student portal")} {badge}</div>
          <p className="mt-1 text-sm text-slate-500">{t("Let this student view their own courses, payments, receipts and attendance.")}</p>
        </div>
        {s.portal === "none"
          ? <button className="btn-primary" onClick={onInvite}><GraduationCap size={16} />{t("Invite to portal")}</button>
          : <button className="btn-secondary" onClick={revoke}><UserX size={16} />{t("Revoke access")}</button>}
      </div>

      {s.portal === "invited" && (
        <div className="space-y-3 border-t border-slate-100 p-5 dark:border-slate-800">
          <div className="text-sm">{t("Email")}: <b dir="ltr">{s.email}</b></div>
          <div>
            <div className="mb-1 text-sm text-slate-500">{t("Sign-up link")}</div>
            <code className="block overflow-x-auto rounded-lg bg-slate-100 px-3 py-2 text-xs whitespace-nowrap dark:bg-slate-800" dir="ltr">{link}</code>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary" onClick={() => { navigator.clipboard?.writeText(message); setCopied(true); }}><Copy size={16} />{t(copied ? "Copied" : "Copy invite message")}</button>
            {whatsapp && <a className="btn bg-emerald-600 text-white hover:bg-emerald-700" href={whatsapp} target="_blank" rel="noopener"><Send size={16} />{t("Send on WhatsApp")}</a>}
          </div>
          {mode === "demo" && <p className="text-xs text-slate-500">{t("Demo: the link works in this browser only, because demo data isn't shared between devices.")}</p>}
        </div>
      )}

      {s.portal === "active" && (
        <div className="border-t border-slate-100 px-5 py-4 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-400">
          {t("{name} signs in with {email}.", { name: s.name.split(" ")[0], email: s.email })}
        </div>
      )}
    </div>
  );
}

function InviteDialog({ studentId, onClose }: { studentId: string; onClose: () => void }) {
  const db = useDb();
  const { t } = useI18n();
  const s = byId(db.students, studentId)!;
  const [email, setEmail] = useState(s.email);
  const [err, setErr] = useState("");

  const invite = () => {
    const e = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(e)) return setErr(t("Enter a valid email address."));
    if (db.students.some((x) => x.id !== s.id && x.email.trim().toLowerCase() === e.toLowerCase()))
      return setErr(t("Another student already uses this email."));
    mutate((d) => {
      const x = byId(d.students, s.id)!;
      x.email = e;
      x.portal = "invited";
    });
    onClose();
  };

  return (
    <Modal open onClose={onClose} title={t("Invite to the student portal")}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" onClick={invite}>{t("Invite to portal")}</button></>}>
      <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">{t("The student creates an account with this email address. Their portal is read-only and shows only their own data.")}</p>
      <label className="block">
        <span className="label">{t("Student email")}<span className="text-red-500"> *</span></span>
        <input className="input" type="email" dir="ltr" value={email} onChange={(e) => { setEmail(e.target.value); setErr(""); }} onKeyDown={(e) => e.key === "Enter" && invite()} />
      </label>
      {err && <p className="mt-3 text-sm text-red-600">{err}</p>}
    </Modal>
  );
}
