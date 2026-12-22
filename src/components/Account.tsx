// Settings → My account: the signed-in person's own details, password and
// preferences. Same tab for staff, instructors and students; what each can
// change matches cc_update_me in supabase/schema.sql.
import { useState, type ReactNode } from "react";
import { Check, KeyRound, LogOut, SlidersHorizontal, UserRound } from "lucide-react";
import { changeMyPassword, updateMyDetails, useAppState, useDb, useUser } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { byId } from "../lib/lookup";
import { OPERATOR } from "../lib/legal";
import type { Lang } from "../lib/types";
import { Field } from "./ui";
import { useSignOut } from "./bits";
import { FormError } from "./AuthShell";

/** Who is signed in, as the account tab shows it. */
function useAccount() {
  const db = useDb();
  const user = useUser();
  if (user?.kind === "staff") {
    const s = byId(db.staff, user.staffId);
    return s && { kind: "staff" as const, name: s.name, email: s.email, phone: null, role: s.role.charAt(0).toUpperCase() + s.role.slice(1), owner: s.role === "owner" };
  }
  if (user?.kind === "student") {
    const s = byId(db.students, user.studentId);
    return s && { kind: "student" as const, name: s.name, email: s.email, phone: s.phone, role: "Student", owner: false };
  }
  if (user?.kind === "instructor") {
    const s = byId(db.instructors, user.instructorId);
    return s && { kind: "instructor" as const, name: s.name, email: s.email, phone: s.phone, role: "Instructor", owner: false };
  }
  return undefined;
}

export function MyAccount() {
  const me = useAccount();
  const db = useDb();
  const { t } = useI18n();
  const leave = useSignOut();
  if (!me) return null;
  return (
    <div className="max-w-2xl space-y-6" data-testid="my-account">
      <div className="flex items-center gap-4">
        <div className="grid size-14 shrink-0 place-items-center rounded-full bg-slate-900 text-xl font-semibold text-white dark:bg-cloud dark:text-brand-900">{me.name.charAt(0)}</div>
        <div className="min-w-0">
          <div className="truncate text-lg font-semibold" dir="auto">{me.name}</div>
          <div className="text-sm text-slate-500 dark:text-slate-400">{t(me.role)} · <span dir="auto">{db.center.name}</span></div>
        </div>
      </div>
      <Details me={me} />
      <Password />
      <Preferences />
      <button className="btn-secondary" onClick={leave}><LogOut size={16} />{t("Sign out")}</button>
    </div>
  );
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 p-4 sm:p-5 dark:border-slate-700">
      <h2 className="mb-4 flex items-center gap-2 font-semibold">{icon}{title}</h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

const Ok = ({ text }: { text: string }) => <span className="flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400"><Check size={16} />{text}</span>;

function Details({ me }: { me: NonNullable<ReturnType<typeof useAccount>> }) {
  const { t } = useI18n();
  const [name, setName] = useState(me.name);
  const [phone, setPhone] = useState(me.phone ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const staff = me.kind === "staff";
  const changed = staff ? name.trim() !== me.name : phone.trim() !== me.phone;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const err = await updateMyDetails({ name, phone });
    setBusy(false);
    setMsg(err ? { ok: false, text: t(err) } : { ok: true, text: t("Saved") });
  };
  const emailHint = me.owner ? t("This is how you sign in. To change it, write to {email}.", { email: OPERATOR.email })
    : staff ? t("This is how you sign in. To change it, ask your center's owner.")
    : t("This is how you sign in. To change it, contact your training center.");
  return (
    <Section icon={<UserRound size={18} />} title={t("Your details")}>
      <form onSubmit={save} className="space-y-4">
        {staff
          ? <Field label={t("Full name")} required><input className="input" dir="auto" maxLength={200} autoComplete="name" value={name} onChange={(e) => { setName(e.target.value); setMsg(null); }} /></Field>
          : <Field label={t("Full name")} hint={t("Your name appears on receipts and reports. To change it, contact your training center.")}><input className="input" dir="auto" value={me.name} readOnly disabled /></Field>}
        <Field label={t("Email")} hint={emailHint}><input className="input" dir="ltr" value={me.email} readOnly disabled /></Field>
        {!staff && <Field label={t("Phone")}><input className="input" dir="ltr" type="tel" maxLength={40} autoComplete="tel" value={phone} onChange={(e) => { setPhone(e.target.value); setMsg(null); }} /></Field>}
        <Field label={t("Account type")}><input className="input" value={t(me.role)} readOnly disabled /></Field>
        {msg && !msg.ok && <FormError>{msg.text}</FormError>}
        <div className="flex items-center gap-3">
          <button className="btn-primary" disabled={busy || !changed}>{t("Save changes")}</button>
          {msg?.ok && <Ok text={msg.text} />}
        </div>
      </form>
    </Section>
  );
}

function Password() {
  const { t } = useI18n();
  const { mode } = useAppState();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setMsg({ ok: false, text: t("The passwords don't match.") });
    setBusy(true);
    const err = await changeMyPassword(password);
    setBusy(false);
    if (err) return setMsg({ ok: false, text: t(err) });
    setPassword(""); setConfirm("");
    setMsg({ ok: true, text: t("Password changed") });
  };
  const edit = (f: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => { f(e.target.value); setMsg(null); };
  return (
    <Section icon={<KeyRound size={18} />} title={t("Password")}>
      {mode !== "cloud" ? <p className="text-sm text-slate-500">{t("The demo has no passwords to change.")}</p> : (
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("New password")} hint={t("At least 8 characters, with letters and numbers.")}>
              <input className="input" type="password" dir="ltr" autoComplete="new-password" minLength={8} value={password} onChange={edit(setPassword)} required />
            </Field>
            <Field label={t("Confirm password")}>
              <input className="input" type="password" dir="ltr" autoComplete="new-password" value={confirm} onChange={edit(setConfirm)} required />
            </Field>
          </div>
          {msg && !msg.ok && <FormError>{msg.text}</FormError>}
          <div className="flex items-center gap-3">
            <button className="btn-primary" disabled={busy || !password}>{t("Change password")}</button>
            {msg?.ok && <Ok text={msg.text} />}
          </div>
        </form>
      )}
    </Section>
  );
}

function Preferences() {
  const { t, lang, setLang, dark, setDark } = useI18n();
  return (
    <Section icon={<SlidersHorizontal size={18} />} title={t("Preferences")}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Language")}>
          <select className="input" value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
            <option value="en">English</option>
            <option value="ar">العربية</option>
          </select>
        </Field>
        <Field label={t("Appearance")}>
          <select className="input" value={dark ? "dark" : "light"} onChange={(e) => setDark(e.target.value === "dark")}>
            <option value="light">{t("Light mode")}</option>
            <option value="dark">{t("Dark mode")}</option>
          </select>
        </Field>
      </div>
    </Section>
  );
}
