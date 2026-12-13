import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { signUpStudent } from "../../lib/store";
import { useI18n } from "../../lib/i18n";
import { AuthShell } from "../../components/AuthShell";

/** Opened from the invitation link a center sends: #/portal/signup?email=... */
export default function StudentSignup() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Follow the link's email, even if the page was already open.
  const linkEmail = params.get("email");
  useEffect(() => {
    if (linkEmail) setEmail(linkEmail);
    setError(null);
  }, [linkEmail]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setError(t("The passwords don't match."));
    const err = signUpStudent(email, password);
    setError(err ? t(err) : null);
  };

  return (
    <AuthShell>
      <h1 className="text-3xl font-bold tracking-tight">{t("Create your student account")}</h1>
      <p className="mt-2 text-slate-500 dark:text-slate-400">
        {t("Use the email address your training center invited. You will see your courses, payments, receipts and attendance.")}
      </p>
      <form onSubmit={submit} className="mt-8 space-y-5">
        <label className="block">
          <span className="label">{t("Email")}<span className="text-red-500"> *</span></span>
          <input className="input py-2.5" type="email" dir="ltr" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="block">
          <span className="label">{t("Password")}<span className="text-red-500"> *</span></span>
          <input className="input py-2.5" type="password" dir="ltr" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
          <span className="mt-1 block text-xs text-slate-500">{t("At least 8 characters.")}</span>
        </label>
        <label className="block">
          <span className="label">{t("Confirm password")}<span className="text-red-500"> *</span></span>
          <input className="input py-2.5" type="password" dir="ltr" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </label>
        {error && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{error}</div>}
        <button className="btn-primary w-full py-2.5">{t("Create account")}</button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-600 dark:text-slate-400">
        {t("Already have an account?")} <Link to="/" className="font-medium text-brand-600 hover:underline">{t("Sign in")}</Link>
      </p>
    </AuthShell>
  );
}
