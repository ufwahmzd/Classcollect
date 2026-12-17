import { LegalLinks } from "../pages/Legal";
import type { ReactNode } from "react";
import { CheckCircle2, MailCheck } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { Logo } from "./Logo";
import { LangButton, ThemeButton } from "./Layout";
import { InstallButton } from "./Install";

/** Two-column layout shared by the sign-in and student sign-up pages. */
export function AuthShell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-slate-900 p-12 text-white lg:flex lg:flex-col">
        <div className="absolute -top-40 end-0 size-[36rem] rounded-full bg-brand-600/30 blur-3xl" />
        <div className="absolute -bottom-40 -start-20 size-[28rem] rounded-full bg-brand-400/20 blur-3xl" />
        <div className="relative"><Logo light /></div>
        <div className="relative my-auto">
          <h2 className="max-w-lg text-4xl leading-tight font-bold">{t("Run your training center with confidence")}</h2>
          <ul className="mt-8 space-y-4 text-lg text-slate-300">
            {["Track payments, installments and balances in EGP", "Attendance by session with percentages", "Arabic & English, on any device"].map((s) => (
              <li key={s} className="flex items-center gap-3"><CheckCircle2 className="text-brand-500" size={22} />{t(s)}</li>
            ))}
          </ul>
        </div>
        <div className="relative text-sm text-slate-400">© {new Date().getFullYear()} ClassCollect</div>
      </div>

      <div className="flex flex-col bg-white dark:bg-slate-950">
        <div className="flex items-center justify-between p-4 sm:p-6">
          <div className="lg:invisible"><Logo small /></div>
          <div className="flex items-center gap-2"><InstallButton /><ThemeButton /><LangButton /></div>
        </div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 pb-12">{children}</div>
        <LegalLinks className="justify-center px-6 pb-6 text-slate-500 dark:text-slate-400" />
      </div>
    </div>
  );
}

export function FormError({ children }: { children: ReactNode }) {
  return <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{children}</div>;
}

/** Shown after signing up when the account still needs its email confirmed. */
export function CheckEmail({ email }: { email: string }) {
  const { t } = useI18n();
  return (
    <div className="text-center">
      <div className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-50 text-emerald-700 dark:text-emerald-400 dark:bg-emerald-500/10"><MailCheck size={28} /></div>
      <h1 className="mt-5 text-2xl font-bold tracking-tight">{t("Check your email")}</h1>
      <p className="mt-3 text-slate-600 dark:text-slate-300">
        {t("We sent a confirmation link to {email}. Open it to activate your account, then sign in.", { email })}
      </p>
      <p className="mt-3 text-sm text-slate-500">{t("Can't find it? Look in your spam folder.")}</p>
    </div>
  );
}
