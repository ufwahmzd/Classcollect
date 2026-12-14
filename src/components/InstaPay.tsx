import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Check, CheckCircle2, Copy, ExternalLink, Smartphone, X, Clock } from "lucide-react";
import { mutate, submitInstaPay, useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { enrollmentInfo, installmentsForEnrollment, newId, pendingInstaPay, round2 } from "../lib/logic";
import { today } from "../lib/dates";
import type { PaymentRequest } from "../lib/types";
import { Badge, Field, Modal } from "./ui";

// InstaPay has no public API for businesses to confirm transfers, so payments
// work in two steps: the student sends money in their InstaPay app and
// reports the transaction reference here; staff check it arrived in the
// center's account and approve it, which records a real payment and receipt.

export function RequestBadge({ r }: { r: PaymentRequest }) {
  const { t } = useI18n();
  if (r.status === "approved") return <Badge tone="green">{t("Confirmed")}</Badge>;
  if (r.status === "rejected") return <Badge tone="red">{t("Not accepted")}</Badge>;
  return <Badge tone="amber">{t("Waiting for confirmation")}</Badge>;
}

export function CopyRow({ label, value }: { label: string; value: string }) {
  const { t } = useI18n();
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <div className="text-xs text-slate-500">{label}</div>
        <div className="truncate font-semibold" dir="ltr">{value}</div>
      </div>
      <button type="button" className="btn-secondary btn-sm shrink-0" onClick={() => { navigator.clipboard?.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); }}>
        {done ? <Check size={14} /> : <Copy size={14} />}{t(done ? "Copied" : "Copy")}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- student

/** What a student can still pay by InstaPay, per course. */
export function payableEnrollments(db: ReturnType<typeof useDb>, studentId: string) {
  return db.enrollments
    .filter((e) => e.studentId === studentId && e.status !== "withdrawn")
    .map((e) => {
      const info = enrollmentInfo(db, e);
      const max = round2(info.balance - pendingInstaPay(db, e.id));
      const nextDue = installmentsForEnrollment(db, e.id).find((i) => i.remaining > 0);
      return { e, info, max, suggested: Math.min(max, nextDue ? nextDue.remaining : max) };
    })
    .filter((x) => x.max > 0);
}

export function PayWithInstaPay({ studentId, onClose }: { studentId: string; onClose: () => void }) {
  const db = useDb();
  const { t, money } = useI18n();
  const ip = db.center.instapay!;
  const options = useMemo(() => payableEnrollments(db, studentId), [db, studentId]);
  const student = db.students.find((s) => s.id === studentId);
  const [eid, setEid] = useState(options[0]?.e.id ?? "");
  const sel = options.find((o) => o.e.id === eid);
  const [amount, setAmount] = useState(String(options[0]?.suggested ?? ""));
  const [step, setStep] = useState<"send" | "report" | "done">("send");
  const [reference, setReference] = useState("");
  const [sender, setSender] = useState(student?.name ?? "");
  const [paidAt, setPaidAt] = useState(today());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const value = Number(amount);

  const toReport = () => {
    if (!sel) return;
    if (!(value > 0)) return setError(t("Enter a valid amount."));
    if (value > sel.max + 0.005) return setError(t("The amount is more than the remaining balance."));
    setError(null);
    setStep("report");
  };

  const submit = async () => {
    if (!sel) return;
    setBusy(true);
    const err = await submitInstaPay({ enrollmentId: sel.e.id, amount: round2(value), reference, senderName: sender, paidAt });
    setBusy(false);
    if (err) setError(t(err));
    else setStep("done");
  };

  const footer = step === "send"
    ? <><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" onClick={toReport} disabled={!sel}>{t("I've sent the money")}</button></>
    : step === "report"
      ? <><button className="btn-secondary" onClick={() => { setStep("send"); setError(null); }}>{t("Back")}</button><button className="btn-primary" disabled={busy} onClick={submit}>{t("Submit payment")}</button></>
      : <button className="btn-primary" onClick={onClose}>{t("Done")}</button>;

  return (
    <Modal open onClose={onClose} title={t("Pay with InstaPay")} footer={footer}>
      {step === "send" && (
        <div className="space-y-4">
          {options.length > 1 && (
            <Field label={t("Course")}>
              <select className="input" value={eid} onChange={(e) => { setEid(e.target.value); const o = options.find((x) => x.e.id === e.target.value); setAmount(String(o?.suggested ?? "")); }}>
                {options.map((o) => <option key={o.e.id} value={o.e.id}>{o.info.courseName} · {o.info.groupName}</option>)}
              </select>
            </Field>
          )}
          <Field label={t("Amount (EGP)")} hint={sel ? t("You can pay up to {max}.", { max: money(sel.max) }) : undefined}>
            <input className="input" type="number" inputMode="decimal" min="1" step="0.01" dir="ltr" value={amount} onChange={(e) => { setAmount(e.target.value); setError(null); }} />
          </Field>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 dark:border-slate-700 dark:bg-slate-800/50">
            <div className="pt-2 text-sm font-medium">{t("In your InstaPay app, send {amount} to:", { amount: money(value > 0 ? value : 0) })}</div>
            <div className="divide-y divide-slate-200 dark:divide-slate-700">
              <CopyRow label={t("InstaPay address")} value={ip.address} />
              {ip.phone && <CopyRow label={t("Mobile number")} value={ip.phone} />}
              {value > 0 && <CopyRow label={t("Amount")} value={String(round2(value))} />}
            </div>
            {ip.accountName && <p className="pb-2 text-xs text-slate-500">{t("The receiver's name should show as {name}.", { name: ip.accountName })}</p>}
          </div>
          {ip.link
            ? <a className="btn w-full bg-[#5b2d90] text-white hover:bg-[#4a2376]" href={ip.link} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} />{t("Open InstaPay")}</a>
            : <p className="flex gap-2 text-sm text-slate-600 dark:text-slate-300"><Smartphone size={18} className="shrink-0 text-brand-600" />{t("Open the InstaPay app, choose Send money, then Payment address, and paste the address above.")}</p>}
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
      )}

      {step === "report" && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">{t("Copy the details from the confirmation InstaPay showed you, so the center can find your transfer.")}</p>
          <Field label={t("Transaction reference")} required hint={t("Shown on the InstaPay success screen and in the app's transaction history.")}>
            <input className="input font-mono uppercase" dir="ltr" autoFocus maxLength={40} value={reference} onChange={(e) => { setReference(e.target.value); setError(null); }} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("Sent from (name on your account)")}><input className="input" dir="auto" maxLength={100} value={sender} onChange={(e) => setSender(e.target.value)} /></Field>
            <Field label={t("Date sent")}><input className="input" type="date" max={today()} value={paidAt} onChange={(e) => setPaidAt(e.target.value)} /></Field>
          </div>
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/50">{t("Amount")}: <b>{money(round2(value))}</b>{sel && <> · {sel.info.courseName}</>}</div>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
      )}

      {step === "done" && (
        <div className="py-2 text-center">
          <div className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10"><CheckCircle2 size={28} /></div>
          <h3 className="mt-4 text-lg font-semibold">{t("Payment submitted")}</h3>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t("{center} will check the transfer and confirm it. Your receipt appears under Payments once it's confirmed.", { center: db.center.name })}</p>
        </div>
      )}
    </Modal>
  );
}

