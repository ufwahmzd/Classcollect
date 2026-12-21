// English is written directly in the screens; ar.ts maps each English string to
// Arabic. Placeholders like {n} are filled from the vars argument.

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Lang } from "./types";
import { AR } from "./ar";
import { fromISO } from "./dates";

const LANG_KEY = "classcollect.lang";
const THEME_KEY = "classcollect.theme";

type Vars = Record<string, string | number>;

interface I18n {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (s: string, vars?: Vars) => string;
  money: (n: number) => string;
  num: (n: number, digits?: number) => string;
  date: (iso: string, opts?: Intl.DateTimeFormatOptions) => string;
  weekday: (day: number, style?: "short" | "long") => string;
  time: (hhmm: string) => string;
  dark: boolean;
  setDark: (d: boolean) => void;
}

const Ctx = createContext<I18n | null>(null);

function fill(s: string, vars?: Vars) {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem(LANG_KEY) as Lang) || "en");
  const [dark, setDarkState] = useState<boolean>(() => {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved) return saved === "dark";
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  });

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  // Follow the device's light/dark setting live, until a theme is picked here.
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const on = (e: MediaQueryListEvent) => { if (!localStorage.getItem(THEME_KEY)) setDarkState(e.matches); };
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  const value = useMemo<I18n>(() => {
    const locale = lang === "ar" ? "ar-EG" : "en-GB";
    const nf0 = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
    return {
      lang,
      setLang: (l) => {
        localStorage.setItem(LANG_KEY, l);
        setLangState(l);
      },
      t: (s, vars) => fill(lang === "ar" ? AR[s] ?? s : s, vars),
      // A non-breaking space keeps "EGP" and the amount on one line on narrow screens.
      money: (n) => (lang === "ar" ? `${nf0.format(n)}\u00a0ج.م` : `EGP\u00a0${nf0.format(n)}`),
      num: (n, digits = 0) => new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(n),
      date: (iso, opts) =>
        iso ? new Intl.DateTimeFormat(locale, opts ?? { day: "numeric", month: "short", year: "numeric" }).format(fromISO(iso)) : "—",
      weekday: (day, style = "short") =>
        new Intl.DateTimeFormat(locale, { weekday: style }).format(new Date(2024, 0, 7 + day)), // 7 Jan 2024 was a Sunday
      time: (hhmm) => {
        const [h, m] = hhmm.split(":").map(Number);
        return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-US", { hour: "numeric", minute: "2-digit" }).format(new Date(2024, 0, 1, h, m));
      },
      dark,
      setDark: (d) => {
        localStorage.setItem(THEME_KEY, d ? "dark" : "light");
        setDarkState(d);
      },
    };
  }, [lang, dark]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n outside I18nProvider");
  return v;
}
