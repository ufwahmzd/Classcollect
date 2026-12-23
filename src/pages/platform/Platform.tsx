import { useState } from "react";
import { Bot, Building2, Check, CheckCircle2, Clock, LogOut, Pencil, TrendingUp, X } from "lucide-react";
import { connectWhatsApp, reviewSubscription, savePlatformInstaPay, setCenterPlan, signOut, useAppState, usePlatform } from "../../lib/store";
import { useI18n } from "../../lib/i18n";
import { effectivePlan, PLANS, subscriptionPeriod } from "../../lib/logic";
import { addMonths, today } from "../../lib/dates";
import { waCheck } from "../../lib/cloud";
import type { InstaPaySettings, PlanId, PlatformCenter, SubscriptionRequest, WaCheck } from "../../lib/types";
import { Badge, Empty, Field, Modal, PageHeader, StatCard, Tabs } from "../../components/ui";
import { LangButton, ThemeButton } from "../../components/Layout";
import { InstallButton } from "../../components/Install";
import { Logo } from "../../components/Logo";
import { PLAN_NAME, SubscriptionStatusBadge, useSubLabel } from "../../components/Subscription";

// The ClassCollect admin page: for the people who run ClassCollect itself,
// not for a training center. They check the InstaPay transfers centers send
// for their plan, see every center, and set where centers pay.

type Tab = "check" | "centers" | "history" | "settings";

/** On its own page, for an admin account that isn't part of any center. */
export function PlatformStandalone() {
  const { t } = useI18n();
  return (
    <div className="min-h-svh">
      <header className="sticky top-0 z-20 px-3 pt-3 sm:px-4">
        <div className="glass mx-auto flex h-14 max-w-7xl items-center gap-3 rounded-2xl px-3">
          <Logo small />
          <span className="hidden sm:block"><Badge tone="indigo">{t("Admin")}</Badge></span>
          <div className="ms-auto flex items-center gap-2">
            <InstallButton compact />
            <ThemeButton />
            <LangButton className="px-3" compact />
            <button className="icon-btn size-9" onClick={signOut} aria-label={t("Sign out")} title={t("Sign out")}><LogOut size={18} /></button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        <PlatformAdmin />
      </main>
    </div>
  );
}

export default function PlatformAdmin() {
  const p = usePlatform();
  const { t, money, num } = useI18n();
  const [tab, setTab] = useState<Tab>("check");
  if (!p) return <Empty>{t("Only ClassCollect admins can do this.")}</Empty>;

  const T = today();
  const pending = p.requests.filter((r) => r.status === "pending").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const reviewed = p.requests.filter((r) => r.status !== "pending");
  const paying = p.centers.filter((c) => effectivePlan(c, T) !== "free");
  // Monthly recurring revenue: what the paying centers' plans are worth per month.
  const mrr = paying.reduce((s, c) => s + PLANS[effectivePlan(c, T)].price, 0);
  const thisMonth = T.slice(0, 7);
  const collected = p.requests.filter((r) => r.status === "approved" && (r.reviewedAt ?? "").slice(0, 7) === thisMonth).reduce((s, r) => s + r.amount, 0);

  return (
    <>
      <PageHeader title={t("ClassCollect admin")} subtitle={t("Subscription payments from training centers, and every center's plan")} />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={t("Payments to check")} value={num(pending.length)} icon={<Clock size={20} />} tone={pending.length ? "amber" : "green"} />
        <StatCard label={t("Centers")} value={num(p.centers.length)} icon={<Building2 size={20} />} tone="sky" hint={t("{n} on a paid plan", { n: num(paying.length) })} />
        <StatCard label={t("Monthly recurring revenue")} value={money(mrr)} icon={<TrendingUp size={20} />} tone="indigo" hint={t("What the paid plans running today bring in per month")} />
        <StatCard label={t("Collected this month")} value={money(collected)} icon={<CheckCircle2 size={20} />} tone="green" hint={t("Subscription payments approved this month")} />
      </div>
      <div className="card">
        <Tabs value={tab} onChange={setTab} tabs={[
          { key: "check", label: t("Payments to check"), count: pending.length },
          { key: "centers", label: t("Centers"), count: p.centers.length },
          { key: "history", label: t("Payment history") },
          { key: "settings", label: t("Payment settings") },
        ]} />
        {tab === "check" && <PendingList list={pending} centers={p.centers} />}
        {tab === "centers" && <CenterList centers={p.centers} />}
        {tab === "history" && <History list={reviewed} />}
        {tab === "settings" && <div className="p-5"><PaymentSettings initial={p.settings.instapay} /></div>}
      </div>
    </>
  );
}