/** The student's InstaPay reports and their status. */
export function MyInstaPayPayments({ studentId }: { studentId: string }) {
  const db = useDb();
  const { t, money, date } = useI18n();
  const list = db.paymentRequests.filter((r) => r.studentId === studentId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!list.length) return null;
  return (
    <div className="border-b border-slate-100 p-4 dark:border-slate-800">
      <h3 className="mb-2 font-semibold">{t("InstaPay payments")}</h3>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {list.map((r) => {
          const e = db.enrollments.find((x) => x.id === r.enrollmentId);
          const info = e ? enrollmentInfo(db, e) : null;
          const p = r.paymentId ? db.payments.find((x) => x.id === r.paymentId) : undefined;
          return (
            <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm">
              <span className="font-semibold">{money(r.amount)}</span>
              <span className="text-slate-500">{date(r.paidAt)}{info && <> · {info.courseName}</>}</span>
              <span className="font-mono text-xs text-slate-500" dir="ltr">{r.reference}</span>
              <span className="ms-auto flex items-center gap-2">
                <RequestBadge r={r} />
                {p && <Link to={`/receipt/${p.id}`} className="btn-secondary btn-sm">{t("Receipt")}</Link>}
              </span>
              {r.status === "rejected" && r.note && <p className="w-full text-xs text-red-600">{r.note}</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------- staff

/** InstaPay payments students reported, waiting for staff to check. */
export function InstaPayReview() {
  const db = useDb();
  const { t, money, date } = useI18n();
  const [rejecting, setRejecting] = useState<PaymentRequest | null>(null);
  const [approving, setApproving] = useState<PaymentRequest | null>(null);
  const pending = db.paymentRequests.filter((r) => r.status === "pending").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const dialogs = <>
    {approving && <ApproveDialog r={approving} onClose={() => setApproving(null)} />}
    {rejecting && <RejectDialog r={rejecting} onClose={() => setRejecting(null)} />}
  </>;
  // The dialogs stay at the same place in the tree when the last request is
  // handled, so the receipt confirmation isn't reset.
  return (
    <>
    {pending.length > 0 && <div className="card mb-6 border-amber-200 dark:border-amber-500/30">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
        <Clock size={18} className="text-amber-600" />
        <h2 className="font-semibold">{t("InstaPay payments to check")}</h2>
        <Badge tone="amber">{pending.length}</Badge>
        <p className="w-full text-sm text-slate-500">{t("Find each transfer in your bank or InstaPay app before approving. Approving records the payment and issues a receipt.")}</p>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>{t("Student")}</th><th>{t("Course")}</th><th>{t("Date sent")}</th><th>{t("Sent from")}</th><th>{t("Transaction reference")}</th><th className="num">{t("Amount")}</th><th /></tr></thead>
          <tbody>
            {pending.map((r) => {
              const s = db.students.find((x) => x.id === r.studentId);
              const e = db.enrollments.find((x) => x.id === r.enrollmentId);
              const info = e ? enrollmentInfo(db, e) : null;
              return (
                <tr key={r.id}>
                  <td>{s ? <Link className="font-medium hover:text-brand-600" to={`/students/${s.id}`}>{s.name}</Link> : "—"}</td>
                  <td>{info?.courseName}</td>
                  <td className="whitespace-nowrap">{date(r.paidAt)}</td>
                  <td dir="auto">{r.senderName || "—"}</td>
                  <td className="font-mono text-xs" dir="ltr" style={{ textAlign: "start" }}>{r.reference}</td>
                  <td className="num font-semibold">{money(r.amount)}</td>
                  <td className="text-end">
                    <div className="flex justify-end gap-2">
                      <button className="btn-primary btn-sm" onClick={() => setApproving(r)}><Check size={14} />{t("Approve")}</button>
                      <button className="btn-secondary btn-sm" onClick={() => setRejecting(r)}><X size={14} />{t("Reject")}</button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>}
    {dialogs}
    </>
  );
}

function ApproveDialog({ r, onClose }: { r: PaymentRequest; onClose: () => void }) {
  const db = useDb();
  const { t, money, date } = useI18n();
  const s = db.students.find((x) => x.id === r.studentId);
  const e = db.enrollments.find((x) => x.id === r.enrollmentId);
  const balance = e ? enrollmentInfo(db, e).balance : 0;
  const tooMuch = r.amount > balance + 0.005;
  const [done, setDone] = useState<string | null>(null);

  const approve = () => {
    let paymentId = "";
    mutate((d) => {
      paymentId = newId("pay");
      d.payments.push({ id: paymentId, receiptNo: d.center.nextReceiptNo++, enrollmentId: r.enrollmentId, amount: r.amount, date: r.paidAt, method: "instapay", notes: `InstaPay ${r.reference}` });
      const x = d.paymentRequests.find((y) => y.id === r.id)!;
      x.status = "approved";
      x.paymentId = paymentId;
      x.reviewedAt = new Date().toISOString();
    });
    setDone(paymentId);
  };

  const receipt = done ? db.payments.find((p) => p.id === done) : undefined;
  const current = db.paymentRequests.find((x) => x.id === r.id);
  if (!done && current?.status !== "pending") {
    return <Modal open onClose={onClose} title={t("Approve InstaPay payment")} footer={<button className="btn-primary" onClick={onClose}>{t("Close")}</button>}>
      <p className="text-sm">{t("This payment was already reviewed. Your screen has been refreshed.")}</p>
    </Modal>;
  }
  return (
    <Modal open onClose={onClose} title={t("Approve InstaPay payment")}
      footer={done
        ? <>{receipt && <Link className="btn-secondary" to={`/receipt/${receipt.id}`}>{t("Print receipt")}</Link>}<button className="btn-primary" onClick={onClose}>{t("Done")}</button></>
        : <><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" disabled={tooMuch} onClick={approve}>{t("Yes, I received it")}</button></>}>
      {done ? (
        <div className="flex gap-3 text-sm"><CheckCircle2 className="shrink-0 text-emerald-600" size={20} />{receipt ? t("Payment recorded. Receipt #{n}.", { n: receipt.receiptNo }) : t("Payment recorded.")}</div>
      ) : (
        <div className="space-y-3 text-sm">
          <p>{t("Only approve if you can see this transfer in your account:")}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
            <dt className="text-slate-500">{t("Student")}</dt><dd className="font-medium">{s?.name}</dd>
            <dt className="text-slate-500">{t("Amount")}</dt><dd className="font-semibold">{money(r.amount)}</dd>
            <dt className="text-slate-500">{t("Transaction reference")}</dt><dd className="font-mono" dir="ltr" style={{ textAlign: "start" }}>{r.reference}</dd>
            <dt className="text-slate-500">{t("Sent from")}</dt><dd dir="auto">{r.senderName || "—"}</dd>
            <dt className="text-slate-500">{t("Date sent")}</dt><dd>{date(r.paidAt)}</dd>
          </dl>
          {tooMuch && <p className="text-red-600">{t("This is more than the student's remaining balance ({b}). Reject it and record the right amount by hand.", { b: money(balance) })}</p>}
        </div>
      )}
    </Modal>
  );
}

function RejectDialog({ r, onClose }: { r: PaymentRequest; onClose: () => void }) {
  const { t } = useI18n();
  const [note, setNote] = useState("");
  const reject = () => {
    mutate((d) => {
      const x = d.paymentRequests.find((y) => y.id === r.id)!;
      x.status = "rejected";
      x.reviewedAt = new Date().toISOString();
      x.note = note.trim().slice(0, 300) || undefined;
      if (!x.note) delete x.note;
    });
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={t("Reject InstaPay payment")}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-danger" onClick={reject}>{t("Reject")}</button></>}>
      <Field label={t("Reason (the student sees this)")}>
        <textarea className="input" rows={2} maxLength={300} placeholder={t("e.g. We couldn't find this transfer. Please check the reference.")} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Modal>
  );
}

/** Number of InstaPay payments waiting, for the menu badge. */
export function usePendingInstaPay() {
  const db = useDb();
  return db.paymentRequests.filter((r) => r.status === "pending").length;
}
