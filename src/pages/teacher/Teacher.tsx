import { useEffect, useState, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BookOpen, CalendarDays, CalendarRange, ClipboardList, Clock, FileBarChart, LayoutGrid, LogIn, LogOut, Settings, Timer, Users } from "lucide-react";
import { clock, useDb, useUser } from "../../lib/store";
import { useI18n } from "../../lib/i18n";
import { hoursText, instructorGroups, monthShifts, openShift, shiftMinutes, teacherCourses, teacherStudents, upcomingClasses } from "../../lib/logic";
import { monthKey, toISO, today } from "../../lib/dates";
import { Badge, Empty, Hero, PageHeader, StatCard, Tabs, greeting } from "../../components/ui";
import { Shell, type NavGroup } from "../../components/Layout";
import { TeacherCourse } from "../../components/Materials";
import { TeacherAttendance } from "../../components/QrAttendance";
import { TeacherLive } from "../../components/LiveClass";
import { MonthPicker } from "../../components/Reports";
import { Timetable, timetableFor } from "../../components/Timetable";
import type { Instructor } from "../../lib/types";
import { byId } from "../../lib/lookup";

/** The signed-in instructor, if any. */
export function useMe(): Instructor | undefined {
  const db = useDb();
  const user = useUser();
  return user?.kind === "instructor" ? byId(db.instructors, user.instructorId) : undefined;
}

