import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, Share, SquarePlus } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { Modal } from "./ui";

// "Install app": Chrome, Edge and Android offer their own install prompt; on
// iPhone and iPad we explain Safari's "Add to Home Screen" instead. Hidden
// once ClassCollect runs as an installed app.

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallPrompt;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    emit();
  });
}

function isInstalled() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

function isIos() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function InstallButton({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  const prompt = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => deferred);
  const [help, setHelp] = useState(false);
  const [installed, setInstalled] = useState(isInstalled);

  useEffect(() => {
    const mq = window.matchMedia("(display-mode: standalone)");
    const on = () => setInstalled(isInstalled());
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  if (installed || (!prompt && !isIos())) return null;

  const install = async () => {
    if (!prompt) return setHelp(true);
    await prompt.prompt();
    await prompt.userChoice.catch(() => undefined);
    deferred = null;
    emit();
  };

  return (
    <>
      <button className={compact ? "icon-btn size-9" : "btn-secondary px-3"} onClick={install} title={t("Install app")} aria-label={t("Install app")}>
        <Download size={18} />{!compact && <span className="hidden sm:inline">{t("Install app")}</span>}
      </button>
      <Modal open={help} onClose={() => setHelp(false)} title={t("Install ClassCollect")}
        footer={<button className="btn-primary" onClick={() => setHelp(false)}>{t("OK")}</button>}>
        <p className="text-sm text-slate-600 dark:text-slate-300">{t("Add ClassCollect to your Home Screen to open it like any other app:")}</p>
        <ol className="mt-4 space-y-3 text-sm">
          <li className="flex items-center gap-3"><Share size={20} className="shrink-0 text-brand-600" />{t("In Safari, tap the Share button.")}</li>
          <li className="flex items-center gap-3"><SquarePlus size={20} className="shrink-0 text-brand-600" />{t("Choose “Add to Home Screen”, then tap Add.")}</li>
        </ol>
      </Modal>
    </>
  );
}
