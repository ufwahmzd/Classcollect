import { useMemo, useRef, useState } from "react";
import { BookOpen, CheckCircle2, ClipboardList, Download, ExternalLink, FileText, ListChecks, Lock, Paperclip, Pencil, Trash2, Upload, X } from "lucide-react";
import { deleteMaterialPost, gradeAnswer, handInAnswer, openFile, saveMaterialPost, saveTestScores, useAppState, useDb, useUser } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { ACCEPT, MAX_FILES } from "../lib/files";
import { addDays, today } from "../lib/dates";
import { formatBytes, instructorGroups, materialAccess, materialAudience, materialsForGroup, newId, studentEnrollments, type LockReason } from "../lib/logic";
import { canWrite, roleOf } from "../lib/roles";
import type { FileRef, Material, Submission } from "../lib/types";
import { Badge, Empty, Field, Modal, confirmDialog } from "./ui";
import { byId } from "../lib/lookup";

// ---------------------------------------------------------------- small pieces

/** Files with a download button each; `onRemove` adds a remove button. */
export function FileChips({ files, onRemove }: { files: FileRef[]; onRemove?: (f: FileRef) => void }) {
  const { t } = useI18n();
  const [err, setErr] = useState<string | null>(null);
  if (!files.length) return null;
  return (
    <div>
      <ul className="flex flex-wrap gap-2">
        {files.map((f) => (
          <li key={f.path} className="flex max-w-full items-center gap-1 rounded-lg border border-slate-200 bg-white text-sm dark:border-slate-700 dark:bg-slate-900">
            <button type="button" className="flex min-w-0 items-center gap-2 px-3 py-1.5 hover:text-brand-600" title={t("Download")}
              onClick={async () => setErr(await openFile(f))}>
              <FileText size={16} className="shrink-0 text-slate-400" />
              <span className="truncate" dir="auto">{f.name}</span>
              <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">{formatBytes(f.size)}</span>
              <Download size={14} className="shrink-0" />
            </button>
            {onRemove && <button type="button" className="icon-btn me-1 size-7 hover:text-red-600" aria-label={t("Remove")} title={t("Remove")} onClick={() => onRemove(f)}><X size={14} /></button>}
          </li>
        ))}
      </ul>
      {err && <p className="mt-2 text-sm text-red-600">{t(err)}</p>}
    </div>
  );
}

/** Choose files to upload (shown until saved). */
function FilePicker({ add, setAdd, kept }: { add: File[]; setAdd: (f: File[]) => void; kept: number }) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const full = add.length + kept >= MAX_FILES;
  return (
    <div className="space-y-2">
      {add.length > 0 && (
        <ul className="space-y-1">
          {add.map((f, i) => (
            <li key={i} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-sm dark:bg-slate-800/60">
              <Paperclip size={14} className="shrink-0 text-slate-400" />
              <span className="min-w-0 flex-1 truncate" dir="auto">{f.name}</span>
              <span className="text-xs text-slate-400">{formatBytes(f.size)}</span>
              <button type="button" className="icon-btn size-7 hover:text-red-600" aria-label={t("Remove")} onClick={() => setAdd(add.filter((_, j) => j !== i))}><X size={14} /></button>
            </li>
          ))}
        </ul>
      )}
      <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" data-testid="file-input"
        onChange={(e) => { setAdd([...add, ...Array.from(e.target.files ?? [])].slice(0, Math.max(0, MAX_FILES - kept))); e.target.value = ""; }} />
      <button type="button" className="btn-secondary" disabled={full} onClick={() => input.current?.click()}><Upload size={16} />{t("Add files")}</button>
      <p className="text-xs text-slate-500">{t("PDF, Word, PowerPoint, Excel, images, audio, video, text or ZIP. Up to 10 files.")}</p>
    </div>
  );
}

const safeLink = (l: string) => (/^https?:\/\/\S+$/i.test(l) ? l : "");

/** Icon and colours for each kind of post. */
export const KIND_ICON = { material: BookOpen, assignment: ClipboardList, test: ListChecks } as const;
export const KIND_TONE = {
  material: "bg-brand-50 text-brand-600 dark:bg-brand-500/10",
  assignment: "bg-amber-50 text-amber-700 dark:text-amber-400 dark:bg-amber-500/10",
  test: "bg-sky-50 text-sky-600 dark:bg-sky-500/10",
} as const;
export const KIND_LABEL = { material: "Material", assignment: "Assignment", test: "Test" } as const;