/** Re-render every `ms` (for running clocks). */
function useTick(ms: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

/** Local time of an ISO timestamp, e.g. "9:05 AM". */
export function useClockTime() {
  const { time } = useI18n();
  return (iso: string) => {
    const d = new Date(iso);
    return time(`${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`);
  };
}

// ---------------------------------------------------------------- layout

/** The instructor's frame: a side menu like the staff one. */
export function TeacherLayout() {
  const db = useDb();
  const me = useMe();
  const { t, setLang } = useI18n();
  // First visit opens in the center's default language.
  useEffect(() => {
    if (!localStorage.getItem("classcollect.lang") && db.center.defaultLang) setLang(db.center.defaultLang);
  }, [db.center.defaultLang, setLang]);
  const groups = me ? instructorGroups(db, me.id).map((g) => g.id) : [];
  const toGrade = db.submissions.filter((s) => !s.gradedAt && db.materials.some((m) => m.id === s.materialId && (m.groupId === null || groups.includes(m.groupId)))).length;
  const badge = (n: number, title: string) => n > 0 ? <span className="nav-badge ms-auto rounded-full bg-amber-500 px-2 text-xs font-semibold text-white" title={title}>{n}</span> : undefined;
  const nav: NavGroup[] = [
    { section: "Teaching", items: [
      { to: "/", label: "Today", icon: LayoutGrid, end: true },
      { to: "/timetable", label: "Timetable", short: "Schedule", icon: CalendarRange },
      { to: "/courses", label: "My courses", short: "Courses", icon: BookOpen, badge: badge(toGrade, t("Answers to grade")) },
      { to: "/students", label: "My students", short: "Students", icon: Users },
      { to: "/reports", label: "Monthly reports", icon: FileBarChart },
    ] },
    { section: "Work", items: [
      { to: "/time", label: "Time clock", icon: Clock },
    ] },
    { section: "Account", items: [
      { to: "/settings", label: "Settings", icon: Settings },
    ] },
  ];
  const mine = useMemo(() => me ? teacherStudents(db, me.id) : [], [db, me]);
  return <Shell title={db.center.name} subtitle={t("Instructor")} groups={nav} footer={me && <ClockFooter instructorId={me.id} />}
    tabs={["/", "/timetable", "/courses", "/students"]}
    search={(q) => mine.filter((x) => x.student.name.toLowerCase().includes(q)).slice(0, 8)
      .map((x) => ({ id: "s:" + x.student.id, label: x.student.name, sub: x.enrollments.map((e) => byId(db.groups, e.groupId)?.name).filter(Boolean).join(" · "), to: `/students/${x.student.id}`, icon: Users, group: "My students" }))}
    person={me && { name: me.name, sub: t("Instructor") }} />;
}

/** Clock status at the bottom of the side menu. */
function ClockFooter({ instructorId }: { instructorId: string }) {
  const db = useDb();
  const { t } = useI18n();
  const hm = useClockTime();
  useTick(30000);
  const open = openShift(db, instructorId);
  return (
    <Link to="/time" className="flex items-center gap-3 rounded-lg bg-white/5 px-4 py-3 text-sm hover:bg-white/10" data-testid="clock-footer">
      <span className={`size-2.5 shrink-0 rounded-full ${open ? "animate-pulse bg-emerald-400" : "bg-slate-500"}`} />
      <span className="min-w-0 flex-1 truncate text-slate-300">{open ? t("Clocked in since {t}", { t: hm(open.start) }) : t("Clocked out")}</span>
      {open && <span className="font-semibold text-white">{hoursText(shiftMinutes(open), t)}</span>}
    </Link>
  );
}

// ---------------------------------------------------------------- clock

export function ClockCard() {
  const db = useDb();
  const me = useMe();
  const { t } = useI18n();
  const hm = useClockTime();
  const now = useTick(30000);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!me) return null;
  const open = openShift(db, me.id);
  const month = monthShifts(db, me.id, monthKey(today()), now);
  const todays = db.shifts.filter((s) => s.instructorId === me.id && toISO(new Date(s.start)) === today()).reduce((n, s) => n + shiftMinutes(s, now), 0);
  const go = async () => {
    setBusy(true);
    setErr(await clock(!open));
    setBusy(false);
  };
  return (
    <div className={`card flex flex-wrap items-center gap-4 p-5 text-slate-900 dark:text-slate-100 ${open ? "border-emerald-300 dark:border-emerald-500/40" : ""}`} data-testid="clock-card">
      <div className={`hidden size-12 shrink-0 place-items-center rounded-xl min-[480px]:grid ${open ? "bg-emerald-50 text-emerald-700 dark:text-emerald-400 dark:bg-emerald-500/10" : "bg-slate-100 text-slate-500 dark:bg-slate-800"}`}><Timer size={22} /></div>
      <div className="min-w-0 flex-1">
        <div className="font-semibold" data-testid="clock-status">{open ? t("Clocked in since {t}", { t: hm(open.start) }) : t("You're clocked out")}</div>
        <div className="text-sm text-slate-500">
          {t("Today: {h}", { h: hoursText(todays, t) })} · {t("This month: {h}", { h: hoursText(month.minutes, t) })}
        </div>
        {err && <p className="mt-1 text-sm text-red-600" role="alert">{t(err)}</p>}
      </div>
      <button className={open ? "btn-secondary" : "btn-primary"} disabled={busy} onClick={go}>
        {open ? <><LogOut size={16} />{t("Clock out")}</> : <><LogIn size={16} />{t("Clock in")}</>}
      </button>
    </div>
  );
}

