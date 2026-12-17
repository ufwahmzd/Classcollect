import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, CalendarCheck, ClipboardList, FileBarChart, Printer, Users } from "lucide-react";
import { saveStudentReport, useDb } from "../../lib/store";
import { useI18n } from "../../lib/i18n";
import { attendanceFor, instructorGroups, materialsForGroup, monthSummary, summaryAverage, teacherStudents } from "../../lib/logic";
import { monthKey, today } from "../../lib/dates";
import { Badge, Empty, PageHeader, SearchInput, StatCard } from "../../components/ui";
import { KIND_ICON, KIND_LABEL, KIND_TONE } from "../../components/Materials";
import { MonthPicker, ReportFigures, useMonthName } from "../../components/Reports";
import type { StudentReport } from "../../lib/types";
import { useMe } from "./Teacher";
import { byId } from "../../lib/lookup";

const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n)}%`);

function ReportBadge({ r }: { r?: StudentReport }) {
  const { t } = useI18n();
  if (!r) return <Badge>{t("Not written")}</Badge>;
  return <Badge tone={r.published ? "green" : "amber"}>{t(r.published ? "Shared" : "Draft")}</Badge>;
}

/** Everyone in the instructor's groups. */
export function TeacherStudents() {
  const db = useDb();
  const me = useMe();
  const { t, num } = useI18n();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("all");
  const all = useMemo(() => (me ? teacherStudents(db, me.id) : []), [db, me]);
  if (!me) return null;
  const groups = instructorGroups(db, me.id);
  const month = monthKey(today());
  const rows = all.filter((x) => (group === "all" || x.enrollments.some((e) => e.groupId === group))
    && (!q.trim() || x.student.name.toLowerCase().includes(q.trim().toLowerCase())));
  const groupName = (id: string) => {
    const g = byId(db.groups, id);
    return `${byId(db.courses, g?.courseId)?.name ?? ""} · ${g?.name ?? ""}`;
  };
  const avgAtt = all.filter((x) => x.attendance.rate !== null);
  const avgGrade = all.filter((x) => x.average !== null);
  return (
    <>
      <PageHeader title={t("My students")} subtitle={t("Everyone in your groups, with their attendance, assignments and grades.")} />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label={t("Students")} value={num(all.length)} icon={<Users size={20} />} />
        <StatCard label={t("Average attendance")} value={pct(avgAtt.length ? avgAtt.reduce((n, x) => n + x.attendance.rate!, 0) / avgAtt.length : null)} icon={<CalendarCheck size={20} />} tone="green" />
        <StatCard label={t("Average grade")} value={pct(avgGrade.length ? avgGrade.reduce((n, x) => n + x.average!, 0) / avgGrade.length : null)} icon={<ClipboardList size={20} />} tone="amber" />
      </div>
      <div className="card mt-6">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
          <SearchInput className="min-w-[14rem] flex-1" value={q} onChange={setQ} placeholder={t("Search students…")} />
          {groups.length > 1 && (
            <select className="input w-auto min-w-[14rem]" aria-label={t("Group")} value={group} onChange={(e) => setGroup(e.target.value)}>
              <option value="all">{t("All my groups")}</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{groupName(g.id)}</option>)}
            </select>
          )}
        </div>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>{t("Student")}</th><th>{t("Course / group")}</th><th>{t("Attendance")}</th><th>{t("Assignments")}</th><th>{t("Average grade")}</th><th>{t("This month's report")}</th></tr></thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.student.id} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40" onClick={() => nav(`/students/${x.student.id}`)} data-testid="student-row">
                    <td><Link to={`/students/${x.student.id}`} className="font-medium hover:text-brand-600" onClick={(e) => e.stopPropagation()}>{x.student.name}</Link></td>
                    <td className="text-sm text-slate-600 dark:text-slate-400">{x.enrollments.map((e) => <div key={e.id} dir="auto">{groupName(e.groupId)}</div>)}</td>
                    <td><span className={x.attendance.rate !== null && x.attendance.rate < 75 ? "font-medium text-red-600" : ""}>{pct(x.attendance.rate)}{x.attendance.rate !== null && x.attendance.rate < 75 && <> · {t("Low")}</>}</span></td>
                    <td>{x.handedIn}/{x.assignments}</td>
                    <td className="font-medium">{pct(x.average)}</td>
                    <td><ReportBadge r={db.reports.find((r) => r.instructorId === me.id && r.studentId === x.student.id && r.month === month)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>{t(all.length ? "No student matches your search." : "No students in your groups yet.")}</Empty>}
      </div>
    </>
  );
}

/** One student: their work in the instructor's groups, and the monthly report. */
export function TeacherStudent() {
  const { id = "" } = useParams();
  const db = useDb();
  const me = useMe();
  const { t, date, lang } = useI18n();
  const [params, setParams] = useSearchParams();
  const month = /^\d{4}-\d{2}$/.test(params.get("month") ?? "") ? params.get("month")! : monthKey(today());
  if (!me) return null;
  const info = teacherStudents(db, me.id).find((x) => x.student.id === id);
  if (!info) return <Empty>{t("This student isn't in any of your groups.")}</Empty>;
  const s = info.student;
  const Back = lang === "ar" ? ArrowRight : ArrowLeft;
  return (
    <>
      <PageHeader title={s.name} subtitle={t("{n} of your groups", { n: info.enrollments.length })}
        back={<Link to="/students" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-600"><Back size={14} />{t("My students")}</Link>} />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label={t("Attendance")} value={pct(info.attendance.rate)} icon={<CalendarCheck size={20} />} tone="green"
          hint={t("{p} present · {l} late · {a} absent", { p: info.attendance.present, l: info.attendance.late, a: info.attendance.absent })} />
        <StatCard label={t("Assignments handed in")} value={`${info.handedIn}/${info.assignments}`} icon={<ClipboardList size={20} />} tone="amber" />
        <StatCard label={t("Average grade")} value={pct(info.average)} icon={<FileBarChart size={20} />} tone="sky" hint={t("Assignments and tests")} />
      </div>

      <ReportEditor key={`${id}/${month}`} studentId={id} month={month} setMonth={(m) => setParams({ month: m }, { replace: true })} />

      {info.enrollments.map((e) => {
        const g = byId(db.groups, e.groupId);
        const c = byId(db.courses, g?.courseId);
        const att = attendanceFor(db, id, e.groupId);
        const work = materialsForGroup(db, e.groupId).filter((m) => m.kind !== "material");
        return (
          <div key={e.id} className="card mt-6" data-testid="student-course">
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
              <h3 className="font-semibold" dir="auto">{c?.name} <span className="font-normal text-slate-500">· {g?.name}</span></h3>
              <span className="ms-auto text-sm text-slate-500">{t("Attendance")} {pct(att.rate)} ({att.present + att.late}/{att.total})</span>
            </div>
            {work.length ? (
              <ul>
                {work.map((m) => {
                  const a = db.submissions.find((x) => x.materialId === m.id && x.studentId === id);
                  const I = KIND_ICON[m.kind];
                  return (
                    <li key={m.id} className="flex items-center gap-3 border-b border-slate-100 px-5 py-3 last:border-0 dark:border-slate-800">
                      <div className={`grid size-8 shrink-0 place-items-center rounded-lg ${KIND_TONE[m.kind]}`}><I size={16} /></div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium" dir="auto">{m.title}</div>
                        <div className="text-xs text-slate-500">{t(KIND_LABEL[m.kind])}{m.dueDate && ` · ${date(m.dueDate)}`}</div>
                      </div>
                      {a?.score !== undefined ? <Badge tone="green">{a.score}/{m.maxScore}</Badge>
                        : a ? <Badge tone="amber">{t("To grade")}</Badge>
                        : m.kind === "test" ? <Badge>{t("No score")}</Badge>
                        : m.dueDate && m.dueDate < today() ? <Badge tone="red">{t("Not handed in")}</Badge> : <Badge>{t("Not yet")}</Badge>}
                    </li>
                  );
                })}
              </ul>
            ) : <p className="p-5 text-sm text-slate-500">{t("No assignments or tests in this group yet.")}</p>}
          </div>
        );
      })}
    </>
  );
}

/** Write a month's report: the figures are filled in from attendance, assignments and tests. */
function ReportEditor({ studentId, month, setMonth }: { studentId: string; month: string; setMonth: (m: string) => void }) {
  const db = useDb();
  const me = useMe()!;
  const { t, date } = useI18n();
  const name = useMonthName();
  const saved = db.reports.find((r) => r.instructorId === me.id && r.studentId === studentId && r.month === month);
  const groups = instructorGroups(db, me.id).map((g) => g.id);
  const summary = monthSummary(db, studentId, month, groups);
  const [comment, setComment] = useState(saved?.comment ?? "");
  const [published, setPublished] = useState(saved?.published ?? false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (share?: boolean) => {
    const pub = share ?? published;
    setBusy(true);
    const e = await saveStudentReport({ studentId, month, comment, published: pub, summary });
    setBusy(false);
    if (!e) setPublished(pub);
    setMsg(e ? { ok: false, text: t(e) } : { ok: true, text: t(pub ? "Saved and shared with the student." : "Saved as a draft.") });
  };
  const changed = saved && JSON.stringify(saved.summary) !== JSON.stringify(summary);
  return (
    <div className="card mt-6" data-testid="report-editor">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
        <h3 className="font-semibold">{t("Monthly report")}</h3>
        <ReportBadge r={saved} />
        <MonthPicker className="ms-auto" value={month} onChange={setMonth} />
      </div>
      <div className="space-y-5 p-5">
        <p className="text-sm text-slate-500">{t("Attendance, assignments and test scores for {m} are filled in for you. Add your comment and share it with the student when it's ready.", { m: name(month) })}</p>
        <ReportFigures summary={summary} />
        {changed && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{t("The figures changed since you last saved. Save again to update the report.")}</p>}
        <label className="block">
          <span className="label">{t("Your comment")}</span>
          <textarea className="input" rows={5} dir="auto" maxLength={4000} value={comment} placeholder={t("How the student did this month, what went well and what to work on.")}
            onChange={(e) => { setComment(e.target.value); setMsg(null); }} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-brand-600" checked={published} onChange={(e) => { setPublished(e.target.checked); setMsg(null); }} />
          {t("Share with the student (they see it in their portal)")}
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-primary" disabled={busy} onClick={() => save()}>{t("Save report")}</button>
          {!published && <button className="btn-secondary" disabled={busy} onClick={() => save(true)}>{t("Save and share")}</button>}
          {saved && <Link className="btn-ghost" to={`/report/${saved.id}`}><Printer size={16} />{t("Print / PDF")}</Link>}
          {saved && <span className="text-xs text-slate-500">{t("Last saved {d}", { d: date(saved.updatedAt.slice(0, 10)) })}</span>}
          {msg && <span className={`text-sm ${msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600"}`} role="status">{msg.text}</span>}
        </div>
      </div>
    </div>
  );
}

