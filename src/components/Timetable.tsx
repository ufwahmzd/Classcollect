import type React from "react";
import { useI18n } from "../lib/i18n";
import { fromISO, today } from "../lib/dates";
import type { Db, Group } from "../lib/types";
import { Empty } from "./ui";
import { byId } from "../lib/lookup";

/** One class on the weekly timetable. */
export interface TimetableItem {
  day: number; // 0 = Sunday
  start: string; // HH:MM
  end: string;
  title: string;
  sub: string;
  room: string;
  /** Short label at the bottom right, e.g. the group. */
  tag: string;
  colorKey: string;
}

const DAYS = [6, 0, 1, 2, 3, 4, 5]; // the week starts on Saturday in Egypt

const mins = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + (m || 0); };

/** The timetable items for some groups (only groups still running). */
export function timetableFor(db: Db, groups: Group[], show: "instructor" | "group" = "instructor", on = today()): TimetableItem[] {
  return groups.filter((g) => g.endDate >= on).flatMap((g) => {
    const c = byId(db.courses, g.courseId);
    const ins = db.instructors.find((x) => x.id === (g.instructorId ?? c?.instructorId));
    return g.schedule.map((s) => ({
      day: s.day, start: s.start, end: s.end, title: c?.name ?? "—",
      sub: show === "instructor" ? (ins?.name ?? "") : "",
      tag: g.name, room: g.room, colorKey: g.courseId,
    }));
  });
}

/**
 * A week table: days down the side, numbered periods across, a box per class
 * (start | end, group, course, instructor, room). Scrolls sideways on phones.
 */
export function Timetable({ items }: { items: TimetableItem[] }) {
  const { t, weekday, time } = useI18n();
  if (!items.length) return <Empty>{t("No classes on your timetable yet.")}</Empty>;
  // Periods: the spans between every start and end time in the week.
  const marks = [...new Set(items.flatMap((i) => [mins(i.start), mins(i.end)]))].sort((x, y) => x - y);
  const periods = marks.slice(0, -1).map((m, k) => ({ from: m, to: marks[k + 1] }));
  const col = (m: number) => marks.indexOf(m);
  const todayDow = fromISO(today()).getDay();
  const days = DAYS.filter((d) => d !== 5 || items.some((i) => i.day === 5));
  const hh = (m: number) => time(`${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`);

  return (
    <div className="bg-slate-200 p-2 dark:bg-slate-800" data-testid="timetable">
     <div className="overflow-x-auto overscroll-x-contain rounded focus-visible:outline-2 focus-visible:outline-brand-500" tabIndex={0} role="region" aria-label={t("Weekly timetable")} data-testid="timetable-scroll">
      <table className="w-full border-separate border-spacing-0 text-xs" style={{ minWidth: 112 + periods.length * 152 }}>
        <thead>
          <tr>
            <th className="sticky start-0 z-20 w-24 bg-slate-200 dark:bg-slate-800" />
            {periods.map((p, k) => (
              <th key={k} className="min-w-[9.5rem] border-e border-white/40 bg-brand-800 px-2 py-1.5 text-center font-semibold text-white">
                <div className="text-sm">{k + 1}</div>
                <div className="font-normal opacity-80">{hh(p.from)}</div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {days.map((d) => {
            const todays = items.filter((i) => i.day === d).sort((x, y) => mins(x.start) - mins(y.start));
            // Classes that overlap go on extra rows of the same day.
            const lanes: TimetableItem[][] = [];
            for (const i of todays) {
              const lane = lanes.find((l) => mins(l[l.length - 1].end) <= mins(i.start));
              if (lane) lane.push(i); else lanes.push([i]);
            }
            if (!lanes.length) lanes.push([]);
            const isToday = d === todayDow;
            return lanes.map((lane, li) => {
              const cells: React.ReactNode[] = [];
              let c = 0;
              for (const i of lane) {
                const s = col(mins(i.start)), e = col(mins(i.end));
                for (; c < s; c++) cells.push(<td key={`e${c}`} className="border-e border-b border-slate-300/60 bg-slate-200 dark:border-slate-700 dark:bg-slate-800" />);
                cells.push(
                  <td key={`c${s}`} colSpan={e - s} className="border-b border-slate-300/60 p-1 align-top dark:border-slate-700">
                    <div className="h-full border border-slate-400 bg-white text-center text-slate-900 dark:border-slate-500 dark:bg-slate-900 dark:text-slate-100" data-testid="timetable-class"
                      title={`${i.title} · ${i.sub} · ${time(i.start)}–${time(i.end)}${i.room ? ` · ${i.room}` : ""}`}>
                      <div className="grid grid-cols-2 border-b border-slate-400 dark:border-slate-500">
                        <span className="border-e border-slate-400 px-1 py-0.5 dark:border-slate-500">{time(i.start)}</span>
                        <span className="px-1 py-0.5">{time(i.end)}</span>
                      </div>
                      <div className={`px-1 pt-1 font-bold ${i.sub ? "" : "border-b border-slate-400 pb-1 dark:border-slate-500"}`} dir="auto">{i.title}</div>
                      {i.sub && <div className="border-b border-slate-400 px-1 pb-1 text-slate-600 dark:border-slate-500 dark:text-slate-300" dir="auto">{i.sub}</div>}
                      <div className="grid grid-cols-2">
                        <span className="truncate border-e border-slate-400 px-1 py-0.5 dark:border-slate-500" dir="auto">{i.room || "—"}</span>
                        <span className="truncate px-1 py-0.5" dir="auto">{i.tag}</span>
                      </div>
                    </div>
                  </td>,
                );
                c = e;
              }
              for (; c < periods.length; c++) cells.push(<td key={`e${c}`} className="border-e border-b border-slate-300/60 bg-slate-200 dark:border-slate-700 dark:bg-slate-800" />);
              return (
                <tr key={`${d}-${li}`} className="h-14" data-testid={li === 0 ? "timetable-day" : undefined}>
                  {li === 0 && (
                    <th rowSpan={lanes.length} className={`sticky start-0 z-20 border-b border-white/40 px-2 shadow-[4px_0_6px_-2px_rgb(11_26_51/0.35)] rtl:shadow-[-4px_0_6px_-2px_rgb(11_26_51/0.35)] text-center text-sm font-semibold text-white ${isToday ? "bg-brand-900" : "bg-brand-800"}`}>
                      {weekday(d, "long")}
                      {isToday && <div className="text-xs font-normal opacity-80">{t("Today")}</div>}
                    </th>
                  )}
                  {cells}
                </tr>
              );
            });
          })}
        </tbody>
      </table>
     </div>
    </div>
  );
}
