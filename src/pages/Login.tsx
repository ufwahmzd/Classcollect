import { useState } from "react";
import { CheckCircle2, Sparkles, GraduationCap, Info } from "lucide-react";
import { DEMO_ACCOUNTS, signIn } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { Logo } from "../components/Logo";
import { LangButton, ThemeButton } from "../components/Layout";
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

  const demoOnly = t("This is a demo, so new accounts can't be created yet. Use the demo accounts to explore.");

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-slate-900 p-12 text-white lg:flex lg:flex-col">
        <div className="absolute -top-40 end-0 size-[36rem] rounded-full bg-brand-600/30 blur-3xl" />
        <div className="absolute -bottom-40 -start-20 size-[28rem] rounded-full bg-sky-600/20 blur-3xl" />
        <div className="relative"><Logo light /></div>
        <div className="relative my-auto">
          <h2 className="max-w-lg text-4xl leading-tight font-bold">{t("Run your training center with confidence")}</h2>
          <ul className="mt-8 space-y-4 text-lg text-slate-300">
            {["Track payments, installments and balances in EGP", "Attendance by session with percentages", "Arabic & English, on any device"].map((s) => (
              <li key={s} className="flex items-center gap-3"><CheckCircle2 className="text-brand-500" size={22} />{t(s)}</li>
            ))}
          </ul>
        </div>
        <div className="relative text-sm text-slate-500">© {new Date().getFullYear()} ClassCollect</div>
      </div>

      <div className="flex flex-col bg-white dark:bg-slate-950">
        <div className="flex items-center justify-between p-4 sm:p-6">
          <div className="lg:invisible"><Logo small /></div>
          <div className="flex items-center gap-2"><ThemeButton /><LangButton /></div>
        </div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 pb-12">
          <h1 className="text-3xl font-bold tracking-tight">{t("Welcome back")}</h1>
          <p className="mt-2 text-slate-500 dark:text-slate-400">{t("Sign in to manage your training center")}</p>

          <form onSubmit={submit} className="mt-8 space-y-5">
            <label className="block">
              <span className="label">{t("Email")}</span>
              <input className="input py-2.5" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
            <label className="block">
              <span className="label">{t("Password")}</span>
              <input className="input py-2.5" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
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
            <div>{t("Don't have an account?")} <button className="font-medium text-brand-600 hover:underline" onClick={() => setNotice(demoOnly)}>{t("Create account")}</button></div>
            <div>{t("Are you a student?")} <button className="font-medium text-brand-600 hover:underline" onClick={() => setNotice(demoOnly)}>{t("Set up your student portal account")}</button></div>
          </div>
        </div>
      </div>

      <Modal open={!!notice} onClose={() => setNotice(null)} title={t("Demo version")} footer={<button className="btn-primary" onClick={() => setNotice(null)}>{t("OK")}</button>}>
        <div className="flex gap-3 text-sm text-slate-600 dark:text-slate-300"><Info className="shrink-0 text-brand-600" size={20} />{notice}</div>
      </Modal>
    </div>
  );
}
