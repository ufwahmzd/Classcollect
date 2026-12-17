import { AgreeBox } from "../Legal";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { signUpInvited } from "../../lib/store";
import { useI18n } from "../../lib/i18n";
import { AuthShell, CheckEmail, FormError } from "../../components/AuthShell";
import { Captcha, captchaMissing } from "../../components/Captcha";

/**
 * Opened from the invitation link a center sends:
 *   #/portal/signup?email=…  a student's portal invitation
 *   #/join?email=…           a staff invitation
 */
export default function InvitedSignup({ staff = false, instructor = false }: { staff?: boolean; instructor?: boolean }) {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [agreed, setAgreed] = useState(false);

  // Follow the link's email, even if the page was already open.
  const linkEmail = params.get("email");
  useEffect(() => {
    if (linkEmail) setEmail(linkEmail);
    setError(null);
  }, [linkEmail]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setError(t("The passwords don't match."));
    if (!agreed) return setError(t("Please agree to the terms and privacy policy."));
    const missing = captchaMissing(captcha);
    if (missing) return setError(t(missing));
    setBusy(true);
    const r = await signUpInvited(email, password, captcha || undefined);
    setBusy(false);
    setAttempt((n) => n + 1);
    if ("error" in r) setError(t(r.error));
    else if (r.done === "check-email") setSent(true);
  };

  if (sent) return <AuthShell><CheckEmail email={email.trim()} /><BackToSignIn /></AuthShell>;

  return (
    <AuthShell>
      <h1 className="text-3xl font-bold tracking-tight">{t(staff ? "Join your team on ClassCollect" : instructor ? "Create your instructor account" : "Create your student account")}</h1>
      <p className="mt-2 text-slate-500 dark:text-slate-400">
        {t(staff
          ? "Use the email address your training center invited, then choose a password."
          : instructor
          ? "Use the email address your training center invited. You will post material and assignments for your courses."
          : "Use the email address your training center invited. You will see your courses, payments, receipts and attendance.")}
      </p>
      <form onSubmit={submit} className="mt-8 space-y-5">
        <label className="block">
          <span className="label">{t("Email")}<span className="text-red-500"> *</span></span>
          <input className="input py-2.5" type="email" dir="ltr" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="block">
          <span className="label">{t("Password")}<span className="text-red-500"> *</span></span>
          <input className="input py-2.5" type="password" dir="ltr" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
          <span className="mt-1 block text-xs text-slate-500">{t("At least 8 characters, with letters and numbers.")}</span>
        </label>
        <label className="block">
          <span className="label">{t("Confirm password")}<span className="text-red-500"> *</span></span>
          <input className="input py-2.5" type="password" dir="ltr" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </label>
        <AgreeBox checked={agreed} onChange={setAgreed} />
        <Captcha onToken={setCaptcha} resetKey={attempt} />
        {error && <FormError>{error}</FormError>}
        <button className="btn-primary w-full py-2.5" disabled={busy}>{t(busy ? "Creating account…" : "Create account")}</button>
      </form>
      <BackToSignIn />
    </AuthShell>
  );
}

export function BackToSignIn() {
  const { t } = useI18n();
  return (
    <p className="mt-6 text-center text-sm text-slate-600 dark:text-slate-400">
      {t("Already have an account?")} <Link to="/" className="font-medium text-brand-600 hover:underline">{t("Sign in")}</Link>
    </p>
  );
}
