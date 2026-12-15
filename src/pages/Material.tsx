import { useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, ClipboardList, Inbox, Trash2 } from "lucide-react";
import { deleteMaterialPost, useAppState, useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { answersToGrade, materialAudience } from "../lib/logic";
import { today } from "../lib/dates";
import { canWrite, roleOf } from "../lib/roles";
import type { Material } from "../lib/types";
import { Empty, PageHeader, StatCard, confirmDialog } from "../components/ui";
import { MaterialFilters, PostCard, useScopeLabel, type KindFilter } from "../components/Materials";
import { byId } from "../lib/lookup";

/** Every course's material and assignments in one place (staff, read-only). */
export default function MaterialPage() {
  const db = useDb();
  const { user } = useAppState();
  const { t, num } = useI18n();
  const scope = useScopeLabel();
  const [kind, setKind] = useState<KindFilter>("all");
  const [course, setCourse] = useState("all");
  const [err, setErr] = useState<string | null>(null);
  const canRemove = canWrite(roleOf(db, user), "materials", "delete");
  const T = today();

  const posts = db.materials
    .filter((m) => (kind === "all" || m.kind === kind) && (course === "all" || m.courseId === course))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const thisMonth = db.materials.filter((m) => m.createdAt.slice(0, 7) === T.slice(0, 7)).length;
  const open = db.materials.filter((m) => m.kind === "assignment" && (!m.dueDate || m.dueDate >= T)).length;
  const toGrade = answersToGrade(db);

  const remove = async (m: Material) => {
    if (!confirmDialog(t("Delete “{title}”? Its files and any answers handed in are deleted too.", { title: m.title }))) return;
    setErr(await deleteMaterialPost(m.id));
  };

  return (
    <>
      <PageHeader title={t("Course material")} subtitle={t("What your instructors post for every course, and how students are keeping up")} />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label={t("Posts")} value={num(db.materials.length)} icon={<BookOpen size={20} />} tone="indigo" hint={t("{n} this month", { n: num(thisMonth) })} />
        <StatCard label={t("Open assignments")} value={num(open)} icon={<ClipboardList size={20} />} tone="amber" hint={t("Not past their due date")} />
        <StatCard label={t("Answers to grade")} value={num(toGrade)} icon={<Inbox size={20} />} tone={toGrade ? "red" : "green"} hint={t("Instructors grade from their own page")} />
      </div>
      <div className="card">
        <div className="border-b border-slate-100 p-4 dark:border-slate-800">
          <MaterialFilters kind={kind} setKind={setKind} course={course} setCourse={setCourse}
            courses={db.courses.map((c) => ({ id: c.id, name: c.name }))} />
        </div>
        <div className="space-y-3 p-4" data-testid="all-material">
          <p className="text-sm text-slate-500">{t("The course's instructor posts material and assignments from their instructor account. Students see them once they've paid.")}</p>
          {err && <p className="text-sm text-red-600">{t(err)}</p>}
          {posts.map((m) => {
            const c = byId(db.courses, m.courseId);
            const author = byId(db.instructors, m.instructorId)?.name ?? "—";
            const answers = db.submissions.filter((s) => s.materialId === m.id);
            const graded = answers.filter((a) => a.gradedAt).length;
            return (
              <PostCard key={m.id} m={m} scope={`${c?.name ?? "—"} · ${scope(m)} · ${author}`}
                actions={<>
                  {c && <Link to={`/courses/${c.id}`} className="btn-ghost btn-sm">{t("Course")}</Link>}
                  {canRemove && <button className="icon-btn hover:text-red-600" aria-label={t("Delete")} title={t("Delete")} onClick={() => remove(m)}><Trash2 size={16} /></button>}
                </>}>
                {m.kind === "test" && <p className="mt-2 text-sm text-slate-500">{t("Scores entered: {n}", { n: answers.length })}</p>}
                {m.kind === "assignment" && (
                  <p className="mt-2 text-sm text-slate-500">
                    {t("Handed in: {n} of {total} · graded: {g}", { n: answers.length, total: materialAudience(db, m).length, g: graded })}
                  </p>
                )}
              </PostCard>
            );
          })}
          {!posts.length && <Empty>{t(db.materials.length ? "Nothing matches these filters." : "No course material yet. Invite your instructors (Instructors → Account) so they can post.")}</Empty>}
        </div>
      </div>
    </>
  );
}
