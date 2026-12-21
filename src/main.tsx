import "@fontsource-variable/inter/wght.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { I18nProvider } from "./lib/i18n";
import { initAnalytics } from "./lib/analytics";
import { startTableCards } from "./lib/tableCards";
import "./index.css";

// No zooming inside the app. iPhones ignore the viewport setting in
// index.html, so pinch gestures are stopped here too; so is pinching on a
// laptop trackpad (it arrives as a wheel event with Ctrl held).
const noZoom = (e: Event) => e.preventDefault();
document.addEventListener("gesturestart", noZoom, { passive: false });
document.addEventListener("gesturechange", noZoom, { passive: false });
document.addEventListener("touchmove", (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
document.addEventListener("wheel", (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });

// Installable app: register the service worker in the built site only.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => undefined));
}

initAnalytics();
startTableCards();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
);
