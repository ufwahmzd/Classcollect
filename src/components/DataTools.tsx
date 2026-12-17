// Settings → Import & backup: import students from Excel/CSV, export
// everything to one Excel file, and download or restore a backup.

import { useMemo, useRef, useState } from "react";
import { Download, FileSpreadsheet, Upload, ShieldCheck, RotateCcw, AlertTriangle, Check } from "lucide-react";
import { mutate, useAppState, useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { Field, Badge, confirmDialog } from "./ui";
import { downloadXlsx } from "../lib/xlsx";
import { FIELDS, REQUIRED, TEMPLATE_HEADER, applyImport, guessColumns, parseCsv, planImport, type Cell, type Field as ImportField } from "../lib/importer";
import { applyBackup, backupCounts, downloadJson, exportSheets, makeBackup, readBackup, type Backup } from "../lib/backup";
import { today } from "../lib/dates";

const FIELD_LABEL: Record<ImportField, string> = {
  name: "Name", phone: "Phone", email: "Email", registeredAt: "Registration date", status: "Status", notes: "Notes",
  course: "Course", group: "Group", price: "Agreed price", paid: "Paid so far",
};

const fileSlug = (s: string) => s.trim().replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, "-").slice(0, 60) || "center";

export function DataTab() {
  return (
    <div className="max-w-4xl space-y-6">
      <ImportStudents />
      <ExportAll />
      <BackupRestore />
    </div>
  );
}

// ------------------------------------------------------------------ import

async function readRows(file: File): Promise<Cell[][]> {
  if (/\.(csv|txt)$/i.test(file.name)) return parseCsv(await file.text());
  const { readSheet } = await import("read-excel-file/browser");
  return (await readSheet(file)) as Cell[][];
}

