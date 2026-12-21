import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Check, Plus, Trash2, RotateCcw, Copy } from "lucide-react";
import { mutate, resetDemo, useAppState, useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { newId } from "../lib/logic";
import { roleOf } from "../lib/roles";
import type { Lang, Role } from "../lib/types";
import { PageHeader, Tabs, Field, Badge, Modal, confirmDialog } from "../components/ui";
import { SubscriptionTab } from "../components/Subscription";
import { byId } from "../lib/lookup";
import { DEFAULT_TEMPLATES, fillTemplate } from "../lib/reminders";
import type { ReminderKind } from "../lib/types";
import { DataTab } from "../components/DataTools";
import { MyAccount } from "../components/Account";

type Tab = "account" | "center" | "staff" | "subscription" | "reminders" | "data";
const ROLES: Role[] = ["owner", "admin", "accountant", "receptionist"];
const ROLE_HELP: Record<Role, string> = {
  owner: "Full access, including billing and staff",
  admin: "Everything except billing",
  accountant: "Payments, installments, expenses and reports",
  receptionist: "Students, enrollments, attendance and recording payments",
};

/**
 * Settings. Everyone signed in gets "My account"; owners and admins also
 * manage the center here. Students and instructors open it from their own menus.
 */
export default function SettingsPage() {
  const { t } = useI18n();
  const db = useDb();
  const { user } = useAppState();
  const role = roleOf(db, user);
  const manager = role === "owner" || role === "admin";
  const [params, setParams] = useSearchParams();
  const tabs: { key: Tab; label: string }[] = [
    ...(manager ? [
      { key: "center" as const, label: t("Center") }, { key: "staff" as const, label: t("Staff & roles") }, { key: "subscription" as const, label: t("Subscription") },
      { key: "reminders" as const, label: t("Reminders") }, { key: "data" as const, label: t("Import & backup") },
    ] : []),
    { key: "account", label: t("My account") },
  ];
  const asked = params.get("tab") as Tab;
  const tab = tabs.some((x) => x.key === asked) ? asked : tabs[0].key;
  return (
    <>
      <PageHeader title={t("Settings")} subtitle={t(manager ? "Center details, staff and subscription" : "Your account and preferences")} />
      <div className="card">
        <Tabs value={tab} onChange={(k) => setParams({ tab: k })} tabs={tabs} />
        <div className="p-5">
          {tab === "account" && <MyAccount />}
          {tab === "center" && <CenterSettings />}
          {tab === "staff" && <StaffSettings />}
          {tab === "subscription" && <SubscriptionTab />}
          {tab === "reminders" && <ReminderSettings />}
          {tab === "data" && <DataTab />}
        </div>
      </div>
    </>
  );
}

function CenterSettings() {
  const db = useDb();
  const { mode } = useAppState();
  const { t } = useI18n();
  const [f, setF] = useState({ ...db.center });
  const [saved, setSaved] = useState(false);
  const save = () => {
    mutate((d) => { d.center = { ...d.center, name: f.name.trim() || d.center.name, address: f.address, phone: f.phone, defaultLang: f.defaultLang, receiptFooter: f.receiptFooter }; });
    setSaved(true);
  };
  return (
    <div className="max-w-2xl space-y-4">
      <Field label={t("Center name")} required><input className="input" dir="auto" maxLength={200} value={f.name} onChange={(e) => { setF({ ...f, name: e.target.value }); setSaved(false); }} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Address")}><input className="input" value={f.address} onChange={(e) => { setF({ ...f, address: e.target.value }); setSaved(false); }} /></Field>
        <Field label={t("Phone")}><input className="input" dir="ltr" type="tel" value={f.phone} onChange={(e) => { setF({ ...f, phone: e.target.value }); setSaved(false); }} /></Field>
      </div>
      <Field label={t("Default language for the student portal")}>
        <select className="input" value={f.defaultLang} onChange={(e) => { setF({ ...f, defaultLang: e.target.value as Lang }); setSaved(false); }}>
          <option value="en">English</option>
          <option value="ar">العربية</option>
        </select>
      </Field>
      <Field label={t("Receipt footer")} hint={t("Printed at the bottom of every receipt.")}>
        <textarea className="input" rows={2} value={f.receiptFooter} onChange={(e) => { setF({ ...f, receiptFooter: e.target.value }); setSaved(false); }} />
      </Field>
      <InstaPaySettingsForm />
      <MaterialAccessForm />
      <div className="flex items-center gap-3">
        <button className="btn-primary" onClick={save}>{t("Save changes")}</button>
        {saved && <span className="flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400"><Check size={16} />{t("Saved")}</span>}
      </div>
      {mode === "demo" && <div className="mt-8 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-500/30 dark:bg-amber-500/10">
        <div className="font-medium">{t("Demo data")}</div>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t("This demo saves everything in your browser only. Reset to start again with the original sample data.")}</p>
        <button className="btn-secondary mt-3" onClick={() => confirmDialog(t("Reset all demo data? Your changes will be lost.")) && resetDemo()}><RotateCcw size={16} />{t("Reset demo data")}</button>
      </div>}
    </div>
  );
}

