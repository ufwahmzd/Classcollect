import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, FileBarChart, Printer, Trash2 } from "lucide-react";
import { mutate, useDb, useUser } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { summaryAverage } from "../lib/logic";
import { addMonths, monthKey, today } from "../lib/dates";
import type { ReportSummary, StudentReport } from "../lib/types";
import { Badge, Empty, confirmDialog } from "./ui";
import { LangButton } from "./Layout";

/** The current month and the ones before it, newest first (YYYY-MM). */
export function recentMonths(n = 6): string[] {
  return Array.from({ length: n }, (_, k) => monthKey(addMonths(`${monthKey(today())}-01`, -k)));
}

export function useMonthName() {
  const { date } = useI18n();
  return (month: string) => date(`${month}-01`, { month: "long", year: "numeric" });
}

/** A select of recent months. */
export function MonthPicker({ value, onChange, months = recentMonths(), className }: { value: string; onChange: (m: string) => void; months?: string[]; className?: string }) {
  const { t } = useI18n();
  const name = useMonthName();
  const list = months.includes(value) ? months : [value, ...months];
  return (
    <select className={`input w-auto min-w-[11rem] ${className ?? ""}`} aria-label={t("Month")} value={value} onChange={(e) => onChange(e.target.value)}>
      {list.map((m) => <option key={m} value={m}>{name(m)}</option>)}
    </select>
  );
}

