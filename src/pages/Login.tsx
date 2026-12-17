import { useState } from "react";
import { Link } from "react-router-dom";
import { Sparkles, GraduationCap, BookOpen, Info, MailCheck, ShieldCheck } from "lucide-react";
import { DEMO_ACCOUNTS, isCloudConfigured, requestPasswordReset, signIn, useAppState, dismissSyncError } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { AuthShell, FormError } from "../components/AuthShell";
import { Modal } from "../components/ui";
import { Captcha, captchaMissing } from "../components/Captcha";

export default function Login() {
  const { t } = useI18n();
  const { syncError, notice: linkNotice } = useAppState();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [reset, setReset] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const [attempt, setAttempt] = useState(0);

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const isDemo = Object.values(DEMO_ACCOUNTS).some((a) => a.email === email.trim().toLowerCase());
    const missing = isDemo ? null : captchaMissing(captcha);
    if (missing) return setError(t(missing));
    setBusy(true);
    dismissSyncError();
    const err = await signIn(email, password, captcha || undefined);
    setBusy(false);
    if (err) setAttempt((n) => n + 1);
    setError(err ? t(err) : null);
  };

  const demo = (acc: { email: string; password: string }) => {
    setEmail(acc.email);
    setPassword(acc.password);
    signIn(acc.email, acc.password);
  };

  const shownError = error ?? (syncError ? t(syncError) : linkNotice?.tone === "error" ? t(linkNotice.text) : null);

  return (
    <AuthShell>
      <h1 className="text-3xl font-bold tracking-tight">{t("Welcome back")}</h1>
      <p className="mt-2 text-slate-500 dark:text-slate-400">{t("Sign in to manage your training center")}</p>

      {linkNotice?.tone === "ok" && !error && (
        <div role="status" className="mt-6 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">{t(linkNotice.text)}</div>
      )}
      <form onSubmit={submit} className="mt-8 space-y-5">
        <label className="block">
          <span className="label">{t("Email")}</span>
          <input className="input py-2.5" type="email" dir="ltr" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="block">
          <span className="label">{t("Password")}</span>
          <input className="input py-2.5" type="password" dir="ltr" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        <div className="text-end">
          <button type="button" className="text-sm font-medium text-brand-600 hover:underline"
            onClick={() => isCloudConfigured ? setReset(true) : setNotice(t("In the demo there is no email to reset. The demo passwords are shown below."))}>
            {t("Forgot password?")}
          </button>
        </div>
        <Captcha onToken={setCaptcha} resetKey={attempt} />
        {shownError && <FormError>{shownError}</FormError>}
        <button className="btn-primary w-full py-2.5" disabled={busy}>{t(busy ? "Signing in…" : "Sign in")}</button>
      </form>

      <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center dark:border-slate-700 dark:bg-slate-900">
        <button className="btn-secondary w-full" onClick={() => demo(DEMO_ACCOUNTS.staff)}>
          <Sparkles size={18} className="text-brand-600" />{t("Try the demo account")}
        </button>
        <div className="mt-2 text-xs text-slate-500" dir="ltr">{DEMO_ACCOUNTS.staff.email} / {DEMO_ACCOUNTS.staff.password}</div>
        <button className="btn-ghost mt-3 w-full" onClick={() => demo(DEMO_ACCOUNTS.student)}>
          <GraduationCap size={18} className="text-brand-600" />{t("Try the student portal demo")}
        </button>
        <div className="mt-1 text-xs text-slate-500" dir="ltr">{DEMO_ACCOUNTS.student.email} / {DEMO_ACCOUNTS.student.password}</div>
        <button className="btn-ghost mt-3 w-full" onClick={() => demo(DEMO_ACCOUNTS.instructor)}>
          <BookOpen size={18} className="text-brand-600" />{t("Try the instructor demo")}
        </button>
        <div className="mt-1 text-xs text-slate-500" dir="ltr">{DEMO_ACCOUNTS.instructor.email} / {DEMO_ACCOUNTS.instructor.password}</div>
        <button className="btn-ghost mt-3 w-full" onClick={() => demo(DEMO_ACCOUNTS.admin)}>
          <ShieldCheck size={18} className="text-brand-600" />{t("Try the ClassCollect admin demo")}
        </button>
        <div className="mt-1 text-xs text-slate-500" dir="ltr">{DEMO_ACCOUNTS.admin.email} / {DEMO_ACCOUNTS.admin.password}</div>
        {isCloudConfigured && <div className="mt-3 text-xs text-slate-500">{t("The demo is sample data kept in your browser only.")}</div>}
      </div>

      <div className="mt-6 space-y-2 text-center text-sm text-slate-600 dark:text-slate-400">
        <div>{t("Don't have an account?")}{" "}
          {isCloudConfigured
            ? <Link to="/signup" className="font-medium text-brand-600 hover:underline">{t("Create account")}</Link>
            : <button className="font-medium text-brand-600 hover:underline" onClick={() => setNotice(t("This is a demo, so new centers can't be created yet. Use the demo account to explore."))}>{t("Create account")}</button>}
        </div>
        <div>{t("Are you a student?")} <Link to="/portal/signup" className="font-medium text-brand-600 hover:underline">{t("Set up your student portal account")}</Link></div>
      </div>

      <Modal open={!!notice} onClose={() => setNotice(null)} title={t("Demo version")} footer={<button className="btn-primary" onClick={() => setNotice(null)}>{t("OK")}</button>}>
        <div className="flex gap-3 text-sm text-slate-600 dark:text-slate-300"><Info className="shrink-0 text-brand-600" size={20} />{notice}</div>
      </Modal>
      {reset && <ResetDialog initialEmail={email} onClose={() => setReset(false)} />}
    </AuthShell>
  );
}

function ResetDialog({ initialEmail, onClose }: { initialEmail: string; onClose: () => void }) {
  const { t } = useI18n();
  const [email, setEmail] = useState(initialEmail);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState("");
  const [attempt, setAttempt] = useState(0);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError(t("Enter a valid email address."));
    const missing = captchaMissing(captcha);
    if (missing) return setError(t(missing));
    setBusy(true);
    const err = await requestPasswordReset(email, captcha || undefined);
    setBusy(false);
    setAttempt((n) => n + 1);
    if (err) setError(t(err));
    else setSent(true);
  };

  return (
    <Modal open onClose={onClose} title={t("Reset your password")}
      footer={sent
        ? <button className="btn-primary" onClick={onClose}>{t("OK")}</button>
        : <><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" disabled={busy} onClick={() => send()}>{t("Send reset link")}</button></>}>
      {sent ? (
        <div className="flex gap-3 text-sm text-slate-600 dark:text-slate-300">
          <MailCheck className="shrink-0 text-emerald-700 dark:text-emerald-400" size={20} />
          <span>{t("If {email} has an account, we've sent it a link to choose a new password.", { email: email.trim() })}</span>
        </div>
      ) : (
        <form onSubmit={send}>
          <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">{t("Enter your account's email and we'll send you a link to choose a new password.")}</p>
          <label className="block">
            <span className="label">{t("Email")}</span>
            <input className="input" type="email" dir="ltr" autoFocus value={email} onChange={(e) => { setEmail(e.target.value); setError(null); }} />
          </label>
          <div className="mt-4"><Captcha onToken={setCaptcha} resetKey={attempt} /></div>
          {error && <div className="mt-3"><FormError>{error}</FormError></div>}
        </form>
      )}
    </Modal>
  );
}
