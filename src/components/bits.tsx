import { useState } from "react";
import { useI18n } from "../lib/i18n";
import type { ClassSlot } from "../lib/types";
import type { InstallmentStatus } from "../lib/logic";
import { signOut, useAppState } from "../lib/store";
import { Badge, confirmDialog, type BadgeTone } from "./ui";

export function ScheduleChips({ schedule }: { schedule: ClassSlot[] }) {
  const { weekday, time } = useI18n();
  const order = (d: number) => (d + 1) % 7; // week starts on Saturday in Egypt
  return (
    <div className="flex flex-wrap gap-1.5">
      {[...schedule].sort((a, b) => order(a.day) - order(b.day)).map((s, i) => (
        <span key={i} className="chip">
          <b className="font-semibold">{weekday(s.day)}</b> {time(s.start)}–{time(s.end)}
        </span>
      ))}
    </div>
  );
}

const INST: Record<InstallmentStatus, { tone: BadgeTone; label: string }> = {
  paid: { tone: "green", label: "Paid" },
  partial: { tone: "amber", label: "Partial" },
  overdue: { tone: "red", label: "Overdue" },
  upcoming: { tone: "sky", label: "Upcoming" },
};

export function InstallmentBadge({ status }: { status: InstallmentStatus }) {
  const { t } = useI18n();
  return <Badge tone={INST[status].tone}>{t(INST[status].label)}</Badge>;
}

export function ActiveBadge({ status }: { status: string }) {
  const { t } = useI18n();
  const tone: BadgeTone = status === "active" ? "green" : status === "completed" ? "indigo" : "gray";
  return <Badge tone={tone}>{t(status.charAt(0).toUpperCase() + status.slice(1))}</Badge>;
}

/** Simple responsive bar chart with hover values. */
export function BarChart({ data, format }: { data: { label: string; value: number }[]; format: (n: number) => string }) {
  const { num } = useI18n();
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const step = niceStep(max / 4);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const short = (n: number) => (n >= 1000 ? num(n / 1000, 1) + "K" : num(n));

  return (
    <div className="flex h-72 gap-3" dir="ltr">
      <div className="relative w-10 shrink-0 text-xs text-slate-500">
        <div className="absolute inset-x-0 top-0 bottom-6">
          {ticks.map((tk) => (
            <span key={tk} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(tk / top) * 100}%` }}>{short(tk)}</span>
          ))}
        </div>
      </div>
      <div className="relative flex-1">
        <div className="absolute inset-x-0 top-0 bottom-6">
          {ticks.map((tk) => (
            <div key={tk} className="absolute inset-x-0 border-t border-slate-100 dark:border-slate-800" style={{ bottom: `${(tk / top) * 100}%` }} />
          ))}
          <div className="absolute inset-0 flex items-end gap-[3%] px-[1%]">
            {data.map((d, i) => (
              <div key={i} className="relative flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <div
                  className={`w-full rounded-t-md transition-colors ${hover === i ? "bg-brand-700" : "bg-brand-600"}`}
                  style={{ height: `${(d.value / top) * 100}%`, minHeight: d.value > 0 ? 3 : 0 }}
                />
                {hover === i && (
                  <div className="absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 rounded-md bg-slate-900 px-2 py-1 text-xs whitespace-nowrap text-white shadow">
                    {d.label}: {format(d.value)}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 flex gap-[3%] px-[1%] text-center text-xs text-slate-500">
          {data.map((d, i) => <div key={i} className={`flex min-w-0 flex-1 text-[11px] whitespace-nowrap sm:text-xs ${i === 0 ? "justify-start" : i === data.length - 1 ? "justify-end" : "justify-center"} ${i % 2 ? "max-sm:invisible" : ""}`}><span>{d.label}</span></div>)}
        </div>
      </div>
    </div>
  );
}

function niceStep(raw: number) {
  if (raw <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

/** Sign out, asking first when changes are still waiting to be saved (they'd be lost). */
export function useSignOut() {
  const { t } = useI18n();
  const { saving } = useAppState();
  return () => {
    if (saving > 0 && !confirmDialog(t("Some changes haven't been saved yet. If you sign out now, they're lost. Sign out anyway?"))) return;
    signOut();
  };
}
