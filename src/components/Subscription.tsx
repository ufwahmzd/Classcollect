import { useState } from "react";
import { AlertTriangle, Check, CheckCircle2, Clock, ExternalLink, Smartphone, XCircle } from "lucide-react";
import { requestSubscription, useAppState, useBilling, useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { activeStudents, effectivePlan, PLANS, SUB_MONTHS, subscriptionPeriod } from "../lib/logic";
import { daysBetween, today } from "../lib/dates";
import { roleOf } from "../lib/roles";
import type { PaidPlan, PlanId, SubscriptionRequest } from "../lib/types";
import { Badge, Field, Modal } from "./ui";
import { CopyRow } from "./InstaPay";

// Centers pay ClassCollect for a plan the same way students pay their center:
// the owner sends the money with InstaPay and reports the transaction
// reference; a ClassCollect admin checks it arrived and approves it, which
// extends the plan (see cc_review_subscription in supabase/schema.sql).

export const PLAN_NAME: Record<PlanId, string> = { free: "Free", starter: "Starter", growth: "Growth", pro: "Pro" };

const FEATURES: Record<PlanId, string[]> = {
  free: ["Up to 25 active students", "1 staff account", "Payments and receipts"],
  starter: ["Up to 150 active students", "5 staff accounts", "Installments and reports", "Student portal"],
  growth: ["Up to 1,000 active students", "Unlimited staff", "Everything in Starter", "Priority support"],
  pro: ["Up to 5,000 active students", "Unlimited staff", "Everything in Growth", "For large centers"],
};

export function SubscriptionStatusBadge({ r }: { r: SubscriptionRequest }) {
  const { t } = useI18n();
  if (r.status === "approved") return <Badge tone="green">{t("Confirmed")}</Badge>;
  if (r.status === "rejected") return <Badge tone="red">{t("Not accepted")}</Badge>;
  return <Badge tone="amber">{t("Waiting for confirmation")}</Badge>;
}

/** "Starter · 3 months" */
export function useSubLabel() {
  const { t } = useI18n();
  return (r: Pick<SubscriptionRequest, "plan" | "months">) =>
    `${t(PLAN_NAME[r.plan])} · ${t(r.months === 1 ? "1 month" : "{n} months", { n: r.months })}`;
}

/** Settings → Subscription: the center's plan, paying for one, and past payments. */
export function SubscriptionTab() {
  const db = useDb();
  const { user } = useAppState();
  const billing = useBilling();
  const { t, money, num, date } = useI18n();
  const isOwner = roleOf(db, user) === "owner";
  const [paying, setPaying] = useState<PaidPlan | null>(null);

  const T = today();
  const plan = effectivePlan(db.center, T);
  const limit = PLANS[plan].maxStudents;
  const active = activeStudents(db);
  const lapsed = db.center.plan !== "free" && plan === "free" && db.center.paidUntil;
  const daysLeft = plan !== "free" && db.center.paidUntil ? daysBetween(T, db.center.paidUntil) : null;
  const requests = billing?.requests ?? [];
  const pending = requests.find((r) => r.status === "pending");
  const lastRejected = !pending && requests[0]?.status === "rejected" ? requests[0] : undefined;
  const canPay = isOwner && !!billing?.instapay && !pending;
  const label = useSubLabel();

  return (
    <>
      <div className="mb-6 rounded-xl bg-slate-50 p-4 dark:bg-slate-800/50" data-testid="plan-status">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>{t("Current plan")}: <b className="text-slate-900 dark:text-white">{t(PLAN_NAME[plan])}</b>
            {daysLeft !== null && <span className="text-slate-500"> · {t("paid until {date}", { date: date(db.center.paidUntil!) })}</span>}
          </span>
          <span>{t("Active students")}: <b>{num(active)}</b> / {num(limit)}</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
          <div className={`h-full rounded-full ${active > limit ? "bg-red-500" : "bg-brand-600"}`} style={{ width: `${Math.min(100, (active / limit) * 100)}%` }} />
        </div>
        {daysLeft !== null && daysLeft <= 7 && (
          <p className="mt-3 flex gap-2 text-sm text-amber-700 dark:text-amber-300"><Clock size={16} className="mt-0.5 shrink-0" />
            {t(daysLeft === 0 ? "Your {plan} plan ends today. Renew it to keep its limits." : "Your {plan} plan ends in {n} days. Renew it to keep its limits.", { plan: t(PLAN_NAME[plan]), n: daysLeft })}</p>
        )}
        {lapsed && (
          <p className="mt-3 flex gap-2 text-sm text-red-700 dark:text-red-300"><AlertTriangle size={16} className="mt-0.5 shrink-0" />
            {t("Your {plan} plan ended on {date}. You're on the Free plan until you renew.", { plan: t(PLAN_NAME[db.center.plan]), date: date(db.center.paidUntil!) })}</p>
        )}
        {active > limit && (
          <p className="mt-3 flex gap-2 text-sm text-red-700 dark:text-red-300"><AlertTriangle size={16} className="mt-0.5 shrink-0" />
            {t("You have more active students than your plan allows. Existing students keep working, but you can't add or reactivate students until you upgrade.")}</p>
        )}
      </div>

      {pending && (
        <div className="mb-6 flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm dark:border-amber-500/30 dark:bg-amber-500/10" data-testid="sub-pending">
          <Clock size={18} className="mt-0.5 shrink-0 text-amber-700 dark:text-amber-400" />
          <div>
            <div className="font-medium">{t("Your payment is waiting for ClassCollect to confirm it")}</div>
            <div className="mt-0.5 text-slate-600 dark:text-slate-300">{money(pending.amount)} · {label(pending)} · <span className="font-mono" dir="ltr">{pending.reference}</span></div>
            <div className="mt-0.5 text-slate-600 dark:text-slate-300">{t("Your plan changes as soon as it's confirmed.")}</div>
          </div>
        </div>
      )}
      {lastRejected && (
        <div className="mb-6 flex gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm dark:border-red-500/30 dark:bg-red-500/10">
          <XCircle size={18} className="mt-0.5 shrink-0 text-red-600" />
          <div>
            <div className="font-medium">{t("ClassCollect couldn't confirm your last payment")}</div>
            <div className="mt-0.5 text-slate-600 dark:text-slate-300">{money(lastRejected.amount)} · <span className="font-mono" dir="ltr">{lastRejected.reference}</span>{lastRejected.note && <> · {lastRejected.note}</>}</div>
          </div>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {(["free", "starter", "growth", "pro"] as const).map((p) => {
          const current = plan === p;
          const tooSmall = active > PLANS[p].maxStudents;
          return (
            <div key={p} data-testid={`plan-${p}`} className={`flex flex-col rounded-xl border p-5 ${current ? "border-brand-600 ring-2 ring-brand-600/20" : "border-slate-200 dark:border-slate-800"}`}>
              <div className="flex items-center justify-between"><h3 className="text-lg font-semibold">{t(PLAN_NAME[p])}</h3>{current && <Badge tone="indigo">{t("Current")}</Badge>}</div>
              <div className="mt-2"><span className="text-3xl font-bold whitespace-nowrap">{money(PLANS[p].price)}</span> <span className="text-slate-500">/ {t("month")}</span></div>
              <ul className="mt-4 flex-1 space-y-2 text-sm">
                {FEATURES[p].map((f) => <li key={f} className="flex gap-2"><Check size={16} className="mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-400" />{t(f)}</li>)}
              </ul>
              {p === "free" ? (
                <p className="mt-5 text-xs text-slate-500">{t("Centers go back to Free when a paid plan ends.")}</p>
              ) : (
                <button className={`${current ? "btn-secondary" : "btn-primary"} mt-5 w-full`} disabled={!canPay || tooSmall}
                  title={tooSmall ? t("You have more active students than this plan allows.") : undefined}
                  onClick={() => setPaying(p)}>
                  {current ? t("Renew {plan}", { plan: t(PLAN_NAME[p]) }) : t("Switch to {plan}", { plan: t(PLAN_NAME[p]) })}
                </button>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-sm text-slate-500">
        {!billing?.instapay ? t("Paying for a plan online isn't available yet. Please contact ClassCollect.")
          : !isOwner ? t("Only an owner can pay for the subscription.")
          : t("Pay with InstaPay. Your plan changes once ClassCollect confirms the transfer.")}
      </p>

      {requests.length > 0 && (
        <div className="mt-8">
          <h3 className="mb-3 font-semibold">{t("Subscription payments")}</h3>
          <div className="table-wrap rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="table" data-testid="sub-history">
              <thead><tr><th>{t("Date sent")}</th><th>{t("Plan")}</th><th>{t("Transaction reference")}</th><th className="num">{t("Amount")}</th><th>{t("Status")}</th><th>{t("Covers")}</th></tr></thead>
              <tbody>
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap">{date(r.paidAt)}</td>
                    <td className="whitespace-nowrap">{label(r)}</td>
                    <td className="font-mono text-xs" dir="ltr" style={{ textAlign: "start" }}>{r.reference}</td>
                    <td className="num font-semibold">{money(r.amount)}</td>
                    <td><SubscriptionStatusBadge r={r} /></td>
                    <td className="text-sm text-slate-500">
                      {r.periodFrom && r.periodTo ? `${date(r.periodFrom)} – ${date(r.periodTo)}` : r.status === "rejected" ? r.note ?? "—" : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {paying && <PayForPlan plan={paying} onClose={() => setPaying(null)} />}
    </>
  );
}

function PayForPlan({ plan, onClose }: { plan: PaidPlan; onClose: () => void }) {
  const db = useDb();
  const billing = useBilling();
  const { t, money, date } = useI18n();
  const ip = billing?.instapay;
  const [months, setMonths] = useState<number>(1);
  const [step, setStep] = useState<"send" | "report" | "done">("send");
  const [reference, setReference] = useState("");
  const [sender, setSender] = useState(db.center.name);
  const [paidAt, setPaidAt] = useState(today());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const amount = PLANS[plan].price * months;
  const current = effectivePlan(db.center);
  const period = subscriptionPeriod(db.center, plan, months);

  const submit = async () => {
    setBusy(true);
    const err = await requestSubscription({ plan, months, reference, senderName: sender, paidAt });
    setBusy(false);
    if (err) setError(t(err));
    else setStep("done");
  };

  const footer = step === "send"
    ? <><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" disabled={!ip} onClick={() => { setError(null); setStep("report"); }}>{t("I've sent the money")}</button></>
    : step === "report"
      ? <><button className="btn-secondary" onClick={() => { setStep("send"); setError(null); }}>{t("Back")}</button><button className="btn-primary" disabled={busy} onClick={submit}>{t("Submit payment")}</button></>
      : <button className="btn-primary" onClick={onClose}>{t("Done")}</button>;

  return (
    <Modal open onClose={onClose} title={t("Pay for the {plan} plan", { plan: t(PLAN_NAME[plan]) })} footer={footer}>
      {step === "send" && ip && (
        <div className="space-y-4">
          {/* Not a <Field>: a label around several buttons would click the first one. */}
          <div>
            <span className="label" id="sub-months">{t("How long")}</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-labelledby="sub-months">
              {SUB_MONTHS.map((m) => (
                <button key={m} type="button" role="radio" aria-checked={months === m} onClick={() => setMonths(m)}
                  className={`rounded-lg border px-3 py-2 text-sm ${months === m ? "border-brand-600 bg-brand-50 font-semibold text-brand-700 dark:bg-brand-600/20 dark:text-white" : "border-slate-200 hover:border-slate-300 dark:border-slate-700"}`}>
                  {t(m === 1 ? "1 month" : "{n} months", { n: m })}
                  <span className="block text-xs font-normal text-slate-500">{money(PLANS[plan].price * m)}</span>
                </button>
              ))}
            </div>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {t("If it's confirmed today, it covers {from} – {to}.", { from: date(period.from), to: date(period.to) })}
            {current !== "free" && current !== plan && <> {t("Your {plan} plan ends when the new one starts; the days left on it aren't refunded.", { plan: t(PLAN_NAME[current]) })}</>}
          </p>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 dark:border-slate-700 dark:bg-slate-800/50">
            <div className="pt-2 text-sm font-medium">{t("In your InstaPay app, send {amount} to:", { amount: money(amount) })}</div>
            <div className="divide-y divide-slate-200 dark:divide-slate-700">
              <CopyRow label={t("InstaPay address")} value={ip.address} />
              {ip.phone && <CopyRow label={t("Mobile number")} value={ip.phone} />}
              <CopyRow label={t("Amount")} value={String(amount)} />
            </div>
            {ip.accountName && <p className="pb-2 text-xs text-slate-500">{t("The receiver's name should show as {name}.", { name: ip.accountName })}</p>}
          </div>
          {ip.link
            ? <a className="btn w-full bg-[#5b2d90] text-white hover:bg-[#4a2376]" href={ip.link} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} />{t("Open InstaPay")}</a>
            : <p className="flex gap-2 text-sm text-slate-600 dark:text-slate-300"><Smartphone size={18} className="shrink-0 text-brand-600" />{t("Open the InstaPay app, choose Send money, then Payment address, and paste the address above.")}</p>}
        </div>
      )}

      {step === "report" && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">{t("Copy the details from the confirmation InstaPay showed you, so ClassCollect can find your transfer.")}</p>
          <Field label={t("Transaction reference")} required hint={t("Shown on the InstaPay success screen and in the app's transaction history.")}>
            <input className="input font-mono uppercase" dir="ltr" autoFocus maxLength={40} value={reference} onChange={(e) => { setReference(e.target.value); setError(null); }} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("Sent from (name on your account)")}><input className="input" dir="auto" maxLength={100} value={sender} onChange={(e) => setSender(e.target.value)} /></Field>
            <Field label={t("Date sent")}><input className="input" type="date" max={today()} value={paidAt} onChange={(e) => setPaidAt(e.target.value)} /></Field>
          </div>
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/50">{t("Amount")}: <b>{money(amount)}</b> · {t(PLAN_NAME[plan])} · {t(months === 1 ? "1 month" : "{n} months", { n: months })}</div>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
      )}

      {step === "done" && (
        <div className="py-2 text-center">
          <div className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-50 text-emerald-700 dark:text-emerald-400 dark:bg-emerald-500/10"><CheckCircle2 size={28} /></div>
          <h3 className="mt-4 text-lg font-semibold">{t("Payment submitted")}</h3>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t("ClassCollect will check the transfer and switch your plan once it's confirmed.")}</p>
        </div>
      )}
    </Modal>
  );
}