/** Reports for a month across all the instructor's students. */
export function TeacherReports() {
  const db = useDb();
  const me = useMe();
  const { t, num } = useI18n();
  const name = useMonthName();
  const [month, setMonth] = useState(monthKey(today()));
  if (!me) return null;
  const groups = instructorGroups(db, me.id).map((g) => g.id);
  const rows = teacherStudents(db, me.id).map((x) => ({
    ...x,
    report: db.reports.find((r) => r.instructorId === me.id && r.studentId === x.student.id && r.month === month),
    summary: monthSummary(db, x.student.id, month, groups),
  }));
  const shared = rows.filter((r) => r.report?.published).length;
  const drafts = rows.filter((r) => r.report && !r.report.published).length;
  return (
    <>
      <PageHeader title={t("Monthly reports")} subtitle={t("A report for each student every month: attendance, assignments, test scores and your comment.")}
        actions={<MonthPicker value={month} onChange={setMonth} />} />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label={t("Shared")} value={`${num(shared)}/${num(rows.length)}`} icon={<FileBarChart size={20} />} tone="green" />
        <StatCard label={t("Drafts")} value={num(drafts)} icon={<FileBarChart size={20} />} tone="amber" />
        <StatCard label={t("Not written")} value={num(rows.length - shared - drafts)} icon={<FileBarChart size={20} />} tone="red" />
      </div>
      <div className="card mt-6">
        <h3 className="border-b border-slate-100 px-5 py-3 font-semibold dark:border-slate-800">{name(month)}</h3>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>{t("Student")}</th><th>{t("Attendance")}</th><th>{t("Assignments")}</th><th>{t("Tests")}</th><th>{t("Average grade")}</th><th>{t("Report")}</th><th /></tr></thead>
              <tbody>
                {rows.map(({ student, report, summary }) => {
                  const a = summary.attendance;
                  const classes = a.present + a.late + a.absent;
                  return (
                    <tr key={student.id} data-testid="report-student">
                      <td className="font-medium">{student.name}</td>
                      <td>{classes ? `${Math.round(((a.present + a.late) / classes) * 100)}%` : "—"}</td>
                      <td>{summary.assignments.filter((x) => x.status !== "missing").length}/{summary.assignments.length}</td>
                      <td>{summary.tests.filter((x) => x.score !== null).length}/{summary.tests.length}</td>
                      <td className="font-medium">{pct(summaryAverage(summary))}</td>
                      <td><ReportBadge r={report} /></td>
                      <td className="text-end"><Link className="btn-secondary btn-sm" to={`/students/${student.id}?month=${month}`}>{t(report ? "Edit" : "Write")}</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <Empty>{t("No students in your groups yet.")}</Empty>}
      </div>
    </>
  );
}
