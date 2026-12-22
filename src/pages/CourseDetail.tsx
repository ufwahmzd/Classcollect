import { useState } from "react";
import { StaffCourseMaterial } from "../components/Materials";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Pencil, Trash2, Plus, Users, CalendarDays, GraduationCap, MapPin } from "lucide-react";
import { mutate, useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { enrollmentInfo, groupEnrollments, round2 } from "../lib/logic";
import type { Group } from "../lib/types";
import { PageHeader, Empty, Modal, confirmDialog } from "../components/ui";
import { ScheduleChips } from "../components/bits";
import { CourseDialog, GroupDialog } from "../components/dialogs";
import { BackLink } from "./StudentProfile";
import { byId } from "../lib/lookup";

export default function CourseDetail() {
  const { id } = useParams();
  const db = useDb();
  const nav = useNavigate();
  const { t, money, num, date } = useI18n();
  const [edit, setEdit] = useState(false);
  const [group, setGroup] = useState<Group | null | undefined>(undefined);
  const [roster, setRoster] = useState<Group | null>(null);

  const c = byId(db.courses, id);
  if (!c) return <Empty>{t("Course not found.")}</Empty>;
  const groups = db.groups.filter((g) => g.courseId === c.id).sort((a, b) => b.startDate.localeCompare(a.startDate));
  const ins = byId(db.instructors, c.instructorId);

  const removeCourse = () => {
    if (db.enrollments.some((e) => groups.some((g) => g.id === e.groupId))) return alert(t("This course has enrolled students, so it can't be deleted."));
    if (db.materials.some((m) => m.courseId === c.id)) return alert(t("This course has posted material. Delete the posts first."));
    if (!confirmDialog(t("Delete {name}?", { name: c.name }))) return;
    mutate((d) => {
      const gone = new Set(groups.map((g) => g.id));
      d.sessions = d.sessions.filter((s) => !gone.has(s.groupId));
      d.groups = d.groups.filter((g) => g.courseId !== c.id);
      d.courses = d.courses.filter((x) => x.id !== c.id);
    });
    nav("/courses");
  };

  const removeGroup = (g: Group) => {
    if (db.enrollments.some((e) => e.groupId === g.id)) return alert(t("This group has enrolled students, so it can't be deleted."));
    if (db.materials.some((m) => m.groupId === g.id)) return alert(t("This group has posted material. Delete the posts first."));
    if (!confirmDialog(t("Delete {name}?", { name: g.name }))) return;
    mutate((d) => {
      d.groups = d.groups.filter((x) => x.id !== g.id);
      d.sessions = d.sessions.filter((s) => s.groupId !== g.id);
    });
  };

  return (
    <>
      <PageHeader back={<BackLink to="/courses" label={t("Courses")} />} title={c.name} subtitle={c.description}
        actions={<>
          <button className="btn-secondary" onClick={() => setEdit(true)}><Pencil size={16} />{t("Edit")}</button>
          <button className="btn-ghost hover:text-red-600" onClick={removeCourse}><Trash2 size={16} />{t("Delete")}</button>
        </>} />
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-5"><div className="text-sm text-slate-500">{t("Price")}</div><div className="mt-1 text-xl font-bold whitespace-nowrap">{money(c.price)}</div></div>
        <div className="card p-5"><div className="text-sm text-slate-500">{t("Duration (weeks)")}</div><div className="mt-1 text-xl font-bold">{t("{n} weeks", { n: num(c.durationWeeks) })}</div></div>
        <div className="card p-5"><div className="text-sm text-slate-500">{t("Instructor")}</div><div className="mt-1 text-xl font-bold">{ins?.name ?? "—"}</div></div>
      </div>

      <div className="card mt-6">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <h2 className="font-semibold">{t("Groups")}</h2>
          <button className="btn-primary btn-sm" onClick={() => setGroup(null)}><Plus size={14} />{t("Add group")}</button>
        </div>
        {groups.map((g) => {
          const en = groupEnrollments(db, g.id);
          const expected = round2(en.reduce((s, e) => s + e.agreedPrice, 0));
          const collected = round2(en.reduce((s, e) => s + enrollmentInfo(db, e).paid, 0));
          const gi = byId(db.instructors, g.instructorId);
          return (
            <div key={g.id} className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 last:border-0 dark:border-slate-800">
              <div className="min-w-0 space-y-2">
                <div className="text-lg font-semibold">{g.name}</div>
                <ScheduleChips schedule={g.schedule} />
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-500">
                  <span className="inline-flex items-center gap-1.5"><CalendarDays size={15} />{date(g.startDate)} → {date(g.endDate)}</span>
                  {gi && <span className="inline-flex items-center gap-1.5"><GraduationCap size={15} />{gi.name}</span>}
                  {g.room && <span className="inline-flex items-center gap-1.5"><MapPin size={15} />{g.room}</span>}
                </div>
              </div>
              <div className="flex items-center gap-4">
                <div className="text-end text-sm">
                  <div><b>{num(en.length)}</b> <span className="text-slate-500">/ {t("{n} students", { n: num(g.capacity) })}</span></div>
                  <div className="text-slate-500">{t("Collected")}: <b className="text-emerald-700 dark:text-emerald-400">{money(collected)}</b> / {money(expected)}</div>
                </div>
                <div className="flex">
                  <button className="icon-btn" onClick={() => setRoster(g)} title={t("Students")} aria-label={t("Students")}><Users size={16} /></button>
                  <button className="icon-btn" onClick={() => setGroup(g)} title={t("Edit")} aria-label={t("Edit")}><Pencil size={16} /></button>
                  <button className="icon-btn hover:text-red-600" onClick={() => removeGroup(g)} title={t("Delete")} aria-label={t("Delete")}><Trash2 size={16} /></button>
                </div>
              </div>
            </div>
          );
        })}
        {!groups.length && <Empty>{t("No groups yet. Add one to start enrolling students.")}</Empty>}
      </div>

      <div className="card mt-6">
        <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800"><h2 className="font-semibold">{t("Course material")}</h2></div>
        <StaffCourseMaterial courseId={c.id} />
      </div>

      {edit && <CourseDialog open course={c} onClose={() => setEdit(false)} />}
      {group !== undefined && <GroupDialog open courseId={c.id} group={group ?? undefined} onClose={() => setGroup(undefined)} />}
      {roster && (
        <Modal open title={`${roster.name} · ${t("Students")}`} onClose={() => setRoster(null)}>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {groupEnrollments(db, roster.id).map((e) => {
              const s = byId(db.students, e.studentId)!;
              const info = enrollmentInfo(db, e);
              return (
                <li key={e.id} className="flex items-center justify-between py-2.5">
                  <Link to={`/students/${s.id}`} className="font-medium hover:text-brand-600">{s.name}</Link>
                  <span className={`text-sm ${info.balance > 0 ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400"}`}>{info.balance > 0 ? t("Owes {b}", { b: money(info.balance) }) : t("Paid in full")}</span>
                </li>
              );
            })}
          </ul>
          {!groupEnrollments(db, roster.id).length && <Empty>{t("No students in this group yet.")}</Empty>}
        </Modal>
      )}
    </>
  );
}
