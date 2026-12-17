import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { finishRecovery, setNewPassword } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { AuthShell, FormError } from "../components/AuthShell";

/** Opened from a password-reset email: the user is signed in and picks a new password. */
export default function NewPassword() {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setError(t("The passwords don't match."));
    setBusy(true);
    const err = await setNewPassword(password);
    setBusy(false);
    if (err) setError(t(err));
    else setDone(true);
  };

  return (
    <AuthShell>
      {done ? (
        <div className="text-center">
          <div className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-50 text-emerald-700 dark:text-emerald-400 dark:bg-emerald-500/10"><CheckCircle2 size={28} /></div>
          <h1 className="mt-5 text-2xl font-bold tracking-tight">{t("Password changed")}</h1>
          <p className="mt-3 text-slate-600 dark:text-slate-300">{t("Use your new password next time you sign in.")}</p>
          <button className="btn-primary mt-6 w-full" onClick={finishRecovery}>{t("Continue")}</button>
        </div>
      ) : (
        <>
          <h1 className="text-3xl font-bold tracking-tight">{t("Choose a new password")}</h1>
          <form onSubmit={submit} className="mt-8 space-y-5">
            <label className="block">
              <span className="label">{t("New password")}<span className="text-red-500"> *</span></span>
              <input className="input py-2.5" type="password" dir="ltr" autoComplete="new-password" minLength={8} autoFocus value={password} onChange={(e) => { setPassword(e.target.value); setError(null); }} required />
              <span className="mt-1 block text-xs text-slate-500">{t("At least 8 characters, with letters and numbers.")}</span>
            </label>
            <label className="block">
              <span className="label">{t("Confirm password")}<span className="text-red-500"> *</span></span>
              <input className="input py-2.5" type="password" dir="ltr" autoComplete="new-password" value={confirm} onChange={(e) => { setConfirm(e.target.value); setError(null); }} required />
            </label>
            {error && <FormError>{error}</FormError>}
            <button className="btn-primary w-full py-2.5" disabled={busy}>{t("Save new password")}</button>
          </form>
        </>
      )}
    </AuthShell>
  );
}