/** Clock in/out and the instructor's shifts. */
export function TeacherTime() {
  const db = useDb();
  const me = useMe();
  const { t, date } = useI18n();
  const hm = useClockTime();
  const now = useTick(30000);
  const [month, setMonth] = useState(monthKey(today()));
  if (!me) return null;
  const { shifts, minutes } = monthShifts(db, me.id, month, now);
  const days = new Set(shifts.map((s) => toISO(new Date(s.start)))).size;
  return (
    <>
      <PageHeader title={t("Time clock")} subtitle={t("Clock in when you arrive and out when you leave. The time comes from the server, so it can't be changed on your device.")} />
      <ClockCard />
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <StatCard label={t("Hours this month")} value={hoursText(minutes, t)} icon={<Clock size={20} />} />
        <StatCard label={t("Days worked")} value={String(days)} icon={<CalendarDays size={20} />} tone="green" />
        <StatCard label={t("Shifts")} value={String(shifts.length)} icon={<Timer size={20} />} tone="amber" />
      </div>
      <div className="card mt-6">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
          <h3 className="font-semibold">{t("Shifts")}</h3>
          <MonthPicker className="ms-auto" value={month} onChange={setMonth} />
        </div>
        {shifts.length ? (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>{t("Date")}</th><th>{t("In")}</th><th>{t("Out")}</th><th>{t("Duration")}</th><th>{t("Note")}</th></tr></thead>
              <tbody>
                {shifts.map((s) => (
                  <tr key={s.id} data-testid="shift-row">
                    <td>{date(toISO(new Date(s.start)), { weekday: "short", day: "numeric", month: "short" })}</td>
                    <td>{hm(s.start)}</td>
                    <td>{s.end ? hm(s.end) : <Badge tone="green">{t("Still in")}</Badge>}</td>
                    <td className="font-medium">{hoursText(shiftMinutes(s, now), t)}</td>
                    <td className="text-sm text-slate-500">{s.note ? t(s.note) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>{t("No shifts this month.")}</Empty>}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- today

export function TeacherToday() {
  const db = useDb();
  const me = useMe();
  const { t, date, time, num } = useI18n();
  if (!me) return null;
  const T = today();
  const groups = instructorGroups(db, me.id);
  const ids = groups.map((g) => g.id);
  const courses = teacherCourses(db, me.id);
  const students = teacherStudents(db, me.id);
  const classesToday = upcomingClasses(db, T, 1, ids, 20);
  const upcoming = upcomingClasses(db, T, 14, ids, 6);
  const mine = (m: { groupId: string | null; courseId: string }) => m.groupId === null ? courses.some((c) => c.course.id === m.courseId) : ids.includes(m.groupId);
  const toGrade = db.submissions.filter((s) => !s.gradedAt)
    .map((s) => ({ s, m: byId(db.materials, s.materialId) }))
    .filter((x) => x.m && mine(x.m)).sort((a, b) => a.s.submittedAt.localeCompare(b.s.submittedAt));
  const reportsThisMonth = db.reports.filter((r) => r.instructorId === me.id && r.month === monthKey(T)).length;
  const { minutes } = monthShifts(db, me.id, monthKey(T));

  return (
    <>
      <Hero eyebrow={date(T, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        title={greeting(t, me.name.split(" ")[0])}
        subtitle={<>{t("{n} classes today", { n: num(classesToday.length) })} · {t("{n} answers to grade", { n: num(toGrade.length) })}</>}
        actions={<>
          <Link to="/courses" className="btn-cloud"><BookOpen size={16} />{t("My courses")}</Link>
          <Link to="/students" className="btn-glass"><Users size={16} />{t("My students")}</Link>
        </>}
        aside={<ClockCard />} />
      <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label={t("Classes today")} value={num(classesToday.length)} icon={<CalendarDays size={20} />} />
        <StatCard label={t("My students")} value={num(students.length)} icon={<Users size={20} />} tone="green" hint={t("{n} courses", { n: num(courses.length) })} />
        <StatCard label={t("Answers to grade")} value={num(toGrade.length)} icon={<ClipboardList size={20} />} tone={toGrade.length ? "amber" : "green"} />
        <StatCard label={t("Reports this month")} value={`${num(reportsThisMonth)}/${num(students.length)}`} icon={<FileBarChart size={20} />} tone="sky"
          hint={t("Hours this month: {h}", { h: hoursText(minutes, t) })} />
      </div>
      {groups.length > 0 && <TeacherLive groups={groups} />}
      {groups.length > 0 && <TeacherAttendance groups={groups} />}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="card min-w-0">
          <h3 className="border-b border-slate-100 px-5 py-3 font-semibold dark:border-slate-800">{t("Upcoming classes")}</h3>
          {upcoming.length ? (
            <ul>
              {upcoming.map((c, i) => (
                <li key={i} className="flex items-center gap-3 border-b border-slate-100 px-5 py-3 last:border-0 dark:border-slate-800">
                  <div className="w-24 shrink-0 text-sm">
                    <div className="font-medium">{c.date === T ? t("Today") : date(c.date, { weekday: "short", day: "numeric", month: "short" })}</div>
                    <div className="text-slate-500">{time(c.start)}</div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium" dir="auto">{c.course}</div>
                    <div className="truncate text-sm text-slate-500" dir="auto">{c.group}{c.room && <> · {c.room}</>}</div>
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="p-5 text-sm text-slate-500">{t("No classes in the next two weeks.")}</p>}
        </div>
        <div className="card min-w-0">
          <h3 className="border-b border-slate-100 px-5 py-3 font-semibold dark:border-slate-800">{t("Waiting for a grade")}</h3>
          {toGrade.length ? (
            <ul>
              {toGrade.slice(0, 6).map(({ s, m }) => (
                <li key={s.id} className="flex items-center gap-3 border-b border-slate-100 px-5 py-3 last:border-0 dark:border-slate-800">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{byId(db.students, s.studentId)?.name ?? "—"}</div>
                    <div className="truncate text-sm text-slate-500" dir="auto">{m!.title} · {date(s.submittedAt.slice(0, 10))}</div>
                  </div>
                  <Link className="btn-secondary btn-sm" to={`/courses?c=${m!.courseId}`}>{t("Grade")}</Link>
                </li>
              ))}
            </ul>
          ) : <p className="p-5 text-sm text-slate-500">{t("Nothing to grade. Well done!")}</p>}
        </div>
      </div>
      <div className="card mt-6">
        <h3 className="border-b border-slate-100 px-5 py-3 font-semibold dark:border-slate-800">{t("My courses")}</h3>
        {courses.length ? (
          <ul className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {courses.map(({ course, leads, groups: gs }) => (
              <li key={course.id}>
                <Link to={`/courses?c=${course.id}`} className="block rounded-xl border border-slate-200 p-4 transition hover:border-brand-300 hover:shadow-sm dark:border-slate-700" data-testid="my-course">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1 font-semibold" dir="auto">{course.name}</div>
                    {leads && <Badge tone="indigo">{t("Lead")}</Badge>}
                  </div>
                  <div className="mt-1 text-sm text-slate-500" dir="auto">{gs.map((g) => g.name).join(" · ") || t("No groups yet")}</div>
                  <div className="mt-2 text-xs text-slate-500">
                    {t("{n} students", { n: num(db.enrollments.filter((e) => gs.some((g) => g.id === e.groupId) && e.status !== "withdrawn").length) })} · {t("{n} posts", { n: num(db.materials.filter((m) => m.courseId === course.id).length) })}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : <Empty>{t("You aren't assigned to any course yet. Ask your training center to add you to a course or group.")}</Empty>}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- courses

export function TeacherCourses() {
  const db = useDb();
  const me = useMe();
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const courses = me ? teacherCourses(db, me.id) : [];
  const want = params.get("c") ?? "";
  const current = courses.some((c) => c.course.id === want) ? want : courses[0]?.course.id ?? "";
  return (
    <>
      <PageHeader title={t("My courses")} subtitle={t("Post material, assignments and tests, grade answers and enter test scores.")} />
      <div className="card">
        {courses.length ? (
          <>
            <Tabs value={current} onChange={(c) => setParams({ c }, { replace: true })}
              tabs={courses.map(({ course }) => ({ key: course.id, label: course.name, count: db.materials.filter((m) => m.courseId === course.id).length }))} />
            <TeacherCourse key={current} courseId={current} />
          </>
        ) : <Empty>{t("You aren't assigned to any course yet. Ask your training center to add you to a course or group.")}</Empty>}
      </div>
    </>
  );
}


/** The instructor's week. */
export function TeacherTimetable() {
  const db = useDb();
  const me = useMe();
  const { t } = useI18n();
  if (!me) return null;
  return (
    <>
      <PageHeader title={t("Timetable")} subtitle={t("Your classes this week, for every course you teach.")} />
      <div className="card"><Timetable items={timetableFor(db, instructorGroups(db, me.id), "group")} /></div>
    </>
  );
}
