import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * Security headers for the built site. GitHub Pages can't send custom
 * response headers, so the ones a page can set itself go in <meta> tags:
 * a Content Security Policy (only our own scripts run, and the page only
 * talks to our Supabase project) and a referrer policy.
 */
function securityHeaders(env: Record<string, string>): Plugin {
  const supabase = (env.VITE_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  const captcha = (env.VITE_TURNSTILE_SITE_KEY ?? "").trim() ? "https://challenges.cloudflare.com" : "";
  const csp = [
    "default-src 'self'",
    `script-src 'self'${captcha ? " " + captcha : ""}`,
    // Inline style attributes are used for chart bars and progress widths.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self'${supabase ? ` ${supabase} ${supabase.replace(/^https:/, "wss:")}` : ""}`,
    `frame-src ${captcha || "'none'"}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // Load nothing over plain http (skipped for a local test server).
    ...(supabase.startsWith("http://") ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
  return {
    name: "classcollect-security-headers",
    apply: "build",
    transformIndexHtml() {
      return [
        { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: csp }, injectTo: "head-prepend" },
        { tag: "meta", attrs: { name: "referrer", content: "strict-origin-when-cross-origin" }, injectTo: "head-prepend" },
      ];
    },
  };
}

// The site is served from https://<user>.github.io/Classcollect/
export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: [react(), tailwindcss(), securityHeaders(loadEnv(mode, ".", "VITE_"))],
}));
