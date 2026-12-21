import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Users, Layers, Clock, GraduationCap, BookOpen, ClipboardList } from "lucide-react";
import { useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { groupEnrollments } from "../lib/logic";
import { today } from "../lib/dates";
import { PageHeader, Empty, Badge } from "../components/ui";
import { CourseDialog } from "../components/dialogs";
import { byId } from "../lib/lookup";

export default function Courses() {
  const db = useDb();
  const { t, money, num } = useI18n();
  const [add, setAdd] = useState(false);
  const T = today();

  return (
    <>
      <PageHeader title={t("Courses")} subtitle={t("Courses, groups, schedules and what instructors have posted")}
        actions={<button className="btn-primary" onClick={() => setAdd(true)}><Plus size={16} />{t("Add course")}</button>} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {db.courses.map((c) => {
          const groups = db.groups.filter((g) => g.courseId === c.id);
          const running = groups.filter((g) => g.startDate <= T && g.endDate >= T).length;
          const students = groups.reduce((s, g) => s + groupEnrollments(db, g.id).length, 0);
          const ins = byId(db.instructors, c.instructorId);
          const posts = db.materials.filter((m) => m.courseId === c.id);
          const tasks = posts.filter((m) => m.kind === "assignment").length;
          return (
            <Link key={c.id} to={`/courses/${c.id}`} className="card flex flex-col p-5 transition-shadow hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-lg font-semibold">{c.name}</h2>
                {running > 0 && <Badge tone="green">{t("Running")}</Badge>}
              </div>
              <p className="mt-1 line-clamp-2 text-sm text-slate-500">{c.description}</p>
              <div className="mt-4 text-2xl font-bold whitespace-nowrap">{money(c.price)}</div>
              <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-4 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-400">
                <span className="flex items-center gap-1.5"><Clock size={15} />{t("{n} weeks", { n: num(c.durationWeeks) })}</span>
                <span className="flex items-center gap-1.5"><GraduationCap size={15} />{ins?.name ?? "—"}</span>
                <span className="flex items-center gap-1.5"><Layers size={15} />{t("{n} groups", { n: num(groups.length) })}</span>
                <span className="flex items-center gap-1.5"><Users size={15} />{t("{n} students", { n: num(students) })}</span>
                <span className="flex items-center gap-1.5"><BookOpen size={15} />{t("{n} materials", { n: num(posts.length - tasks) })}</span>
                <span className="flex items-center gap-1.5"><ClipboardList size={15} />{t("{n} assignments", { n: num(tasks) })}</span>
              </div>
            </Link>
          );
        })}
      </div>
      {!db.courses.length && <Empty>{t("No courses yet.")}</Empty>}
      {add && <CourseDialog open onClose={() => setAdd(false)} />}
    </>
  );
}
