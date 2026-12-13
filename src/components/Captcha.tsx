import { useEffect, useRef } from "react";
import { useI18n } from "../lib/i18n";

// Bot protection with Cloudflare Turnstile. It is switched on by setting
// VITE_TURNSTILE_SITE_KEY at build time and turning on CAPTCHA protection
// (provider Turnstile, with the secret key) in Supabase → Authentication →
// Attack Protection. Without a site key nothing is shown and no token is sent.

export const CAPTCHA_SITE_KEY = ((import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) ?? "").trim();
export const captchaEnabled = CAPTCHA_SITE_KEY !== "";

interface Turnstile {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  remove(id: string): void;
}
declare global {
  interface Window { turnstile?: Turnstile }
}

let loading: Promise<void> | null = null;
function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { loading = null; reject(new Error("captcha script")); };
    document.head.appendChild(s);
  });
  return loading;
}

/**
 * The security check. Calls onToken with a one-time token (or "" when it
 * expires). Change `resetKey` after every attempt to get a fresh token.
 */
export function Captcha({ onToken, resetKey = 0 }: { onToken: (token: string) => void; resetKey?: number }) {
  const { lang, dark } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const cb = useRef(onToken);
  cb.current = onToken;

  useEffect(() => {
    if (!captchaEnabled || !box.current) return;
    let id: string | null = null;
    let gone = false;
    cb.current("");
    loadScript().then(() => {
      if (gone || !box.current || !window.turnstile) return;
      id = window.turnstile.render(box.current, {
        sitekey: CAPTCHA_SITE_KEY,
        language: lang,
        theme: dark ? "dark" : "light",
        size: "flexible",
        callback: (t: string) => cb.current(t),
        "expired-callback": () => cb.current(""),
        "error-callback": () => cb.current(""),
      });
    }).catch(() => undefined);
    return () => {
      gone = true;
      if (id && window.turnstile) window.turnstile.remove(id);
    };
  }, [lang, dark, resetKey]);

  if (!captchaEnabled) return null;
  return <div ref={box} className="min-h-[65px]" />;
}

/** Message key when the check hasn't been completed yet. */
export function captchaMissing(token: string): string | null {
  return captchaEnabled && !token ? "Please complete the security check and try again." : null;
}