function Due({ m, answer }: { m: Material; answer?: Submission }) {
  const { t, date } = useI18n();
  if (m.kind === "test") return <span>{m.dueDate ? t("Test on {d}", { d: date(m.dueDate) }) : t("Test")} · {t("Out of {n}", { n: m.maxScore ?? 0 })}</span>;
  if (m.kind !== "assignment") return null;
  const late = m.dueDate && !answer && m.dueDate < today();
  return (
    <span className={late ? "font-medium text-red-600" : ""}>
      {late && <>{t("Late")} · </>}{m.dueDate ? t("Due {d}", { d: date(m.dueDate) }) : t("No due date")} · {t("Out of {n}", { n: m.maxScore ?? 0 })}
    </span>
  );
}

/** One post: material or an assignment. */
export function PostCard({ m, actions, children, scope }: { m: Material; actions?: React.ReactNode; children?: React.ReactNode; scope?: string }) {
  const { t, date } = useI18n();
  const link = safeLink(m.link);
  return (
    <article className="rounded-xl border border-slate-200 p-4 dark:border-slate-700" data-testid="post">
      <div className="flex flex-wrap items-start gap-3">
        <div className={`grid size-9 shrink-0 place-items-center rounded-lg ${KIND_TONE[m.kind]}`}>
          {(() => { const I = KIND_ICON[m.kind]; return <I size={18} />; })()}
        </div>
        <div className="min-w-0 flex-1">
          <h4 className="font-semibold" dir="auto">{m.title}</h4>
          <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-500">
            <span>{t(KIND_LABEL[m.kind])}</span>
            <span>· {date(m.createdAt.slice(0, 10))}</span>
            {scope && <span>· {scope}</span>}
          </div>
        </div>
        {actions && <div className="flex shrink-0 gap-1">{actions}</div>}
      </div>
      {m.body && <p className="mt-3 text-sm whitespace-pre-wrap text-slate-700 dark:text-slate-300" dir="auto">{m.body}</p>}
      {link && <a className="mt-3 inline-flex max-w-full items-center gap-1 text-sm font-medium text-brand-600 hover:underline" href={link} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} className="shrink-0" /><span className="truncate" dir="ltr">{link}</span></a>}
      {m.files.length > 0 && <div className="mt-3"><FileChips files={m.files} /></div>}
      {m.kind !== "material" && <div className="mt-3 text-sm text-slate-600 dark:text-slate-400"><Due m={m} /></div>}
      {children}
    </article>
  );
}

export function useScopeLabel() {
  const db = useDb();
  const { t } = useI18n();
  return (m: Material) => m.groupId ? (byId(db.groups, m.groupId)?.name ?? "—") : t("All groups");
}

// ---------------------------------------------------------------- instructor