const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n)}%`);

/** Attendance, assignments, tests and the instructor's comment. */
export function ReportFigures({ summary, comment }: { summary: ReportSummary; comment?: string }) {
  const { t, date, num } = useI18n();
  const a = summary.attendance;
  const classes = a.present + a.late + a.absent;
  const rate = classes ? ((a.present + a.late) / classes) * 100 : null;
  const avg = summaryAverage(summary);
  const Stat = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
    <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700 print:border-slate-300">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 text-xl font-bold">{value}</div>
      {hint && <div className="text-xs text-slate-500">{hint}</div>}
    </div>
  );
  const STATUS = { graded: ["green", "Graded"], handed: ["amber", "Handed in"], missing: ["red", "Not handed in"] } as const;
  return (
    <div className="space-y-5" data-testid="report-figures">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label={t("Attendance")} value={pct(rate)} hint={t("{p} present · {l} late · {a} absent", { p: num(a.present), l: num(a.late), a: num(a.absent) })} />
        <Stat label={t("Assignments handed in")} value={`${summary.assignments.filter((x) => x.status !== "missing").length}/${summary.assignments.length}`} />
        <Stat label={t("Average grade")} value={pct(avg)} hint={t("Assignments and tests")} />
      </div>
      <section>
        <h4 className="mb-2 font-semibold">{t("Assignments")}</h4>
        {summary.assignments.length ? (
          <table className="w-full text-sm">
            <thead><tr className="text-start text-xs text-slate-500"><th className="py-1 text-start font-medium">{t("Title")}</th><th className="py-1 text-start font-medium">{t("Due")}</th><th className="py-1 text-start font-medium">{t("Status")}</th><th className="py-1 text-end font-medium">{t("Score")}</th></tr></thead>
            <tbody>
              {summary.assignments.map((x, i) => (
                <tr key={i} className="border-t border-slate-100 dark:border-slate-800 print:border-slate-200">
                  <td className="py-1.5" dir="auto">{x.title}<div className="text-xs text-slate-500">{x.course}</div></td>
                  <td className="py-1.5">{x.due ? date(x.due) : "—"}</td>
                  <td className="py-1.5"><Badge tone={STATUS[x.status][0]}>{t(STATUS[x.status][1])}</Badge></td>
                  <td className="py-1.5 text-end font-medium">{x.score !== null ? `${num(x.score, 2)}/${x.max}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="text-sm text-slate-500">{t("No assignments this month.")}</p>}
      </section>
      <section>
        <h4 className="mb-2 font-semibold">{t("Tests")}</h4>
        {summary.tests.length ? (
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-slate-500"><th className="py-1 text-start font-medium">{t("Title")}</th><th className="py-1 text-start font-medium">{t("Date")}</th><th className="py-1 text-end font-medium">{t("Score")}</th></tr></thead>
            <tbody>
              {summary.tests.map((x, i) => (
                <tr key={i} className="border-t border-slate-100 dark:border-slate-800 print:border-slate-200">
                  <td className="py-1.5" dir="auto">{x.title}<div className="text-xs text-slate-500">{x.course}</div></td>
                  <td className="py-1.5">{x.date ? date(x.date) : "—"}</td>
                  <td className="py-1.5 text-end font-medium">{x.score !== null ? `${num(x.score, 2)}/${x.max}` : t("Absent")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="text-sm text-slate-500">{t("No tests this month.")}</p>}
      </section>
      {comment !== undefined && (
        <section>
          <h4 className="mb-2 font-semibold">{t("Instructor's comment")}</h4>
          <p className="rounded-xl bg-slate-50 p-4 text-sm whitespace-pre-wrap dark:bg-slate-800/50 print:bg-slate-50" dir="auto">{comment || t("No comment.")}</p>
        </section>
      )}
    </div>
  );
}

/** A list of saved reports (staff, portal). */
export function ReportList({ reports, canDelete }: { reports: StudentReport[]; canDelete?: boolean }) {
  const db = useDb();
  const { t, date } = useI18n();
  const name = useMonthName();
  const user = useUser();
  if (!reports.length) {
    return <Empty>{t(user?.kind === "student" ? "Your instructors haven't shared a monthly report with you yet." : "No monthly reports for this student yet. Instructors write them from their instructor account.")}</Empty>;
  }
  const remove = (r: StudentReport) => {
    if (!confirmDialog(t("Delete this report?"))) return;
    mutate((d) => { d.reports = d.reports.filter((x) => x.id !== r.id); });
  };
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {[...reports].sort((a, b) => b.month.localeCompare(a.month)).map((r) => {
        const avg = summaryAverage(r.summary);
        const a = r.summary.attendance;
        const classes = a.present + a.late + a.absent;
        return (
          <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid="report-row">
            <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10"><FileBarChart size={17} /></div>
            <div className="min-w-0 flex-1">
              <div className="font-medium">{name(r.month)}</div>
              <div className="text-sm text-slate-500">
                {db.instructors.find((i) => i.id === r.instructorId)?.name ?? "—"} · {t("Attendance")} {classes ? `${Math.round(((a.present + a.late) / classes) * 100)}%` : "—"} · {t("Average grade")} {pct(avg)}
              </div>
            </div>
            {user?.kind !== "student" && <Badge tone={r.published ? "green" : "gray"}>{t(r.published ? "Shared" : "Draft")}</Badge>}
            <span className="text-xs text-slate-500">{t("Updated {d}", { d: date(r.updatedAt.slice(0, 10)) })}</span>
            <Link className="btn-secondary btn-sm" to={`/report/${r.id}`}>{t("Open")}</Link>
            {canDelete && <button className="icon-btn hover:text-red-600" aria-label={t("Delete")} title={t("Delete")} onClick={() => remove(r)}><Trash2 size={16} /></button>}
          </li>
        );
      })}
    </ul>
  );
}

/** Printable monthly report. */
export function ReportPage() {
  const { id } = useParams();
  const db = useDb();
  const user = useUser();
  const nav = useNavigate();
  const { t, lang, date } = useI18n();
  const name = useMonthName();
  const r = db.reports.find((x) => x.id === id);
  const allowed = r && (user?.kind === "staff"
    || (user?.kind === "instructor" && r.instructorId === user.instructorId)
    || (user?.kind === "student" && r.studentId === user.studentId && r.published));
  if (!r || !allowed) return <div className="p-10 text-center">{t("Report not found.")}</div>;
  const s = db.students.find((x) => x.id === r.studentId);
  const ins = db.instructors.find((x) => x.id === r.instructorId);
  return (
    <div className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0 dark:bg-slate-950">
      <div className="mx-auto mb-4 flex max-w-3xl items-center justify-between gap-2 px-4 print:hidden">
        <button className="btn-secondary" onClick={() => nav(-1)}>{lang === "ar" ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}{t("Back")}</button>
        <div className="flex gap-2">
          <LangButton />
          <button className="btn-primary" onClick={() => window.print()}><Printer size={16} />{t("Print / Save as PDF")}</button>
        </div>
      </div>
      <article className="paper mx-auto max-w-3xl bg-white p-8 text-slate-900 shadow-sm sm:p-12 print:max-w-none print:p-0 print:shadow-none">
        <header className="mb-6 flex flex-wrap items-start justify-between gap-6 border-b-2 border-brand-600 pb-5">
          <div className="flex items-center gap-4">
            <div className="grid size-14 place-items-center rounded-xl bg-brand-600 text-2xl font-bold text-white">{db.center.name.charAt(0)}</div>
            <div>
              <div className="text-xl font-bold">{db.center.name}</div>
              <div className="text-sm text-slate-500">{db.center.address}</div>
            </div>
          </div>
          <div className="text-end">
            <div className="text-lg font-bold text-brand-600">{t("Monthly report")}</div>
            <div className="text-sm text-slate-500">{name(r.month)}</div>
            {user?.kind !== "student" && !r.published && <div className="mt-1 text-xs font-semibold text-amber-600 print:hidden">{t("Draft: not shared with the student")}</div>}
          </div>
        </header>
        <div className="mb-6 grid gap-2 text-sm sm:grid-cols-2">
          <div><span className="text-slate-500">{t("Student")}: </span><b>{s?.name ?? "—"}</b></div>
          <div><span className="text-slate-500">{t("Instructor")}: </span><b>{ins?.name ?? "—"}</b></div>
          <div><span className="text-slate-500">{t("Written on")}: </span>{date(r.updatedAt.slice(0, 10))}</div>
        </div>
        <ReportFigures summary={r.summary} comment={r.comment} />
      </article>
    </div>
  );
}
