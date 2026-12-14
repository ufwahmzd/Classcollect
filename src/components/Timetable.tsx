import { useI18n } from "../lib/i18n";
import { fromISO, today } from "../lib/dates";
import type { Db, Group } from "../lib/types";
import { Empty } from "./ui";

/** One class on the weekly timetable. */
export interface TimetableItem {
  day: number; // 0 = Sunday
  start: string; // HH:MM
  end: string;
  title: string;
  sub: string;
  room: string;
  /** Same key, same colour (usually the course). */
  colorKey: string;
}

const COLORS = [
  "border-brand-500 bg-brand-50 text-brand-900 dark:bg-brand-500/15 dark:text-brand-100",
  "border-emerald-500 bg-emerald-50 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-100",
  "border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-500/15 dark:text-amber-100",
  "border-sky-500 bg-sky-50 text-sky-900 dark:bg-sky-500/15 dark:text-sky-100",
  "border-rose-500 bg-rose-50 text-rose-900 dark:bg-rose-500/15 dark:text-rose-100",
  "border-violet-500 bg-violet-50 text-violet-900 dark:bg-violet-500/15 dark:text-violet-100",
  "border-teal-500 bg-teal-50 text-teal-900 dark:bg-teal-500/15 dark:text-teal-100",
];

const HOUR = 112; // px per hour
const LANE = 84; // px per row of classes
const DAYS = [6, 0, 1, 2, 3, 4, 5]; // the week starts on Saturday in Egypt

const mins = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + (m || 0); };

/** The timetable items for some groups (only groups still running). */
export function timetableFor(db: Db, groups: Group[], show: "instructor" | "group" = "instructor", on = today()): TimetableItem[] {
  return groups.filter((g) => g.endDate >= on).flatMap((g) => {
    const c = db.courses.find((x) => x.id === g.courseId);
    const ins = db.instructors.find((x) => x.id === (g.instructorId ?? c?.instructorId));
    return g.schedule.map((s) => ({
      day: s.day, start: s.start, end: s.end, title: c?.name ?? "—",
      sub: show === "instructor" ? `${g.name}${ins ? ` · ${ins.name}` : ""}` : g.name,
      room: g.room, colorKey: g.courseId,
    }));
  });
}

/** A week grid: days down the side, hours across, a box per class. Scrolls sideways on phones. */
export function Timetable({ items }: { items: TimetableItem[] }) {
  const { t, weekday, time } = useI18n();
  if (!items.length) return <Empty>{t("No classes on your timetable yet.")}</Empty>;
  const from = Math.floor(Math.min(...items.map((i) => mins(i.start))) / 60);
  const to = Math.ceil(Math.max(...items.map((i) => mins(i.end))) / 60);
  const width = (to - from) * HOUR;
  const keys = [...new Set(items.map((i) => i.colorKey))];
  const todayDow = fromISO(today()).getDay();
  // Friday only shows if something is on it.
  const days = DAYS.filter((d) => d !== 5 || items.some((i) => i.day === 5));

  return (
    <div className="overflow-x-auto" data-testid="timetable">
      <div style={{ width: width + 112 }} className="min-w-full">
        <div className="flex border-b border-slate-200 dark:border-slate-700">
          <div className="sticky start-0 z-10 w-28 shrink-0 bg-white dark:bg-slate-900" />
          <div className="relative h-8" style={{ width }}>
            {Array.from({ length: to - from }, (_, k) => (
              <div key={k} className="absolute top-0 h-full border-s border-slate-200 ps-2 pt-1.5 text-xs text-slate-500 dark:border-slate-700"
                style={{ insetInlineStart: k * HOUR, width: HOUR }}>
                {time(`${from + k}:00`)}
              </div>
            ))}
          </div>
        </div>
        {days.map((d) => {
          const todays = items.filter((i) => i.day === d).sort((a, b) => mins(a.start) - mins(b.start));
          // Overlapping classes go on separate lanes.
          const laneEnds: number[] = [];
          const placed = todays.map((i) => {
            let lane = laneEnds.findIndex((e) => e <= mins(i.start));
            if (lane < 0) { lane = laneEnds.length; laneEnds.push(0); }
            laneEnds[lane] = mins(i.end);
            return { i, lane };
          });
          const height = Math.max(1, laneEnds.length) * LANE;
          const isToday = d === todayDow;
          return (
            <div key={d} className={`flex border-b border-slate-100 dark:border-slate-800 ${isToday ? "bg-brand-50/40 dark:bg-brand-500/5" : ""}`} data-testid="timetable-day">
              <div className={`sticky start-0 z-10 flex w-28 shrink-0 flex-col justify-center border-e border-slate-200 px-3 text-sm dark:border-slate-700 ${isToday ? "bg-brand-50 dark:bg-slate-800" : "bg-white dark:bg-slate-900"}`}>
                <span className={isToday ? "font-semibold text-brand-700 dark:text-white" : "font-medium"}>{weekday(d, "long")}</span>
                {isToday && <span className="text-xs text-brand-600 dark:text-brand-300">{t("Today")}</span>}
              </div>
              <div className="relative" style={{ width, height }}>
                {Array.from({ length: to - from }, (_, k) => (
                  <div key={k} className="absolute inset-y-0 border-s border-slate-100 dark:border-slate-800" style={{ insetInlineStart: k * HOUR }} />
                ))}
                {placed.map(({ i, lane }, n) => {
                  const start = mins(i.start) - from * 60;
                  const len = mins(i.end) - mins(i.start);
                  return (
                    <div key={n} data-testid="timetable-class"
                      className={`absolute overflow-hidden rounded-lg border-s-4 px-2 py-1.5 text-xs leading-snug shadow-sm ${COLORS[keys.indexOf(i.colorKey) % COLORS.length]}`}
                      style={{ insetInlineStart: (start / 60) * HOUR + 2, width: (len / 60) * HOUR - 4, top: lane * LANE + 4, height: LANE - 8 }}
                      title={`${i.title} · ${i.sub} · ${time(i.start)}–${time(i.end)}${i.room ? ` · ${i.room}` : ""}`}>
                      <div className="truncate font-semibold" dir="auto">{i.title}</div>
                      <div className="truncate opacity-80" dir="auto">{i.sub}</div>
                      <div className="truncate opacity-80">{time(i.start)}–{time(i.end)}{i.room && <> · {i.room}</>}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