function ImportStudents() {
  const db = useDb();
  const { t, lang, num, money } = useI18n();
  const [file, setFile] = useState<{ name: string; header: Cell[]; rows: Cell[][] } | null>(null);
  const [cols, setCols] = useState<Partial<Record<ImportField, number>>>({});
  const [createMissing, setCreateMissing] = useState(true);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const plan = useMemo(() => (file && cols.name !== undefined && cols.phone !== undefined ? planImport(db, file.rows, cols, { createMissing }) : null), [db, file, cols, createMissing]);
  const bad = plan?.rows.filter((r) => r.problems.length) ?? [];

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setErr(""); setDone(null); setBusy(true);
    try {
      if (f.size > 20 * 1024 * 1024) throw new Error("big");
      const all = (await readRows(f)).filter((r) => r.some((c) => c !== null && c !== undefined && String(c).trim() !== ""));
      if (all.length < 2) { setErr(t("The file has no students in it. Put the headings in the first row and one student per row.")); setFile(null); return; }
      if (all.length > 20001) { setErr(t("That's more than 20,000 rows. Split the file and import it in parts.")); setFile(null); return; }
      const [header, ...rows] = all;
      setFile({ name: f.name, header, rows });
      setCols(guessColumns(header));
    } catch {
      setErr(t("Couldn't read that file. Save it as .xlsx or .csv and try again."));
      setFile(null);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  const template = () => downloadXlsx("classcollect-students-template.xlsx", [{
    name: t("Students"), rtl: lang === "ar",
    rows: [TEMPLATE_HEADER[lang], lang === "ar"
      ? ["دينا محمود", "01012345678", "dina@example.com", today(), "نشط", "", "General English B1", "Evening", 3000, 1000]
      : ["Dina Mahmoud", "01012345678", "dina@example.com", today(), "active", "", "General English B1", "Evening", 3000, 1000]],
  }]);

  const run = () => {
    if (!plan) return;
    const n = plan.students.length, e = plan.enrollments.length;
    if (!confirmDialog(t("Add {n} students and {e} enrollments? Rows with problems are skipped.", { n: num(n), e: num(e) }))) return;
    const ok = mutate((d) => applyImport(d, plan));
    if (ok) {
      setDone(t("Imported {n} new students, {e} enrollments and {p} opening payments.", { n: num(n), e: num(e), p: num(plan.payments.length) }));
      setFile(null);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 p-5 dark:border-slate-700" data-testid="import-section">
      <h3 className="flex items-center gap-2 font-semibold"><Upload size={18} />{t("Import students from Excel")}</h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t("Bring your existing students in from an Excel (.xlsx) or CSV file. Each row is one student; add a course and group to enroll them, and what they've already paid.")}</p>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400" data-testid="import-consent">{t("Only add people who agreed to your center keeping their details. For students under 18, get a parent or guardian's consent.")}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn-secondary" onClick={template} data-testid="import-template"><FileSpreadsheet size={16} />{t("Download template")}</button>
        <label className="btn-primary cursor-pointer">
          <Upload size={16} />{busy ? t("Reading…") : t("Choose file")}
          <input ref={input} type="file" accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="sr-only" data-testid="import-file"
            onChange={(e) => pick(e.target.files?.[0])} />
        </label>
      </div>
      {err && <p role="alert" className="mt-3 text-sm text-red-600">{err}</p>}
      {done && <p className="mt-3 flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400" data-testid="import-done"><Check size={16} />{done}</p>}

      {file && (
        <div className="mt-5 space-y-4">
          <div className="text-sm text-slate-600 dark:text-slate-300"><b dir="auto">{file.name}</b> · {t("{n} rows", { n: num(file.rows.length) })}</div>
          <div>
            <div className="mb-2 text-sm font-medium">{t("Which column is which?")}</div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {FIELDS.map((f) => (
                <Field key={f} label={t(FIELD_LABEL[f])} required={REQUIRED.includes(f)}>
                  <select className="input" value={cols[f] ?? ""} data-testid={`map-${f}`}
                    onChange={(e) => setCols({ ...cols, [f]: e.target.value === "" ? undefined : Number(e.target.value) })}>
                    <option value="">{t("— Not in file —")}</option>
                    {file.header.map((h, i) => <option key={i} value={i}>{String(h ?? "").trim() || t("Column {n}", { n: i + 1 })}</option>)}
                  </select>
                </Field>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={createMissing} onChange={(e) => setCreateMissing(e.target.checked)} data-testid="create-missing" />
            {t("Create courses and groups that don't exist yet")}
          </label>

          {!plan ? (
            <p className="text-sm text-amber-700 dark:text-amber-400">{t("Choose the Name and Phone columns to continue.")}</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="import-summary">
                <Stat label={t("New students")} value={num(plan.students.length)} />
                <Stat label={t("Enrollments")} value={num(plan.enrollments.length)} />
                <Stat label={t("Opening payments")} value={money(plan.payments.reduce((s, p) => s + p.amount, 0))} />
                <Stat label={t("Rows with problems")} value={num(plan.bad)} warn={plan.bad > 0} />
              </div>
              {(plan.courses.length > 0 || plan.groups.length > 0) && (
                <p className="text-sm text-slate-600 dark:text-slate-300">{t("Also creates {c} courses and {g} groups. Set their schedule and room afterwards on the Courses page.", { c: num(plan.courses.length), g: num(plan.groups.length) })}</p>
              )}
              {plan.rows.some((r) => r.student === "existing") && (
                <p className="text-sm text-slate-600 dark:text-slate-300">{t("{n} rows match students you already have (same phone number); they're enrolled, not added again.", { n: num(plan.rows.filter((r) => r.student === "existing").length) })}</p>
              )}
              {bad.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-500/30 dark:bg-amber-500/10" data-testid="import-problems">
                  <div className="mb-2 flex items-center gap-1 text-sm font-medium text-amber-800 dark:text-amber-300"><AlertTriangle size={16} />{t("These rows will be skipped. Fix them in the file and import again, or import the rest now.")}</div>
                  <ul className="max-h-60 space-y-1 overflow-auto text-sm">
                    {bad.slice(0, 200).map((r) => (
                      <li key={r.line} dir="auto"><b>{t("Row {n}", { n: r.line })}</b>{r.name && <> · {r.name}</>}: {r.problems.map((p) => t(p.msg, p.vars)).join(" · ")}</li>
                    ))}
                    {bad.length > 200 && <li>{t("…and {n} more", { n: num(bad.length - 200) })}</li>}
                  </ul>
                </div>
              )}
              {plan.overLimit && (
                <p role="alert" className="text-sm text-red-600">{t("This would make {n} active students, over your plan's limit of {l}. Upgrade in Settings → Subscription, or mark some as inactive in the file.", { n: num(plan.overLimit.after), l: num(plan.overLimit.limit) })}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <button className="btn-primary" disabled={!!plan.overLimit || (plan.students.length === 0 && plan.enrollments.length === 0)} onClick={run} data-testid="import-run">
                  {t("Import {n} students", { n: num(plan.students.length) })}
                </button>
                <button className="btn-secondary" onClick={() => setFile(null)}>{t("Cancel")}</button>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`text-lg font-semibold ${warn ? "text-amber-700 dark:text-amber-400" : ""}`}>{value}</div>
    </div>
  );
}

// ------------------------------------------------------------------ export

function ExportAll() {
  const db = useDb();
  const { t, lang, num } = useI18n();
  const go = () => downloadXlsx(`classcollect-${fileSlug(db.center.name)}-${today()}.xlsx`, exportSheets(db, t, lang === "ar"));
  return (
    <section className="rounded-2xl border border-slate-200 p-5 dark:border-slate-700">
      <h3 className="flex items-center gap-2 font-semibold"><FileSpreadsheet size={18} />{t("Export everything to Excel")}</h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t("One Excel file with a sheet each for students, enrollments, payments, installments, attendance, courses, groups, instructors and expenses.")}</p>
      <p className="mt-1 text-xs text-slate-500">{t("{s} students · {p} payments", { s: num(db.students.length), p: num(db.payments.length) })}</p>
      <button className="btn-secondary mt-4" onClick={go} data-testid="export-xlsx"><Download size={16} />{t("Download Excel file")}</button>
    </section>
  );
}

// ------------------------------------------------------------------ backup

function BackupRestore() {
  const db = useDb();
  const { mode } = useAppState();
  const { t, date, num } = useI18n();
  const [loaded, setLoaded] = useState<Backup | null>(null);
  const [err, setErr] = useState("");
  const [restored, setRestored] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const last = db.center.lastBackupAt;

  const backup = () => {
    downloadJson(`classcollect-backup-${fileSlug(db.center.name)}-${today()}.json`, makeBackup(db));
    mutate((d) => { d.center.lastBackupAt = new Date().toISOString(); });
  };
  const pick = async (f: File | undefined) => {
    setErr(""); setRestored(false);
    if (!f) return;
    const b = f.size > 200 * 1024 * 1024 ? "This file is too big." : readBackup(await f.text());
    if (input.current) input.current.value = "";
    if (typeof b === "string") { setErr(t(b)); setLoaded(null); return; }
    setLoaded(b);
  };
  const restore = () => {
    if (!loaded) return;
    const word = t("RESTORE");
    const typed = window.prompt(t("This replaces your students, courses, groups, enrollments, payments, installments, attendance, expenses and instructors with the backup from {d}. Anything added since then is deleted. Type {w} to continue.", { d: date(loaded.exportedAt.slice(0, 10)), w: word }));
    if (typed === null || typed.trim().toUpperCase() !== word.toUpperCase()) return;
    if (mutate((d) => applyBackup(d, loaded))) { setRestored(true); setLoaded(null); }
  };
  const counts = loaded ? backupCounts(loaded) : null;

  return (
    <section className="rounded-2xl border border-slate-200 p-5 dark:border-slate-700">
      <h3 className="flex items-center gap-2 font-semibold"><ShieldCheck size={18} />{t("Backups")}</h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        {t("Download a copy of all your center's data and keep it somewhere safe (your computer, Google Drive). If something is deleted by mistake, you can put it back from the copy.")}
      </p>
      <p className="mt-2 text-sm" data-testid="last-backup">
        {last ? <>{t("Last backup:")} <b>{date(last.slice(0, 10))}</b></> : <Badge tone="amber">{t("No backup yet")}</Badge>}
        {mode === "cloud" && <span className="text-slate-500"> · {t("We suggest once a week.")}</span>}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn-primary" onClick={backup} data-testid="backup-download"><Download size={16} />{t("Download backup")}</button>
        <label className="btn-secondary cursor-pointer">
          <RotateCcw size={16} />{t("Restore from backup…")}
          <input ref={input} type="file" accept=".json,application/json" className="sr-only" data-testid="restore-file" onChange={(e) => pick(e.target.files?.[0])} />
        </label>
      </div>
      {err && <p role="alert" className="mt-3 text-sm text-red-600">{err}</p>}
      {restored && <p className="mt-3 flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400" data-testid="restore-done"><Check size={16} />{t("Backup restored.")}</p>}
      {loaded && counts && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 dark:border-red-500/30 dark:bg-red-500/10" data-testid="restore-preview">
          <div className="font-medium" dir="auto">{t("Backup of {c} from {d}", { c: loaded.center, d: date(loaded.exportedAt.slice(0, 10)) })}</div>
          <div className="mt-1 text-sm text-slate-700 dark:text-slate-300">
            {t("{s} students, {e} enrollments, {p} payments", { s: num(counts.students), e: num(counts.enrollments), p: num(counts.payments) })}
          </div>
          <p className="mt-2 text-sm text-red-700 dark:text-red-300">{t("Restoring replaces what's in ClassCollect now with this backup. Course material, answers, reports and clock-ins aren't changed. Students and instructors keep their current sign-in access.")}</p>
          <div className="mt-3 flex gap-2">
            <button className="btn-danger" onClick={restore} data-testid="restore-run">{t("Restore this backup")}</button>
            <button className="btn-secondary" onClick={() => setLoaded(null)}>{t("Cancel")}</button>
          </div>
        </div>
      )}
    </section>
  );
}
