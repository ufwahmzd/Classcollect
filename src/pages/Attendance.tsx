import { useEffect, useMemo, useState } from "react";
import { Info, CheckCheck } from "lucide-react";
import { mutate, useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { fromISO, today } from "../lib/dates";
import { attendanceFor, groupEnrollments, newId } from "../lib/logic";
import type { AttendanceMark } from "../lib/types";
import { PageHeader, Tabs, Empty, Badge } from "../components/ui";
import { ScheduleChips } from "../components/bits";
import { byId } from "../lib/lookup";

const MARKS: { key: AttendanceMark; label: string; on: string }[] = [
  { key: "present", label: "Present", on: "bg-emerald-600 border-emerald-600 text-white" },
  { key: "late", label: "Late", on: "bg-amber-500 border-amber-500 text-white" },
  { key: "absent", label: "Absent", on: "bg-red-600 border-red-600 text-white" },
];

export default function Attendance() {
  const db = useDb();
  const { t, num, date } = useI18n();
  const T = today();
  const options = useMemo(() => {
    return db.groups
      .map((g) => ({ g, c: byId(db.courses, g.courseId)! }))
      .sort((a, b) => Number(b.g.endDate >= T) - Number(a.g.endDate >= T) || a.c.name.localeCompare(b.c.name));
  }, [db, T]);
  // Start on a group that has class today, if there is one.
  const [gid, setGid] = useState(() => {
    const dow = fromISO(T).getDay();
    const live = options.find(({ g }) => g.startDate <= T && g.endDate >= T && g.schedule.some((s) => s.day === dow));
    return (live ?? options[0])?.g.id ?? "";
  });
  const [day, setDay] = useState(T);
  const [tab, setTab] = useState<"take" | "history">("take");
  const g = byId(db.groups, gid);
  const existing = db.sessions.find((s) => s.groupId === gid && s.date === day);
  const members = g ? groupEnrollments(db, g.id).filter((e) => e.enrolledAt <= day).map((e) => byId(db.students, e.studentId)!).sort((a, b) => a.name.localeCompare(b.name)) : [];

  // Only what was tapped here; everything else shows what's saved, so QR
  // check-ins that arrive while this page is open appear and aren't overwritten.
  const [edits, setEdits] = useState<Record<string, AttendanceMark>>({});
  const [saved, setSaved] = useState(false);
  const marks: Record<string, AttendanceMark> = { ...existing?.marks, ...edits };
  useEffect(() => {
    setEdits({});
    setSaved(false);
  }, [gid, day]);

  const isClassDay = g ? g.schedule.some((s) => s.day === fromISO(day).getDay()) : false;
  const complete = members.length > 0 && members.every((m) => marks[m.id]);

  const save = () => {
    const ok = mutate((d) => {
      const s = d.sessions.find((x) => x.groupId === gid && x.date === day);
      if (s) Object.assign(s.marks, edits);
      else d.sessions.push({ id: newId("ses"), groupId: gid, date: day, marks: edits });
    });
    if (!ok) return;
    setEdits({});
    setSaved(true);
  };

  const history = db.sessions.filter((s) => s.groupId === gid).sort((a, b) => b.date.localeCompare(a.date));

  return (
    <>
      <PageHeader title={t("Attendance")} subtitle={t("Take attendance by session and review history")} />
      <div className="card p-5">
        <div className="grid gap-4 md:grid-cols-[1fr_16rem]">
          <label className="block">
            <span className="label">{t("Course group")}</span>
            <select className="input" value={gid} onChange={(e) => setGid(e.target.value)}>
              {options.map(({ g, c }) => <option key={g.id} value={g.id}>{c.name} — {g.name}{g.endDate < T ? ` (${t("ended")})` : ""}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="label">{t("Session date")}</span>
            <input className="input" type="date" value={day} max={T} onChange={(e) => setDay(e.target.value)} />
          </label>
        </div>
        {g && <div className="mt-3"><ScheduleChips schedule={g.schedule} /></div>}
      </div>

      <div className="card mt-6">
        <Tabs value={tab} onChange={setTab} tabs={[{ key: "take", label: t("Take attendance") }, { key: "history", label: t("History") }]} />
        {tab === "take" && (
          <>
            <div className="space-y-2 p-4">
              {existing && <div className="flex items-center gap-2 rounded-lg bg-sky-50 px-4 py-3 text-sm text-sky-800 dark:bg-sky-500/10 dark:text-sky-300"><Info size={18} />{t("Attendance for this session was already saved — you are editing it.")}</div>}
              {!isClassDay && <div className="flex items-center gap-2 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"><Info size={18} />{t("This group has no class on this day. You can still record a make-up session.")}</div>}
              {saved && <div className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">{t("Attendance saved.")}</div>}
            </div>
            <ul>
              {members.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 dark:border-slate-800">
                  <span className="font-medium">{m.name}</span>
                  <div className="flex gap-2">
                    {MARKS.map((mk) => (
                      <button key={mk.key}
                        className={`min-w-20 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${marks[m.id] === mk.key ? mk.on : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"}`}
                        aria-pressed={marks[m.id] === mk.key}
                        onClick={() => { setEdits({ ...edits, [m.id]: mk.key }); setSaved(false); }}>
                        {t(mk.label)}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
            {!members.length && <Empty>{t("No students enrolled in this group on this date.")}</Empty>}
            {members.length > 0 && (
              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 p-4 dark:border-slate-800">
                <button className="btn-secondary" onClick={() => { setEdits(Object.fromEntries(members.map((m) => [m.id, "present" as const]))); setSaved(false); }}><CheckCheck size={16} />{t("Mark all present")}</button>
                <button className="btn-primary" onClick={save} disabled={!complete} title={complete ? undefined : t("Mark every student first")}>{t("Save attendance")}</button>
              </div>
            )}
          </>
        )}
        {tab === "history" && g && (
          <div className="grid gap-6 p-5 lg:grid-cols-2">
            <div>
              <h3 className="mb-3 font-semibold">{t("Sessions")}</h3>
              <div className="table-wrap rounded-lg border border-slate-100 dark:border-slate-800">
                <table className="table">
                  <thead><tr><th>{t("Date")}</th><th className="num">{t("Present")}</th><th className="num">{t("Late")}</th><th className="num">{t("Absent")}</th></tr></thead>
                  <tbody>
                    {history.map((s) => {
                      const v = Object.values(s.marks);
                      return (
                        <tr key={s.id} className="cursor-pointer" onClick={() => { setDay(s.date); setTab("take"); }}>
                          <td className="whitespace-nowrap text-brand-600">{date(s.date, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</td>
                          <td className="num">{num(v.filter((x) => x === "present").length)}</td>
                          <td className="num">{num(v.filter((x) => x === "late").length)}</td>
                          <td className="num">{num(v.filter((x) => x === "absent").length)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {!history.length && <Empty>{t("No sessions recorded yet.")}</Empty>}
              </div>
            </div>
            <div>
              <h3 className="mb-3 font-semibold">{t("Students")}</h3>
              <div className="table-wrap rounded-lg border border-slate-100 dark:border-slate-800">
                <table className="table">
                  <thead><tr><th>{t("Name")}</th><th className="num">{t("Sessions")}</th><th className="num">{t("Attendance %")}</th></tr></thead>
                  <tbody>
                    {groupEnrollments(db, g.id).map((e) => {
                      const s = byId(db.students, e.studentId)!;
                      const a = attendanceFor(db, s.id, g.id);
                      return (
                        <tr key={e.id}>
                          <td className="font-medium">{s.name}</td>
                          <td className="num">{num(a.present + a.late)} / {num(a.total)}</td>
                          <td className="num">{a.rate == null ? "—" : <Badge tone={a.rate >= 85 ? "green" : a.rate >= 70 ? "amber" : "red"}>{num(a.rate, 1)}%</Badge>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
