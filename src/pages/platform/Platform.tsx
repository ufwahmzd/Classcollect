import { useState } from "react";
import { Bot, Building2, CheckCircle2, LogOut, Users, X } from "lucide-react";
import { connectWhatsApp, signOut, useAppState, usePlatform } from "../../lib/store";
import { useI18n } from "../../lib/i18n";
import { waCheck } from "../../lib/cloud";
import type { PlatformCenter, WaCheck } from "../../lib/types";
import { Badge, Empty, Field, Modal, PageHeader, StatCard } from "../../components/ui";
import { LangButton, ThemeButton } from "../../components/Layout";
import { InstallButton } from "../../components/Install";
import { Logo } from "../../components/Logo";

// The ClassCollect admin page: for the people who run ClassCollect itself,
// not for a training center. They see every center and connect WhatsApp numbers.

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
  const { t, num } = useI18n();
  if (!p) return <Empty>{t("Only ClassCollect admins can do this.")}</Empty>;
  return (
    <>
      <PageHeader title={t("ClassCollect admin")} subtitle={t("Every training center that uses ClassCollect")} />
      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <StatCard label={t("Centers")} value={num(p.centers.length)} icon={<Building2 size={20} />} tone="sky" />
        <StatCard label={t("Active students")} value={num(p.centers.reduce((s, c) => s + c.activeStudents, 0))} icon={<Users size={20} />} tone="indigo" />
      </div>
      <div className="card"><CenterList centers={p.centers} /></div>
    </>
  );
}

function CenterList({ centers }: { centers: PlatformCenter[] }) {
  const { t, num, date } = useI18n();
  const [phone, setPhone] = useState<PlatformCenter | null>(null);
  if (!centers.length) return <Empty>{t("No training centers have signed up yet.")}</Empty>;
  return (
    <>
      <div className="table-wrap">
        <table className="table" data-testid="center-list">
          <thead><tr><th>{t("Center")}</th><th>{t("Owner")}</th><th className="num">{t("Active students")}</th><th>{t("WhatsApp")}</th><th>{t("Joined")}</th><th /></tr></thead>
          <tbody>
            {centers.map((c) => (
                <tr key={c.id}>
                  <td><div className="font-medium" dir="auto">{c.name}</div>{c.phone && <div className="text-xs text-slate-500" dir="ltr" style={{ textAlign: "start" }}>{c.phone}</div>}</td>
                  <td>{c.owners.map((o) => <div key={o.email}><span dir="auto">{o.name}</span> <span className="text-xs text-slate-500" dir="ltr">{o.email}</span></div>)}</td>
                  <td className="num">{num(c.activeStudents)}</td>
                  <td>{c.whatsapp?.phoneId
                    ? <><Badge tone={c.whatsapp.enabled ? "green" : "amber"}>{t(c.whatsapp.enabled ? "Answering" : "Not answering")}</Badge><div className="mt-1 text-xs text-slate-500">{t("{n} of {total} conversations", { n: num(c.whatsapp.conversations), total: num(c.whatsapp.limit) })}</div></>
                    : <span className="text-slate-500">—</span>}</td>
                  <td className="whitespace-nowrap">{date(c.createdAt.slice(0, 10))}</td>
                  <td className="text-end"><div className="flex flex-wrap justify-end gap-2">
                    <button className="btn-secondary btn-sm" onClick={() => setPhone(c)} data-testid="wa-connect"><Bot size={14} />{t("WhatsApp")}</button>
                  </div></td>
                </tr>
            ))}
          </tbody>
        </table>
      </div>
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
