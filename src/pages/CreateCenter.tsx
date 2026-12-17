import { AgreeBox } from "./Legal";
import { useState } from "react";
import { signUpCenter } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { AuthShell, CheckEmail, FormError } from "../components/AuthShell";
import { BackToSignIn } from "./portal/Signup";
import { Captcha, captchaMissing } from "../components/Captcha";

/** A training center owner creates their account and their center. */
export default function CreateCenter() {
  const { t, lang } = useI18n();
  const [f, setF] = useState({ centerName: "", name: "", email: "", password: "", confirm: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [agreed, setAgreed] = useState(false);
  const field = (k: keyof typeof f) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setF({ ...f, [k]: e.target.value }); setError(null); } });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.centerName.trim()) return setError(t("Enter your center's name."));
    if (!f.name.trim()) return setError(t("Name is required."));
    if (f.password !== f.confirm) return setError(t("The passwords don't match."));
    if (!agreed) return setError(t("Please agree to the terms and privacy policy."));
    const missing = captchaMissing(captcha);
    if (missing) return setError(t(missing));
    setBusy(true);
    const r = await signUpCenter({ ...f, lang }, captcha || undefined);
    setBusy(false);
    setAttempt((n) => n + 1);
    if ("error" in r) setError(t(r.error));
    else if (r.done === "check-email") setSent(true);
  };

  if (sent) return <AuthShell><CheckEmail email={f.email.trim()} /><BackToSignIn /></AuthShell>;

  return (
    <AuthShell>
      <h1 className="text-3xl font-bold tracking-tight">{t("Create your center's account")}</h1>
      <p className="mt-2 text-slate-500 dark:text-slate-400">{t("Start free with up to 25 students. You can invite your staff and students afterwards.")}</p>
      <form onSubmit={submit} className="mt-8 space-y-5">
        <label className="block">
          <span className="label">{t("Center name")}<span className="text-red-500"> *</span></span>
          <input className="input py-2.5" dir="auto" autoComplete="organization" maxLength={200} required {...field("centerName")} />
        </label>
        <label className="block">
          <span className="label">{t("Your name")}<span className="text-red-500"> *</span></span>
          <input className="input py-2.5" dir="auto" autoComplete="name" maxLength={200} required {...field("name")} />
        </label>
        <label className="block">
          <span className="label">{t("Email")}<span className="text-red-500"> *</span></span>
          <input className="input py-2.5" type="email" dir="ltr" autoComplete="email" required {...field("email")} />
        </label>
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="block">
            <span className="label">{t("Password")}<span className="text-red-500"> *</span></span>
            <input className="input py-2.5" type="password" dir="ltr" autoComplete="new-password" minLength={8} required {...field("password")} />
          </label>
          <label className="block">
            <span className="label">{t("Confirm password")}<span className="text-red-500"> *</span></span>
            <input className="input py-2.5" type="password" dir="ltr" autoComplete="new-password" required {...field("confirm")} />
          </label>
        </div>
        <span className="-mt-3 block text-xs text-slate-500">{t("At least 8 characters, with letters and numbers.")}</span>
        <AgreeBox checked={agreed} onChange={setAgreed} />
        <Captcha onToken={setCaptcha} resetKey={attempt} />
        {error && <FormError>{error}</FormError>}
        <button className="btn-primary w-full py-2.5" disabled={busy}>{t(busy ? "Creating account…" : "Create account")}</button>
      </form>
      <BackToSignIn />
    </AuthShell>
  );
}