const IPN_LINK = /^https:\/\/ipn\.eg\//;

/** Where students send InstaPay payments. Saved on its own button. */
function InstaPaySettingsForm() {
  const db = useDb();
  const { t } = useI18n();
  const blank = { enabled: false, address: "", accountName: "", phone: "", link: "" };
  const [f, setF] = useState({ ...blank, ...db.center.instapay });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: Partial<typeof f>) => { setF({ ...f, ...k }); setMsg(null); };
  const save = () => {
    const v = { enabled: f.enabled, address: f.address.trim(), accountName: f.accountName.trim(), phone: f.phone.replace(/\s+/g, ""), link: f.link.trim() };
    if (v.enabled && !v.address) return setMsg({ ok: false, text: t("Enter your InstaPay address to accept payments.") });
    if (v.link && !IPN_LINK.test(v.link)) return setMsg({ ok: false, text: t("The payment link must start with https://ipn.eg/") });
    mutate((d) => { d.center.instapay = v; });
    setMsg({ ok: true, text: t("Saved") });
  };
  return (
    <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 size-4 accent-brand-600" checked={f.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        <span>
          <span className="font-medium">{t("Accept InstaPay payments from students")}</span>
          <span className="mt-0.5 block text-sm text-slate-500">{t("Students see your InstaPay details in their portal and report each transfer. You check it reached your account, then approve it to issue the receipt.")}</span>
        </span>
      </label>
      {f.enabled && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label={t("InstaPay address")} required hint={t("For example yourcenter@instapay")}><input className="input" dir="ltr" maxLength={100} value={f.address} onChange={(e) => set({ address: e.target.value })} /></Field>
          <Field label={t("Account holder name")} hint={t("Students check this name before sending.")}><input className="input" dir="auto" maxLength={100} value={f.accountName} onChange={(e) => set({ accountName: e.target.value })} /></Field>
          <Field label={t("Mobile number (optional)")}><input className="input" dir="ltr" type="tel" maxLength={20} value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
          <Field label={t("InstaPay payment link (optional)")} hint={t("From the InstaPay app: your profile, then Share payment link.")}><input className="input" dir="ltr" maxLength={300} placeholder="https://ipn.eg/S/…" value={f.link} onChange={(e) => set({ link: e.target.value })} /></Field>
        </div>
      )}
      <div className="mt-4 flex items-center gap-3">
        <button className="btn-secondary" onClick={save}>{t("Save InstaPay settings")}</button>
        {msg && <span className={`flex items-center gap-1 text-sm ${msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600"}`}>{msg.ok && <Check size={16} />}{msg.text}</span>}
      </div>
    </div>
  );
}