function PendingList({ list, centers }: { list: SubscriptionRequest[]; centers: PlatformCenter[] }) {
  const { t, money, date } = useI18n();
  const label = useSubLabel();
  const [approving, setApproving] = useState<SubscriptionRequest | null>(null);
  const [rejecting, setRejecting] = useState<SubscriptionRequest | null>(null);
  return (
    <>
      {list.length === 0 ? <Empty>{t("No payments waiting. New ones show up here when a center reports an InstaPay transfer.")}</Empty> : (
        <>
          <p className="px-5 pt-4 text-sm text-slate-500">{t("Find each transfer in your bank or InstaPay app before approving. Approving switches the center to the plan it paid for.")}</p>
          <div className="table-wrap">
            <table className="table" data-testid="sub-pending-list">
              <thead><tr><th>{t("Center")}</th><th>{t("Plan")}</th><th>{t("Date sent")}</th><th>{t("Sent from")}</th><th>{t("Transaction reference")}</th><th className="num">{t("Amount")}</th><th /></tr></thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id}>
                    <td className="font-medium" dir="auto">{r.centerName}</td>
                    <td className="whitespace-nowrap">{label(r)}</td>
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
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {approving && <ApproveDialog r={approving} center={centers.find((c) => c.id === approving.centerId)} onClose={() => setApproving(null)} />}
      {rejecting && <RejectDialog r={rejecting} onClose={() => setRejecting(null)} />}
    </>
  );
}

function ApproveDialog({ r, center, onClose }: { r: SubscriptionRequest; center?: PlatformCenter; onClose: () => void }) {
  const { t, money, date } = useI18n();
  const label = useSubLabel();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ to: string } | null>(null);
  const period = center ? subscriptionPeriod(center, r.plan, r.months) : null;

  const approve = async () => {
    setBusy(true);
    const err = await reviewSubscription(r.id, true, "");
    setBusy(false);
    if (err) setError(t(err));
    else setDone({ to: period?.to ?? "" });
  };

  return (
    <Modal open onClose={onClose} title={t("Approve subscription payment")}
      footer={done
        ? <button className="btn-primary" onClick={onClose}>{t("Done")}</button>
        : <><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" disabled={busy} onClick={approve}>{t("Yes, I received it")}</button></>}>
      {done ? (
        <div className="flex gap-3 text-sm"><CheckCircle2 className="shrink-0 text-emerald-700 dark:text-emerald-400" size={20} />
          {t("Approved. {center} is on the {plan} plan until {date}.", { center: r.centerName ?? "", plan: t(PLAN_NAME[r.plan]), date: done.to ? date(done.to) : "" })}</div>
      ) : (
        <div className="space-y-3 text-sm">
          <p>{t("Only approve if you can see this transfer in your account:")}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
            <dt className="text-slate-500">{t("Center")}</dt><dd className="font-medium" dir="auto">{r.centerName}</dd>
            <dt className="text-slate-500">{t("Plan")}</dt><dd>{label(r)}</dd>
            <dt className="text-slate-500">{t("Amount")}</dt><dd className="font-semibold">{money(r.amount)}</dd>
            <dt className="text-slate-500">{t("Transaction reference")}</dt><dd className="font-mono" dir="ltr" style={{ textAlign: "start" }}>{r.reference}</dd>
            <dt className="text-slate-500">{t("Sent from")}</dt><dd dir="auto">{r.senderName || "—"}</dd>
            <dt className="text-slate-500">{t("Date sent")}</dt><dd>{date(r.paidAt)}</dd>
          </dl>
          {period && <p className="text-slate-600 dark:text-slate-300">{t("The center will be on the {plan} plan from {from} to {to}.", { plan: t(PLAN_NAME[r.plan]), from: date(period.from), to: date(period.to) })}</p>}
          {error && <p className="text-red-600">{error}</p>}
        </div>
      )}
    </Modal>
  );
}

function RejectDialog({ r, onClose }: { r: SubscriptionRequest; onClose: () => void }) {
  const { t } = useI18n();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reject = async () => {
    setBusy(true);
    const err = await reviewSubscription(r.id, false, note);
    setBusy(false);
    if (err) setError(t(err));
    else onClose();
  };
  return (
    <Modal open onClose={onClose} title={t("Reject subscription payment")}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-danger" disabled={busy} onClick={reject}>{t("Reject")}</button></>}>
      <Field label={t("Reason (the center sees this)")}>
        <textarea className="input" rows={2} maxLength={300} placeholder={t("e.g. We couldn't find this transfer. Please check the reference.")} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
    </Modal>
  );
}

function PlanCell({ c }: { c: PlatformCenter }) {
  const { t, date } = useI18n();
  const plan = effectivePlan(c);
  if (plan !== "free") return <span className="flex flex-wrap items-center gap-2"><Badge tone="indigo">{t(PLAN_NAME[plan])}</Badge><span className="text-xs text-slate-500">{t("until {date}", { date: date(c.paidUntil!) })}</span></span>;
  if (c.plan !== "free" && c.paidUntil) return <span className="flex flex-wrap items-center gap-2"><Badge tone="red">{t("Ended")}</Badge><span className="text-xs text-slate-500">{t("{plan} until {date}", { plan: t(PLAN_NAME[c.plan]), date: date(c.paidUntil) })}</span></span>;
  return <Badge>{t("Free")}</Badge>;
}

function CenterList({ centers }: { centers: PlatformCenter[] }) {
  const { t, num, date } = useI18n();
  const [editing, setEditing] = useState<PlatformCenter | null>(null);
  const [phone, setPhone] = useState<PlatformCenter | null>(null);
  if (!centers.length) return <Empty>{t("No training centers have signed up yet.")}</Empty>;
  return (
    <>
      <div className="table-wrap">
        <table className="table" data-testid="center-list">
          <thead><tr><th>{t("Center")}</th><th>{t("Owner")}</th><th>{t("Plan")}</th><th className="num">{t("Active students")}</th><th>{t("WhatsApp")}</th><th>{t("Joined")}</th><th /></tr></thead>
          <tbody>
            {centers.map((c) => {
              const limit = PLANS[effectivePlan(c)].maxStudents;
              return (
                <tr key={c.id}>
                  <td><div className="font-medium" dir="auto">{c.name}</div>{c.phone && <div className="text-xs text-slate-500" dir="ltr" style={{ textAlign: "start" }}>{c.phone}</div>}</td>
                  <td>{c.owners.map((o) => <div key={o.email}><span dir="auto">{o.name}</span> <span className="text-xs text-slate-500" dir="ltr">{o.email}</span></div>)}</td>
                  <td><PlanCell c={c} /></td>
                  <td className={`num ${c.activeStudents > limit ? "font-semibold text-red-600" : ""}`}>{num(c.activeStudents)} / {num(limit)}{c.activeStudents > limit && <div className="text-xs">{t("Over the limit")}</div>}</td>
                  <td>{c.whatsapp?.phoneId
                    ? <><Badge tone={c.whatsapp.enabled ? "green" : "amber"}>{t(c.whatsapp.enabled ? "Answering" : "Not answering")}</Badge><div className="mt-1 text-xs text-slate-500">{t("{n} of {total} conversations", { n: num(c.whatsapp.conversations), total: num(c.whatsapp.limit) })}</div></>
                    : <span className="text-slate-500">—</span>}</td>
                  <td className="whitespace-nowrap">{date(c.createdAt.slice(0, 10))}</td>
                  <td className="text-end"><div className="flex flex-wrap justify-end gap-2">
                    <button className="btn-secondary btn-sm" onClick={() => setPhone(c)} data-testid="wa-connect"><Bot size={14} />{t("WhatsApp")}</button>
                    <button className="btn-secondary btn-sm" onClick={() => setEditing(c)}><Pencil size={14} />{t("Change plan")}</button>
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editing && <PlanDialog c={editing} onClose={() => setEditing(null)} />}
      {phone && <WhatsAppDialog c={phone} onClose={() => setPhone(null)} />}
    </>
  );
}

/** What each part of the setup is called when it is checked (see docs/whatsapp.md). */
const CHECKS: Record<string, string> = {
  ANTHROPIC_API_KEY: "Claude key saved", WHATSAPP_TOKEN: "WhatsApp access key saved", WHATSAPP_APP_SECRET: "Meta app secret saved",
  WHATSAPP_VERIFY_TOKEN: "Verify token saved", WHATSAPP_ALERT_TEMPLATE: "Template for notices to reception",
  registered: "Number registered", number: "Meta knows this number", subscribed: "Messages are sent to ClassCollect",
};

/** Connect a center's WhatsApp number to the assistant, and test the setup. */
function WhatsAppDialog({ c, onClose }: { c: PlatformCenter; onClose: () => void }) {
  const { t, num } = useI18n();
  const { mode } = useAppState();
  const w = c.whatsapp;
  const [f, setF] = useState({ phoneId: w?.phoneId ?? "", phone: w?.phone ?? "", limit: String(w?.limit ?? 250), accountId: "", pin: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checks, setChecks] = useState<WaCheck[] | null>(null);
  const digits = (v: string) => v.replace(/\D/g, "").slice(0, 30);
  const save = async () => {
    setBusy(true); setError(null);
    const err = await connectWhatsApp(c.id, f.phoneId, f.phone.trim(), Number(f.limit) || 0);
    setBusy(false);
    if (err) setError(t(err));
    else onClose();
  };
  const test = async () => {
    setBusy(true); setError(null); setChecks(null);
    const r = mode === "cloud" ? await waCheck(f.phoneId, f.accountId, f.pin) : "The demo isn't connected to WhatsApp.";
    setBusy(false);
    // Registering happens once; Meta allows only a few tries.
    setF((x) => ({ ...x, pin: "" }));
    if (typeof r === "string") setError(t(r));
    else setChecks(r);
  };
  return (
    <Modal open onClose={onClose} title={t("WhatsApp for {center}", { center: c.name })}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" disabled={busy} onClick={save} data-testid="wa-connect-save">{t("Save")}</button></>}>
      <div className="space-y-4">
        {w && <p className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/50">{t("This month: {n} conversations. Claude cost about ${cost}.", { n: num(w.conversations), cost: num(w.costUsd, 2) })}</p>}
        <Field label={t("Phone number ID")} hint={t("From Meta: WhatsApp → API Setup. Empty disconnects the center; its chats are kept.")}>
          <input className="input" dir="ltr" inputMode="numeric" value={f.phoneId} onChange={(e) => { setF({ ...f, phoneId: digits(e.target.value) }); setChecks(null); }} data-testid="wa-phone-id" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Number students see")}><input className="input" dir="ltr" type="tel" maxLength={40} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label={t("Conversations a month")} hint={t("One person over 24 hours counts once.")}><input className="input" dir="ltr" inputMode="numeric" value={f.limit} onChange={(e) => setF({ ...f, limit: digits(e.target.value).slice(0, 5) })} /></Field>
        </div>
        <Field label={t("WhatsApp Business Account ID")} hint={t("Only for the check: it also asks Meta to send this account's messages here.")}>
          <input className="input" dir="ltr" inputMode="numeric" value={f.accountId} onChange={(e) => setF({ ...f, accountId: digits(e.target.value) })} />
        </Field>
        <Field label={t("New PIN for a real number")} hint={t("Only the first time you connect a real number, not Meta's test number: choose 6 digits and write them down. The check then registers the number.")}>
          <input className="input" dir="ltr" inputMode="numeric" autoComplete="off" value={f.pin} onChange={(e) => setF({ ...f, pin: digits(e.target.value).slice(0, 6) })} data-testid="wa-pin" />
        </Field>
        <button className="btn-secondary" disabled={busy || !f.phoneId || (!!f.pin && f.pin.length < 6)} onClick={test} data-testid="wa-check">{t("Check the connection")}</button>
        {checks && <ul className="space-y-1.5 text-sm" data-testid="wa-checks">{checks.map((k) => (
          <li key={k.name} className="flex gap-2">
            {k.ok ? <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-label={t("Ready")} /> : <X size={17} className="mt-0.5 shrink-0 text-red-600" aria-label={t("Missing")} />}
            <span>{t(CHECKS[k.name] ?? k.name)}{k.detail && <span className="block text-xs text-slate-500" dir="auto">{t(k.detail)}</span>}</span>
          </li>))}</ul>}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </Modal>
  );
}

/** Set a center's plan by hand: a free trial, or fixing a mistake. */
function PlanDialog({ c, onClose }: { c: PlatformCenter; onClose: () => void }) {
  const { t } = useI18n();
  const current = effectivePlan(c);
  const [plan, setPlan] = useState<PlanId>(current === "free" ? "starter" : current);
  const [until, setUntil] = useState(current !== "free" && c.paidUntil ? c.paidUntil : addMonths(today(), 1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (plan !== "free" && !until) return setError(t("Choose the date the plan is paid until."));
    setBusy(true);
    const err = await setCenterPlan(c.id, plan, plan === "free" ? null : until);
    setBusy(false);
    if (err) setError(t(err));
    else onClose();
  };
  return (
    <Modal open onClose={onClose} title={t("Change plan for {center}", { center: c.name })}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" disabled={busy} onClick={save}>{t("Save")}</button></>}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">{t("Use this for a free trial or to fix a mistake. Payments a center reports are approved from Payments to check.")}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Plan")}>
            <select className="input" value={plan} onChange={(e) => setPlan(e.target.value as PlanId)}>
              {(["free", "starter", "growth", "pro"] as const).map((p) => <option key={p} value={p}>{t(PLAN_NAME[p])}</option>)}
            </select>
          </Field>
          {plan !== "free" && <Field label={t("Paid until")}><input className="input" type="date" min={today()} value={until} onChange={(e) => setUntil(e.target.value)} /></Field>}
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </Modal>
  );
}

function History({ list }: { list: SubscriptionRequest[] }) {
  const { t, money, date } = useI18n();
  const label = useSubLabel();
  if (!list.length) return <Empty>{t("No subscription payments reviewed yet.")}</Empty>;
  return (
    <div className="table-wrap">
      <table className="table" data-testid="sub-history-admin">
        <thead><tr><th>{t("Center")}</th><th>{t("Plan")}</th><th>{t("Date sent")}</th><th>{t("Transaction reference")}</th><th className="num">{t("Amount")}</th><th>{t("Status")}</th><th>{t("Covers")}</th></tr></thead>
        <tbody>
          {list.map((r) => (
            <tr key={r.id}>
              <td className="font-medium" dir="auto">{r.centerName}</td>
              <td className="whitespace-nowrap">{label(r)}</td>
              <td className="whitespace-nowrap">{date(r.paidAt)}</td>
              <td className="font-mono text-xs" dir="ltr" style={{ textAlign: "start" }}>{r.reference}</td>
              <td className="num font-semibold">{money(r.amount)}</td>
              <td><SubscriptionStatusBadge r={r} /></td>
              <td className="text-sm text-slate-500">{r.periodFrom && r.periodTo ? `${date(r.periodFrom)} – ${date(r.periodTo)}` : r.note ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Where centers send the money for their plan. */
function PaymentSettings({ initial }: { initial: InstaPaySettings }) {
  const { t } = useI18n();
  const [f, setF] = useState<InstaPaySettings>({ ...initial });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: Partial<typeof f>) => { setF({ ...f, ...k }); setMsg(null); };
  const save = async () => {
    setBusy(true);
    const err = await savePlatformInstaPay({ ...f, phone: f.phone.replace(/\s+/g, "") });
    setBusy(false);
    setMsg(err ? { ok: false, text: t(err) } : { ok: true, text: t("Saved") });
  };
  return (
    <div className="max-w-2xl">
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 size-4 accent-brand-600" checked={f.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        <span>
          <span className="font-medium">{t("Accept subscription payments by InstaPay")}</span>
          <span className="mt-0.5 block text-sm text-slate-500">{t("Center owners see these details in Settings → Subscription and report each transfer. You check it reached your account, then approve it.")}</span>
        </span>
      </label>
      {f.enabled && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label={t("InstaPay address")} required hint={t("For example classcollect@instapay")}><input className="input" dir="ltr" maxLength={100} value={f.address} onChange={(e) => set({ address: e.target.value })} /></Field>
          <Field label={t("Account holder name")} hint={t("Owners check this name before sending.")}><input className="input" dir="auto" maxLength={100} value={f.accountName} onChange={(e) => set({ accountName: e.target.value })} /></Field>
          <Field label={t("Mobile number (optional)")}><input className="input" dir="ltr" type="tel" maxLength={20} value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
          <Field label={t("InstaPay payment link (optional)")} hint={t("From the InstaPay app: your profile, then Share payment link.")}><input className="input" dir="ltr" maxLength={300} placeholder="https://ipn.eg/S/…" value={f.link} onChange={(e) => set({ link: e.target.value })} /></Field>
        </div>
      )}
      <div className="mt-4 flex items-center gap-3">
        <button className="btn-primary" disabled={busy} onClick={save}>{t("Save payment settings")}</button>
        {msg && <span className={`flex items-center gap-1 text-sm ${msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600"}`}>{msg.ok && <Check size={16} />}{msg.text}</span>}
      </div>
    </div>
  );
}
