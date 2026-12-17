import { Link, NavLink } from "react-router-dom";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useAppState } from "../lib/store";
import { LEGAL, LEGAL_PAGES, OPERATOR, type LegalPage } from "../lib/legal";
import { Logo } from "../components/Logo";
import { LangButton, ThemeButton } from "../components/Layout";

const LABEL: Record<LegalPage, string> = { privacy: "Privacy", terms: "Terms", refunds: "Refunds", cookies: "Cookies" };

/** Privacy policy, terms, refund policy and cookie policy: open to everyone, signed in or not. */
export default function Legal({ page }: { page: LegalPage }) {
  const { t, lang, date } = useI18n();
  const { user } = useAppState();
  const doc = LEGAL[lang === "ar" ? "ar" : "en"][page];
  const Back = lang === "ar" ? ArrowRight : ArrowLeft;
  return (
    <div className="min-h-svh bg-slate-50 dark:bg-slate-950">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <Link to="/" aria-label={t("ClassCollect home")}><Logo small /></Link>
          <div className="ms-auto flex gap-2"><ThemeButton /><LangButton compact /></div>
        </div>
        <nav aria-label={t("Legal")} className="mx-auto flex max-w-3xl gap-1 overflow-x-auto px-4 pb-2">
          {LEGAL_PAGES.map((p) => (
            <NavLink key={p} to={`/${p}`} className={({ isActive }) => `rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap ${isActive ? "bg-brand-600 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}>
              {t(LABEL[p])}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8" data-testid="legal-page">
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:underline"><Back size={15} aria-hidden="true" />{t(user ? "Back to ClassCollect" : "Back to sign in")}</Link>
        <h1 className="mt-4 text-3xl font-bold tracking-tight">{doc.title}</h1>
        <p className="mt-1 text-sm text-slate-500">{t("Last updated {d}", { d: date(OPERATOR.updated) })}</p>
        <p className="mt-6 text-lg leading-relaxed text-slate-700 dark:text-slate-200">{doc.intro}</p>
        {doc.sections.map((s) => (
          <section key={s.h} className="mt-8">
            <h2 className="text-xl font-semibold">{s.h}</h2>
            {s.p?.map((x) => <p key={x} className="mt-3 leading-relaxed text-slate-700 dark:text-slate-300">{x}</p>)}
            {s.list && <ul className="mt-3 list-disc space-y-2 ps-6 leading-relaxed text-slate-700 dark:text-slate-300">{s.list.map((x) => <li key={x}>{x}</li>)}</ul>}
          </section>
        ))}
        <section className="card mt-10 p-5" data-testid="business-details">
          <h2 className="text-lg font-semibold">{t("Business details")}</h2>
          <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-slate-500">{t("Service")}</dt><dd>{OPERATOR.name}</dd>
            <dt className="text-slate-500">{t("Contact")}</dt><dd><a className="text-brand-600 hover:underline" href={`mailto:${OPERATOR.email}`} dir="ltr">{OPERATOR.email}</a></dd>
            <dt className="text-slate-500">{t("Country")}</dt><dd>{OPERATOR.country[lang === "ar" ? "ar" : "en"]}</dd>
            {OPERATOR.address && <><dt className="text-slate-500">{t("Address")}</dt><dd dir="auto">{OPERATOR.address}</dd></>}
            {OPERATOR.registration && <><dt className="text-slate-500">{t("Registration")}</dt><dd dir="auto">{OPERATOR.registration}</dd></>}
          </dl>
        </section>
      </main>
    </div>
  );
}

/** Small row of links to the legal pages, for footers. */
export function LegalLinks({ className = "" }: { className?: string }) {
  const { t } = useI18n();
  return (
    <nav aria-label={t("Legal")} className={`flex flex-wrap gap-x-4 gap-y-1 text-xs ${className}`} data-testid="legal-links">
      {LEGAL_PAGES.map((p) => <a key={p} href={`#/${p}`} className="hover:underline">{t(LABEL[p])}</a>)}
    </nav>
  );
}

/** The required tick box on sign-up forms. */
export function AgreeBox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  const { t } = useI18n();
  const [a, b] = t("I agree to the {terms} and the {privacy}.", { terms: "\u0001", privacy: "\u0002" }).split("\u0001");
  const [b1, b2] = b.split("\u0002");
  return (
    <label className="flex items-start gap-3 text-sm text-slate-600 dark:text-slate-300">
      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand-600" required checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid="agree" />
      <span>
        {a}<a href="#/terms" target="_blank" rel="noopener" className="font-medium text-brand-600 underline">{t("Terms and conditions")}</a>{b1}
        <a href="#/privacy" target="_blank" rel="noopener" className="font-medium text-brand-600 underline">{t("Privacy policy")}</a>{b2}
      </span>
    </label>
  );
}