/** When students can open course material. */
function MaterialAccessForm() {
  const db = useDb();
  const { t } = useI18n();
  const [v, setV] = useState(db.center.materialsAccess ?? "paid");
  const [saved, setSaved] = useState(false);
  return (
    <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
      <div className="font-medium">{t("Course material")}</div>
      <p className="mt-0.5 text-sm text-slate-500">{t("Students only see a course's material and assignments once they're enrolled and have paid.")}</p>
      <div className="mt-3 space-y-2">
        {([["paid", "After the first payment (paused while an installment is overdue)"], ["paid-up", "Only when the course is fully paid"]] as const).map(([k, label]) => (
          <label key={k} className="flex items-center gap-2 text-sm">
            <input type="radio" name="materialsAccess" className="accent-brand-600" checked={v === k} onChange={() => { setV(k); setSaved(false); }} />{t(label)}
          </label>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button className="btn-secondary" onClick={() => { mutate((d) => { d.center.materialsAccess = v; }); setSaved(true); }}>{t("Save")}</button>
        {saved && <span className="flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400"><Check size={16} />{t("Saved")}</span>}
      </div>
    </div>
  );
}

/** Link an invited staff member opens to create their account. */
function staffJoinLink(email: string) {
  return `${location.origin}${location.pathname}#/join?email=${encodeURIComponent(email)}`;
}

function StaffSettings() {
  const db = useDb();
  const { mode, user } = useAppState();
  const { t } = useI18n();
  const [copied, setCopied] = useState<string | null>(null);
  const myRole = roleOf(db, user);
  // Only owners manage owners (the database enforces this too).
  const locked = (r: Role) => (r === "owner" && (owners <= 1 || myRole !== "owner"));
  const [invite, setInvite] = useState(false);
  const owners = db.staff.filter((s) => s.role === "owner").length;
  return (
    <>
      <div className="mb-4 flex justify-end"><button className="btn-primary" onClick={() => setInvite(true)}><Plus size={16} />{t("Invite staff")}</button></div>
      <div className="table-wrap rounded-lg border border-slate-100 dark:border-slate-800">
        <table className="table">
          <thead><tr><th>{t("Name")}</th><th>{t("Email")}</th><th>{t("Role")}</th><th>{t("Status")}</th><th /></tr></thead>
          <tbody>
            {db.staff.map((s) => (
              <tr key={s.id}>
                <td className="font-medium">{s.name}</td>
                <td dir="ltr" style={{ textAlign: "start" }}>{s.email}</td>
                <td>
                  <select className="input w-40 py-1.5" value={s.role} disabled={locked(s.role)}
                    onChange={(e) => mutate((d) => { byId(d.staff, s.id)!.role = e.target.value as Role; })}>
                    {ROLES.filter((r) => r !== "owner" || myRole === "owner" || s.role === "owner").map((r) => <option key={r} value={r}>{t(r.charAt(0).toUpperCase() + r.slice(1))}</option>)}
                  </select>
                </td>
                <td>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={s.status === "active" ? "green" : "amber"}>{t(s.status === "active" ? "Active" : "Invited")}</Badge>
                    {mode === "cloud" && s.status === "invited" && (
                      <button className="btn-ghost btn-sm" onClick={() => { navigator.clipboard?.writeText(staffJoinLink(s.email)); setCopied(s.id); }}>
                        <Copy size={14} />{t(copied === s.id ? "Copied" : "Copy invite link")}
                      </button>
                    )}
                  </div>
                </td>
                <td className="text-end">
                  {!locked(s.role) && (
                    <button className="icon-btn hover:text-red-600" aria-label={t("Remove")} title={t("Remove")}
                      onClick={() => confirmDialog(t("Remove {name} from your staff?", { name: s.name })) && mutate((d) => { d.staff = d.staff.filter((x) => x.id !== s.id); })}><Trash2 size={16} /></button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {ROLES.map((r) => (
          <div key={r} className="rounded-lg border border-slate-100 p-3 text-sm dark:border-slate-800">
            <div className="font-medium">{t(r.charAt(0).toUpperCase() + r.slice(1))}</div>
            <div className="text-slate-500">{t(ROLE_HELP[r])}</div>
          </div>
        ))}
      </div>
      {invite && <InviteStaff onClose={() => setInvite(false)} />}
    </>
  );
}

function InviteStaff({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const db = useDb();
  const { mode, user } = useAppState();
  const [f, setF] = useState({ name: "", email: "", role: "receptionist" as Role });
  const [err, setErr] = useState("");
  const save = () => {
    if (!f.name.trim()) return setErr(t("Name is required."));
    if (!/^\S+@\S+\.\S+$/.test(f.email)) return setErr(t("Enter a valid email address."));
    if (db.staff.some((x) => x.email.trim().toLowerCase() === f.email.trim().toLowerCase())) return setErr(t("This person is already on your staff."));
    mutate((d) => d.staff.push({ id: newId("stf"), name: f.name.trim(), email: f.email.trim(), role: f.role, status: "invited" }));
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={t("Invite staff")}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" onClick={save}>{t("Send invitation")}</button></>}>
      <div className="space-y-4">
        <Field label={t("Full name")} required><input className="input" dir="auto" maxLength={200} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label={t("Email")} required><input className="input" dir="ltr" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label={t("Role")} hint={t(ROLE_HELP[f.role])}>
          <select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
            {ROLES.filter((r) => r !== "owner" || roleOf(db, user) === "owner").map((r) => <option key={r} value={r}>{t(r.charAt(0).toUpperCase() + r.slice(1))}</option>)}
          </select>
        </Field>
        {err && <p className="text-sm text-red-600">{err}</p>}
        <p className="text-xs text-slate-500">{t(mode === "cloud"
          ? "They appear as invited. Copy their invite link from the staff list and send it to them; they create their account with this email."
          : "In this demo no email is sent; the person is added as invited.")}</p>
      </div>
    </Modal>
  );
}

const REMINDER_KINDS: { kind: ReminderKind; label: string; vars: string }[] = [
  { kind: "due", label: "Installment due soon", vars: "{name} {center} {amount} {course} {group} {due}" },
  { kind: "overdue", label: "Overdue installment", vars: "{name} {center} {amount} {course} {group} {due} {days}" },
  { kind: "class", label: "Class tomorrow", vars: "{name} {center} {course} {group} {date} {time} {room}" },
];

/** The WhatsApp messages sent from the Reminders page. Empty = the default. */
function ReminderSettings() {
  const db = useDb();
  const { t, lang } = useI18n();
  const [f, setF] = useState<Partial<Record<ReminderKind, string>>>({ ...db.center.reminderTemplates });
  const [saved, setSaved] = useState(false);
  const sample = { name: "Dina", center: db.center.name, amount: "EGP 1,500", course: "General English B1", group: "GE-B1 Evening", due: "20 Dec 2026", days: 4, date: "17 Dec 2026", time: "6:00 PM", room: lang === "ar" ? "، قاعة 2" : ", room 2" };
  const save = () => {
    const clean: Partial<Record<ReminderKind, string>> = {};
    for (const k of ["due", "overdue", "class"] as const) if (f[k]?.trim()) clean[k] = f[k]!.trim().slice(0, 1000);
    mutate((d) => { d.center.reminderTemplates = clean; });
    setSaved(true);
  };
  return (
    <div className="max-w-2xl space-y-5">
      <p className="text-sm text-slate-600 dark:text-slate-300">{t("These messages are typed into WhatsApp for you on the Reminders page. Words in {braces} are filled in for each student. Leave a box empty to use the standard message.")}</p>
      {REMINDER_KINDS.map(({ kind, label, vars }) => (
        <Field key={kind} label={t(label)} hint={<span dir="ltr">{vars}</span>}>
          <textarea className="input" rows={3} dir="auto" maxLength={1000} placeholder={DEFAULT_TEMPLATES[lang][kind]} value={f[kind] ?? ""} data-testid={`template-${kind}`}
            onChange={(e) => { setF({ ...f, [kind]: e.target.value }); setSaved(false); }} />
          <div className="mt-2 rounded-xl bg-emerald-50 p-3 text-sm text-slate-700 dark:bg-emerald-500/10 dark:text-slate-200" dir="auto">
            {fillTemplate(f[kind]?.trim() || DEFAULT_TEMPLATES[lang][kind], sample)}
          </div>
        </Field>
      ))}
      <div className="flex items-center gap-3">
        <button className="btn-primary" onClick={save}>{t("Save messages")}</button>
        {saved && <span className="flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400"><Check size={16} />{t("Saved")}</span>}
      </div>
    </div>
  );
}
