import { useState } from "react";
import { Link } from "react-router-dom";
import { Sparkles, GraduationCap, Info } from "lucide-react";
import { DEMO_ACCOUNTS, signIn } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { AuthShell } from "../components/AuthShell";
import { Modal } from "../components/ui";

export default function Login() {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const err = signIn(email, password);
    setError(err ? t(err) : null);
  };

  const demo = (acc: { email: string; password: string }) => {
    setEmail(acc.email);
    setPassword(acc.password);
    signIn(acc.email, acc.password);
  };

  return (
    <AuthShell>
      <h1 className="text-3xl font-bold tracking-tight">{t("Welcome back")}</h1>
      <p className="mt-2 text-slate-500 dark:text-slate-400">{t("Sign in to manage your training center")}</p>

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
          <button type="button" className="text-sm font-medium text-brand-600 hover:underline" onClick={() => setNotice(t("In the demo there is no email to reset. The demo passwords are shown below."))}>{t("Forgot password?")}</button>
        </div>
        {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{error}</div>}
        <button className="btn-primary w-full py-2.5">{t("Sign in")}</button>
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
      </div>

      <div className="mt-6 space-y-2 text-center text-sm text-slate-600 dark:text-slate-400">
        <div>{t("Don't have an account?")} <button className="font-medium text-brand-600 hover:underline" onClick={() => setNotice(t("This is a demo, so new centers can't be created yet. Use the demo account to explore."))}>{t("Create account")}</button></div>
        <div>{t("Are you a student?")} <Link to="/portal/signup" className="font-medium text-brand-600 hover:underline">{t("Set up your student portal account")}</Link></div>
      </div>

      <Modal open={!!notice} onClose={() => setNotice(null)} title={t("Demo version")} footer={<button className="btn-primary" onClick={() => setNotice(null)}>{t("OK")}</button>}>
        <div className="flex gap-3 text-sm text-slate-600 dark:text-slate-300"><Info className="shrink-0 text-brand-600" size={20} />{notice}</div>
      </Modal>
    </AuthShell>
  );
}
