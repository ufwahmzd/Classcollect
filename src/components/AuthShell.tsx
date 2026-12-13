import type { ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { Logo } from "./Logo";
import { LangButton, ThemeButton } from "./Layout";

/** Two-column layout shared by the sign-in and student sign-up pages. */
export function AuthShell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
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
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 pb-12">{children}</div>
      </div>
    </div>
  );
}