/** New post or edit (instructor). */
export function PostDialog({ post, courseId, kind, onClose }: { post?: Material; courseId: string; kind: Material["kind"]; onClose: () => void }) {
  const db = useDb();
  const user = useUser();
  const { t } = useI18n();
  const me = user?.kind === "instructor" ? user.instructorId : "";
  const course = byId(db.courses, courseId);
  const leads = course?.instructorId === me;
  const groups = instructorGroups(db, me).filter((g) => g.courseId === courseId);
  const scopes = [...(leads ? [{ v: "", l: t("All groups of this course") }] : []), ...groups.map((g) => ({ v: g.id, l: g.name }))];
  const k = post?.kind ?? kind;
  const [f, setF] = useState({
    title: post?.title ?? "", body: post?.body ?? "", link: post?.link ?? "",
    groupId: post ? (post.groupId ?? "") : (scopes[0]?.v ?? ""),
    dueDate: post?.dueDate ?? (k === "test" ? today() : addDays(today(), 7)), maxScore: String(post?.maxScore ?? (k === "test" ? 20 : 10)),
  });
  const [kept, setKept] = useState<FileRef[]>(post?.files ?? []);
  const [add, setAdd] = useState<File[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useMemo(() => post?.id ?? newId("mat").toLowerCase(), [post]);

  const save = async () => {
    if (!f.title.trim()) return setErr(t("Give it a title."));
    if (f.link.trim() && !safeLink(f.link.trim())) return setErr(t("The link must start with https:// or http://"));
    const max = Number(f.maxScore);
    if (k !== "material" && !(max >= 1 && max <= 1000 && Number.isInteger(max))) return setErr(t("The maximum score must be a whole number from 1 to 1000."));
    setBusy(true);
    setErr(null);
    const m: Material = {
      id, courseId, groupId: f.groupId || null, kind: k, title: f.title.trim(), body: f.body, link: f.link.trim(), files: kept,
      ...(k !== "material" ? { dueDate: f.dueDate || undefined, maxScore: max } : {}),
      instructorId: me, createdAt: post?.createdAt ?? "", updatedAt: "",
    };
    const e = await saveMaterialPost(m, add);
    setBusy(false);
    if (e) setErr(t(e)); else onClose();
  };

  return (
    <Modal open onClose={onClose} wide title={t(post ? { material: "Edit material", assignment: "Edit assignment", test: "Edit test" }[k] : { material: "New material", assignment: "New assignment", test: "New test" }[k])}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" disabled={busy || !scopes.length} onClick={save}>{t(busy ? "Uploading…" : post ? "Save" : "Post")}</button></>}>
      <div className="space-y-4">
        <Field label={t("Title")} required><input className="input" dir="auto" maxLength={200} autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label={t("For")}>
          <select className="input" value={f.groupId} onChange={(e) => setF({ ...f, groupId: e.target.value })}>
            {scopes.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
          </select>
        </Field>
        <Field label={t(k === "assignment" ? "Instructions" : "Description")}>
          <textarea className="input" rows={4} dir="auto" maxLength={5000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        </Field>
        {k === "test" && <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-800 dark:bg-sky-500/10 dark:text-sky-200">{t("Students don't hand in a test here. After it, enter each student's score from the test's Scores button.")}</p>}
        {k !== "material" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t(k === "test" ? "Test date" : "Due date")}><input className="input" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></Field>
            <Field label={t("Maximum score")}><input className="input" type="number" inputMode="numeric" min="1" max="1000" step="1" value={f.maxScore} onChange={(e) => setF({ ...f, maxScore: e.target.value })} /></Field>
          </div>
        )}
        <Field label={t("Link (optional)")} hint={t("A video, slides or a page on the web.")}>
          <input className="input" dir="ltr" maxLength={500} placeholder="https://" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} />
        </Field>
        <div>
          <div className="label">{t("Files")}</div>
          {kept.length > 0 && <div className="mb-2"><FileChips files={kept} onRemove={(x) => setKept(kept.filter((y) => y.path !== x.path))} /></div>}
          <FilePicker add={add} setAdd={setAdd} kept={kept.length} />
        </div>
        {err && <p className="text-sm text-red-600" role="alert">{err}</p>}
      </div>
    </Modal>
  );
}

/** Who handed in an assignment, and grading (instructor). */
export function AnswersPanel({ m }: { m: Material }) {
  const db = useDb();
  const { t, date } = useI18n();
  const rows = materialAudience(db, m)
    .map((e) => ({ e, s: byId(db.students, e.studentId), a: db.submissions.find((x) => x.materialId === m.id && x.studentId === e.studentId) }))
    .sort((x, y) => (x.s?.name ?? "").localeCompare(y.s?.name ?? ""));
  if (!rows.length) return <p className="mt-3 text-sm text-slate-500">{t("No students in this group yet.")}</p>;
  return (
    <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-100 dark:divide-slate-800 dark:border-slate-800">
      {rows.map(({ e, s, a }) => (
        <li key={e.id} className="p-3 text-sm" data-testid="answer-row">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{s?.name ?? "—"}</span>
            {!a ? <Badge>{t("Not handed in")}</Badge>
              : a.gradedAt ? <Badge tone="green">{a.score !== undefined ? t("Graded {s}/{n}", { s: a.score, n: m.maxScore ?? 0 }) : t("Reviewed")}</Badge>
              : <Badge tone="amber">{t("To grade")}</Badge>}
            {a && <span className="text-xs text-slate-500">{t("Handed in {d}", { d: date(a.submittedAt.slice(0, 10)) })}{m.dueDate && a.submittedAt.slice(0, 10) > m.dueDate ? ` · ${t("late")}` : ""}</span>}
          </div>
          {a && (
            <div className="mt-2 space-y-2">
              {a.note && <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-300" dir="auto">{a.note}</p>}
              <FileChips files={a.files} />
              <GradeForm a={a} max={m.maxScore ?? 0} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Enter each student's score for a test (instructor). */
export function ScoresPanel({ m }: { m: Material }) {
  const db = useDb();
  const { t } = useI18n();
  const max = m.maxScore ?? 0;
  const rows = materialAudience(db, m)
    .map((e) => ({ e, s: byId(db.students, e.studentId), a: db.submissions.find((x) => x.materialId === m.id && x.studentId === e.studentId) }))
    .sort((x, y) => (x.s?.name ?? "").localeCompare(y.s?.name ?? ""));
  const initial = () => Object.fromEntries(rows.map(({ e, a }) => [e.studentId, a?.score !== undefined ? String(a.score) : ""]));
  const [vals, setVals] = useState<Record<string, string>>(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!rows.length) return <p className="mt-3 text-sm text-slate-500">{t("No students in this group yet.")}</p>;
  const save = async () => {
    const changes: Record<string, number | null> = {};
    for (const { e, a } of rows) {
      const raw = (vals[e.studentId] ?? "").trim();
      const v = raw === "" ? null : Number(raw);
      if (v !== null && !(v >= 0 && v <= max)) return setMsg({ ok: false, text: t("Enter a score between 0 and the maximum.") });
      if ((a?.score ?? null) !== v) changes[e.studentId] = v;
    }
    setBusy(true);
    const err = await saveTestScores(m.id, changes);
    setBusy(false);
    setMsg(err ? { ok: false, text: t(err) } : { ok: true, text: t("Saved") });
  };
  const entered = rows.filter(({ e }) => (vals[e.studentId] ?? "").trim() !== "");
  const avg = entered.length ? entered.reduce((n, { e }) => n + Number(vals[e.studentId]), 0) / entered.length : null;
  return (
    <div className="mt-3" data-testid="scores-panel">
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100 dark:divide-slate-800 dark:border-slate-800">
        {rows.map(({ e, s }) => (
          <li key={e.id} className="flex items-center gap-3 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1 truncate font-medium" dir="auto">{s?.name ?? "—"}</span>
            <input className="input w-24 py-1.5" type="number" inputMode="decimal" min="0" max={max} step="0.5" aria-label={t("Score for {name}", { name: s?.name ?? "" })}
              value={vals[e.studentId] ?? ""} onChange={(x) => { setVals({ ...vals, [e.studentId]: x.target.value }); setMsg(null); }} />
            <span className="w-12 text-slate-500">/ {max}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={busy} onClick={save}>{t("Save scores")}</button>
        <span className="text-sm text-slate-500">{t("{n} of {total} entered", { n: entered.length, total: rows.length })}{avg !== null && ` · ${t("average {a}", { a: (Math.round(avg * 10) / 10) })}`}</span>
        {msg && <span className={`text-sm ${msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600"}`} role="status">{msg.text}</span>}
      </div>
      <p className="mt-2 text-xs text-slate-500">{t("Leave a box empty for a student who didn't sit the test.")}</p>
    </div>
  );
}

function GradeForm({ a, max }: { a: Submission; max: number }) {
  const { t } = useI18n();
  const [score, setScore] = useState(a.score !== undefined ? String(a.score) : "");
  const [feedback, setFeedback] = useState(a.feedback ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async () => {
    const v = score.trim() === "" ? null : Number(score);
    if (v !== null && !(v >= 0 && v <= max)) return setMsg({ ok: false, text: t("Enter a score between 0 and the maximum.") });
    const e = await gradeAnswer(a.id, v, feedback);
    setMsg(e ? { ok: false, text: t(e) } : { ok: true, text: t("Saved") });
  };
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="w-28">
        <span className="label">{t("Score (out of {n})", { n: max })}</span>
        <input className="input" type="number" inputMode="decimal" min="0" max={max} step="0.5" value={score} onChange={(e) => { setScore(e.target.value); setMsg(null); }} />
      </label>
      <label className="min-w-48 flex-1">
        <span className="label">{t("Feedback")}</span>
        <input className="input" dir="auto" maxLength={2000} value={feedback} onChange={(e) => { setFeedback(e.target.value); setMsg(null); }} />
      </label>
      <button className="btn-primary" onClick={save}>{t(a.gradedAt ? "Update grade" : "Save grade")}</button>
      {msg && <span className={`text-sm ${msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600"}`}>{msg.text}</span>}
    </div>
  );
}

/** An instructor's posts for one course. */
export function TeacherCourse({ courseId }: { courseId: string }) {
  const db = useDb();
  const user = useUser();
  const { t, num } = useI18n();
  const me = user?.kind === "instructor" ? user.instructorId : "";
  const scope = useScopeLabel();
  const groups = instructorGroups(db, me).filter((g) => g.courseId === courseId);
  const posts = db.materials.filter((m) => m.courseId === courseId && (m.groupId === null || groups.some((g) => g.id === m.groupId)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const [dialog, setDialog] = useState<{ kind: Material["kind"]; post?: Material } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const remove = async (m: Material) => {
    if (!confirmDialog(t("Delete “{title}”? Its files and any answers handed in are deleted too.", { title: m.title }))) return;
    setErr(await deleteMaterialPost(m.id));
  };

  return (
    <div className="p-4">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {groups.map((g) => (
          <span key={g.id} className="rounded-full bg-slate-100 px-3 py-1 text-xs dark:bg-slate-800">
            {g.name} · {t("{n} students", { n: num(db.enrollments.filter((e) => e.groupId === g.id && e.status !== "withdrawn").length) })}
          </span>
        ))}
        <div className="ms-auto flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={() => setDialog({ kind: "material" })}><BookOpen size={16} />{t("Add material")}</button>
          <button className="btn-secondary" onClick={() => setDialog({ kind: "test" })}><ListChecks size={16} />{t("Add test")}</button>
          <button className="btn-primary" onClick={() => setDialog({ kind: "assignment" })}><ClipboardList size={16} />{t("Add assignment")}</button>
        </div>
      </div>
      {err && <p className="mb-3 text-sm text-red-600">{t(err)}</p>}
      <div className="space-y-3">
        {posts.map((m) => {
          const mine = m.instructorId === me;
          const answers = db.submissions.filter((s) => s.materialId === m.id);
          const toGrade = answers.filter((a) => !a.gradedAt).length;
          return (
            <PostCard key={m.id} m={m} scope={scope(m)} actions={mine && <>
              <button className="icon-btn" aria-label={t("Edit")} title={t("Edit")} onClick={() => setDialog({ kind: m.kind, post: m })}><Pencil size={16} /></button>
              <button className="icon-btn hover:text-red-600" aria-label={t("Delete")} title={t("Delete")} onClick={() => remove(m)}><Trash2 size={16} /></button>
            </>}>
              {m.kind === "assignment" && (
                <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <button className="btn-secondary btn-sm" onClick={() => setOpen(open === m.id ? null : m.id)}>
                    {t("Answers: {n} of {total}", { n: answers.length, total: materialAudience(db, m).length })}
                    {toGrade > 0 && <Badge tone="amber">{t("{n} to grade", { n: toGrade })}</Badge>}
                  </button>
                  {open === m.id && <AnswersPanel m={m} />}
                </div>
              )}
              {m.kind === "test" && (
                <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <button className="btn-secondary btn-sm" onClick={() => setOpen(open === m.id ? null : m.id)}>
                    <ListChecks size={14} />{t("Scores: {n} of {total}", { n: answers.length, total: materialAudience(db, m).length })}
                  </button>
                  {open === m.id && <ScoresPanel m={m} />}
                </div>
              )}
            </PostCard>
          );
        })}
        {!posts.length && <Empty>{t("Nothing posted yet. Add material, an assignment or a test for your students.")}</Empty>}
      </div>
      {dialog && <PostDialog courseId={courseId} kind={dialog.kind} post={dialog.post} onClose={() => setDialog(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------- student

const LOCK_TEXT: Record<LockReason, string> = {
  unpaid: "Make your first payment for this course to open its material.",
  overdue: "An installment is overdue. Pay it to open the material again.",
  "not-paid-up": "The material opens once this course is fully paid.",
  withdrawn: "You're no longer in this course.",
};

/** The portal's "Course material" tab. */
export function StudentClassroom({ studentId, onPay }: { studentId: string; onPay?: () => void }) {
  const db = useDb();
  const { t, date } = useI18n();
  const [handIn, setHandIn] = useState<Material | null>(null);
  const [course, setCourse] = useState("all");
  const [kind, setKind] = useState<KindFilter>("all");
  const all = studentEnrollments(db, studentId).filter((x) => x.enrollment.status !== "withdrawn");
  if (!all.length) return <Empty>{t("You're not in any course yet.")}</Empty>;
  const enrolls = all.filter((x) => course === "all" || x.enrollment.id === course);
  return (
    <div className="space-y-6 p-4">
      <MaterialFilters kind={kind} setKind={setKind}
        courses={all.length > 1 ? all.map((x) => ({ id: x.enrollment.id, name: x.courseName })) : undefined} course={course} setCourse={setCourse} />
      {enrolls.map((info) => {
        const e = info.enrollment;
        const access = materialAccess(db, e);
        const posts = materialsForGroup(db, e.groupId).filter((m) => kind === "all" || m.kind === kind);
        return (
          <section key={e.id} data-testid="classroom-course">
            <h3 className="mb-3 font-semibold">{info.courseName} <span className="text-sm font-normal text-slate-500">· {info.groupName}</span></h3>
            {!access.open ? (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-slate-300 p-4 dark:border-slate-700">
                <div className="grid size-10 place-items-center rounded-lg bg-slate-100 text-slate-500 dark:bg-slate-800"><Lock size={18} /></div>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{t("Course material is locked")}</div>
                  <div className="text-sm text-slate-600 dark:text-slate-400">{t(LOCK_TEXT[access.reason])}</div>
                </div>
                {onPay && info.balance > 0 && <button className="btn bg-[#5b2d90] text-white hover:bg-[#4a2376]" onClick={onPay}>{t("Pay with InstaPay")}</button>}
              </div>
            ) : posts.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-500 dark:border-slate-700">{t(kind === "all" ? "Your instructor hasn't posted anything yet." : "Nothing of this kind yet.")}</p>
            ) : (
              <div className="space-y-3">
                {posts.map((m) => {
                  const a = db.submissions.find((x) => x.materialId === m.id && x.studentId === studentId);
                  return (
                    <PostCard key={m.id} m={m}>
                      {m.kind === "test" && (
                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-sm dark:border-slate-800">
                          {a?.score !== undefined
                            ? <Badge tone="green">{t("Your score: {s}/{n}", { s: a.score, n: m.maxScore ?? 0 })}</Badge>
                            : <span className="text-slate-500">{t("No score yet.")}</span>}
                        </div>
                      )}
                      {m.kind === "assignment" && (
                        <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-sm dark:border-slate-800">
                          {a ? (
                            <>
                              <div className="flex flex-wrap items-center gap-2">
                                <CheckCircle2 size={16} className="text-emerald-700 dark:text-emerald-400" />
                                <span>{t("You handed this in on {d}.", { d: date(a.submittedAt.slice(0, 10)) })}</span>
                                {a.gradedAt && a.score !== undefined && <Badge tone="green">{t("Score: {s}/{n}", { s: a.score, n: m.maxScore ?? 0 })}</Badge>}
                              </div>
                              {a.feedback && <p className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/50" dir="auto"><b>{t("Feedback")}:</b> {a.feedback}</p>}
                              <FileChips files={a.files} />
                            </>
                          ) : <p className="text-slate-600 dark:text-slate-400">{t("Not handed in yet.")}</p>}
                          {!a?.gradedAt && <button className="btn-primary btn-sm" onClick={() => setHandIn(m)}><Upload size={14} />{t(a ? "Change my answer" : "Hand in")}</button>}
                        </div>
                      )}
                    </PostCard>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
      {handIn && <HandInDialog m={handIn} studentId={studentId} onClose={() => setHandIn(null)} />}
    </div>
  );
}

function HandInDialog({ m, studentId, onClose }: { m: Material; studentId: string; onClose: () => void }) {
  const db = useDb();
  const { t } = useI18n();
  const before = db.submissions.find((x) => x.materialId === m.id && x.studentId === studentId);
  const [kept, setKept] = useState<FileRef[]>(before?.files ?? []);
  const [add, setAdd] = useState<File[]>([]);
  const [note, setNote] = useState(before?.note ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const e = await handInAnswer(m.id, kept, add, note);
    setBusy(false);
    if (e) setErr(t(e)); else onClose();
  };
  return (
    <Modal open onClose={onClose} title={m.title}
      footer={<><button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" disabled={busy} onClick={send}>{t(busy ? "Uploading…" : "Hand in")}</button></>}>
      <div className="space-y-4">
        <div className="text-sm text-slate-600 dark:text-slate-400"><Due m={m} answer={before} /></div>
        <div>
          <div className="label">{t("Your files")}</div>
          {kept.length > 0 && <div className="mb-2"><FileChips files={kept} onRemove={(x) => setKept(kept.filter((y) => y.path !== x.path))} /></div>}
          <FilePicker add={add} setAdd={setAdd} kept={kept.length} />
        </div>
        <Field label={t("Note to your instructor (optional)")}>
          <textarea className="input" rows={3} dir="auto" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {err && <p className="text-sm text-red-600" role="alert">{err}</p>}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- filters

export type KindFilter = "all" | Material["kind"];

/** "All / Material / Assignments" chips, and a course picker when there's a choice. */
export function MaterialFilters({ kind, setKind, courses, course, setCourse }: {
  kind: KindFilter; setKind: (k: KindFilter) => void;
  courses?: { id: string; name: string }[]; course?: string; setCourse?: (c: string) => void;
}) {
  const { t } = useI18n();
  const chip = (k: KindFilter, label: string, Icon?: typeof BookOpen) => (
    <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
      className={`inline-flex min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full border px-3 py-1 text-sm ${kind === k ? "border-brand-600 bg-brand-50 font-medium text-brand-700 dark:bg-brand-600/20 dark:text-white" : "border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300"}`}>
      {Icon && <Icon size={14} />}{label}
    </button>
  );
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="material-filters">
      {chip("all", t("All"))}
      {chip("material", t("Material"), BookOpen)}
      {chip("assignment", t("Assignments"), ClipboardList)}
      {chip("test", t("Tests"), ListChecks)}
      {courses && setCourse && (
        <select className="input w-full min-w-0 sm:ms-auto sm:w-auto sm:min-w-[12rem]" aria-label={t("Course")} value={course} onChange={(e) => setCourse(e.target.value)}>
          <option value="all">{t("All courses")}</option>
          {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- staff

/** A course's posts as staff see them (read-only; owners and admins can take one down). */
export function StaffCourseMaterial({ courseId }: { courseId: string }) {
  const db = useDb();
  const { user } = useAppState();
  const { t } = useI18n();
  const scope = useScopeLabel();
  const canRemove = canWrite(roleOf(db, user), "materials", "delete");
  const [err, setErr] = useState<string | null>(null);
  const posts = db.materials.filter((m) => m.courseId === courseId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const remove = async (m: Material) => {
    if (!confirmDialog(t("Delete “{title}”? Its files and any answers handed in are deleted too.", { title: m.title }))) return;
    setErr(await deleteMaterialPost(m.id));
  };
  return (
    <div className="space-y-3 p-4">
      <p className="text-sm text-slate-500">{t("The course's instructor posts material and assignments from their instructor account. Students see them once they've paid.")}</p>
      {err && <p className="text-sm text-red-600">{t(err)}</p>}
      {posts.map((m) => {
        const author = byId(db.instructors, m.instructorId)?.name ?? "—";
        const answers = db.submissions.filter((s) => s.materialId === m.id).length;
        return (
          <PostCard key={m.id} m={m} scope={`${scope(m)} · ${author}`}
            actions={canRemove && <button className="icon-btn hover:text-red-600" aria-label={t("Delete")} title={t("Delete")} onClick={() => remove(m)}><Trash2 size={16} /></button>}>
            {m.kind === "assignment" && <p className="mt-2 text-sm text-slate-500">{t("Answers handed in: {n}", { n: answers })}</p>}
            {m.kind === "test" && <p className="mt-2 text-sm text-slate-500">{t("Scores entered: {n}", { n: answers })}</p>}
          </PostCard>
        );
      })}
      {!posts.length && <Empty>{t("Nothing posted for this course yet.")}</Empty>}
    </div>
  );
}
