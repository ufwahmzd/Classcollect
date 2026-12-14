import { useEffect, useState } from "react";
import { LogOut } from "lucide-react";
import { signOut, useDb, useUser } from "../../lib/store";
import { useI18n } from "../../lib/i18n";
import { instructorGroups } from "../../lib/logic";
import { Empty, Tabs } from "../../components/ui";
import { LangButton, ThemeButton } from "../../components/Layout";
import { InstallButton } from "../../components/Install";
import { TeacherCourse } from "../../components/Materials";
import { TeacherAttendance } from "../../components/QrAttendance";

/** What an instructor sees after signing in: their courses and what they've posted. */
export default function Teacher() {
  const db = useDb();
  const user = useUser();
  const { t, setLang } = useI18n();
  // First visit opens in the center's default language.
  useEffect(() => {
    if (!localStorage.getItem("classcollect.lang") && db.center.defaultLang) setLang(db.center.defaultLang);
  }, [db.center.defaultLang, setLang]);

  const me = user?.kind === "instructor" ? db.instructors.find((i) => i.id === user.instructorId) : undefined;
  const groups = me ? instructorGroups(db, me.id) : [];
  const courseIds = [...new Set([...groups.map((g) => g.courseId), ...db.courses.filter((c) => c.instructorId === me?.id).map((c) => c.id)])];
  const courses = courseIds.map((id) => db.courses.find((c) => c.id === id)).filter((c) => !!c);
  const [course, setCourse] = useState(courses[0]?.id ?? "");
  const current = courses.some((c) => c.id === course) ? course : courses[0]?.id ?? "";

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
          <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-600 text-lg font-bold text-white">{db.center.name.charAt(0)}</div>
          <div className="min-w-0">
            <div className="truncate font-semibold" dir="auto">{db.center.name}</div>
            <div className="text-xs text-slate-500">{t("Instructor")}</div>
          </div>
          <div className="ms-auto flex items-center gap-2">
            <InstallButton compact />
            <ThemeButton />
            <LangButton className="px-3" />
            <button className="icon-btn size-9" onClick={signOut} aria-label={t("Sign out")} title={t("Sign out")}><LogOut size={18} /></button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <h1 className="text-2xl font-bold sm:text-3xl">{t("Hello, {name}", { name: (me?.name ?? "").split(" ")[0] })}</h1>
        <p className="mt-1 text-slate-500">{t("Post material and assignments for your courses, and grade what students hand in.")}</p>
        {groups.length > 0 && <TeacherAttendance groups={groups} />}
        <div className="card mt-6">
          {courses.length ? (
            <>
              <Tabs value={current} onChange={setCourse} tabs={courses.map((c) => ({ key: c.id, label: c.name, count: db.materials.filter((m) => m.courseId === c.id).length }))} />
              <TeacherCourse key={current} courseId={current} />
            </>
          ) : <Empty>{t("You aren't assigned to any course yet. Ask your training center to add you to a course or group.")}</Empty>}
        </div>
      </main>
    </div>
  );
}
