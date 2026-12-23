import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * Security headers for the built site. GitHub Pages can't send custom
 * response headers, so the ones a page can set itself go in <meta> tags:
 * a Content Security Policy (only our own scripts run, and the page only
 * talks to our Supabase project and, when configured, PostHog) and a referrer policy.
 */
function securityHeaders(env: Record<string, string>): Plugin {
  const supabase = (env.VITE_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  const captcha = (env.VITE_TURNSTILE_SITE_KEY ?? "").trim() ? "https://challenges.cloudflare.com" : "";
  // PostHog analytics (EU): events go to the ingestion host; recordings and
  // surveys load extra scripts from its assets host.
  const posthog = (env.VITE_POSTHOG_KEY ?? "").trim()
    ? [(env.VITE_POSTHOG_HOST ?? "").trim().replace(/\/+$/, "") || "https://eu.i.posthog.com", "https://eu-assets.i.posthog.com"]
    : [];
  const csp = [
    "default-src 'self'",
    `script-src 'self'${captcha ? " " + captcha : ""}${posthog.length ? " " + posthog[1] : ""}`,
    // Inline style attributes are used for chart bars and progress widths.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    // Voice notes and videos in WhatsApp chats.
    "media-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self'${supabase ? ` ${supabase} ${supabase.replace(/^https:/, "wss:")}` : ""}${posthog.map((h) => " " + h).join("")}`,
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

/**
 * The service worker that makes ClassCollect installable and quick to open:
 * the app's own files are cached, pages load from the network when online and
 * from the cache when offline. Data from Supabase is never cached.
 */
function serviceWorker(): Plugin {
  return {
    name: "classcollect-service-worker",
    apply: "build",
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((f) => !f.endsWith(".map"));
      const files = ["./", "./index.html", "./manifest.webmanifest", "./favicon.svg",
        "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon.png",
        ...built.filter((f) => f !== "index.html" && !(f.endsWith(".woff2") && !f.includes("-latin-wght"))).map((f) => "./" + f)];
      const version = hash(files.join("\n"));
      this.emitFile({ type: "asset", fileName: "sw.js", source: SW_SOURCE(version, files) });
    },
  };
}

/** Short fingerprint of the file list: a new deploy gets a new cache. */
function hash(text: string) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

const SW_SOURCE = (version: string, files: string[]) => `// Generated at build time (vite.config.ts).
const CACHE = "classcollect-${version}";
const PRECACHE = ${JSON.stringify(files)};

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("classcollect-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // Only our own files. Supabase and everything else always go to the network.
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    // Newest page when online, the saved one when offline.
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put("./index.html", copy)); }
          return res;
        })
        .catch(() => caches.match("./index.html", { ignoreVary: true })),
    );
    return;
  }
  // Built files have unique names, so a saved copy is always right. (ignoreVary:
  // some servers mark files as varying by Origin, which would hide the copy.)
  e.respondWith(caches.match(req, { ignoreVary: true }).then((hit) => hit || fetch(req)));
});
`;

// The site is served from https://<user>.github.io/Classcollect/
export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: [react(), tailwindcss(), securityHeaders(loadEnv(mode, ".", "VITE_")), serviceWorker()],
}));
