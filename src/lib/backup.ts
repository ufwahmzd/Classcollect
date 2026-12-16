// Full export (one Excel file, a sheet per table) and backups (a JSON file of
// everything staff can change, which can be put back later).

import type { Center, Db, Instructor, Student } from "./types";
import { byId } from "./lookup";
import type { SheetSpec } from "./xlsx";

/** What a backup puts back: everything staff write. Instructor- and student-written data (material, answers, reports, shifts, InstaPay reports) is kept as it is. */
export const RESTORED = ["instructors", "courses", "groups", "students", "enrollments", "installments", "payments", "sessions", "expenses", "reminders"] as const;
type Restored = (typeof RESTORED)[number];

export interface Backup {
  app: "ClassCollect";
  kind: "backup";
  version: 1;
  exportedAt: string;
  center: string;
  data: Omit<Db, "version">;
}

const strip = <T extends { portalPassword?: string }>(r: T): T => {
  if (!("portalPassword" in r)) return r;
  const { portalPassword: _, ...rest } = r;
  return rest as T;
};

export function makeBackup(db: Db): Backup {
  const { version: _v, ...data } = db;
  return {
    app: "ClassCollect", kind: "backup", version: 1, exportedAt: new Date().toISOString(), center: db.center.name,
    data: { ...data, students: db.students.map(strip), instructors: db.instructors.map(strip) },
  };
}

export function downloadJson(filename: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Check a file is a ClassCollect backup; returns why not, or the backup. */
export function readBackup(text: string): Backup | string {
  let b: unknown;
  try { b = JSON.parse(text); } catch { return "This file isn't a ClassCollect backup."; }
  const x = b as Partial<Backup>;
  if (!x || x.app !== "ClassCollect" || x.kind !== "backup" || typeof x.data !== "object" || !x.data) return "This file isn't a ClassCollect backup.";
  if (x.version !== 1) return "This backup was made by a newer version of ClassCollect.";
  for (const col of RESTORED) {
    const rows = (x.data as Record<string, unknown>)[col];
    if (rows === undefined) continue;
    if (!Array.isArray(rows) || rows.some((r) => !r || typeof r !== "object" || typeof (r as { id?: unknown }).id !== "string")) return "This backup is damaged.";
  }
  return x as Backup;
}

/** Counts shown before restoring. */
export function backupCounts(b: Backup): Record<Restored, number> {
  const out = {} as Record<Restored, number>;
  for (const col of RESTORED) out[col] = ((b.data as unknown as Record<string, unknown[]>)[col] ?? []).length;
  return out;
}

/**
 * Put a backup's records back (call inside mutate()). The plan, its paid-until
 * date and receipt numbering are kept, and nobody's sign-in access changes:
 * students and instructors keep their current access, and ones that come back
 * need inviting again.
 */
export function applyBackup(d: Db, b: Backup) {
  const data = b.data as unknown as Record<Restored, { id: string }[]>;
  for (const col of RESTORED) {
    const rows = data[col] ?? [];
    if (col === "students" || col === "instructors") {
      const now = d[col] as (Student | Instructor)[];
      (d as unknown as Record<string, unknown>)[col] = (rows as (Student | Instructor)[]).map((r) => {
        const cur = byId(now, r.id);
        const { portalPassword: _p, ...rest } = r as Student;
        return { ...rest, portal: cur ? (cur.portal ?? "none") : "none", ...(cur?.portalPassword ? { portalPassword: cur.portalPassword } : {}) };
      });
    } else (d as unknown as Record<string, unknown>)[col] = rows;
  }
  const c = (b.data.center ?? {}) as Partial<Center>;
  const keep = d.center;
  const maxReceipt = d.payments.reduce((m, p) => Math.max(m, p.receiptNo || 0), 0);
  d.center = {
    ...keep,
    name: typeof c.name === "string" && c.name.trim() ? c.name : keep.name,
    address: typeof c.address === "string" ? c.address : keep.address,
    phone: typeof c.phone === "string" ? c.phone : keep.phone,
    receiptFooter: typeof c.receiptFooter === "string" ? c.receiptFooter : keep.receiptFooter,
    nextReceiptNo: Math.max(keep.nextReceiptNo, maxReceipt + 1),
  };
}

type T = (s: string, v?: Record<string, string | number>) => string;

/** Every table as an Excel sheet, headings in the app's language. */
export function exportSheets(db: Db, t: T, rtl: boolean): SheetSpec[] {
  const student = (id: string) => byId(db.students, id)?.name ?? "";
  const enr = (id: string) => byId(db.enrollments, id);
  const groupOf = (id: string) => byId(db.groups, id);
  const courseOf = (id: string | undefined | null) => (id ? byId(db.courses, id)?.name ?? "" : "");
  const instr = (id: string | null) => (id ? byId(db.instructors, id)?.name ?? "" : "");
  const enrolLabel = (id: string) => {
    const e = enr(id); const g = e && groupOf(e.groupId);
    return { student: e ? student(e.studentId) : "", course: g ? courseOf(g.courseId) : "", group: g?.name ?? "" };
  };
  const paidBy = new Map<string, number>();
  for (const p of db.payments) paidBy.set(p.enrollmentId, (paidBy.get(p.enrollmentId) ?? 0) + p.amount);
  const sheet = (name: string, header: string[], rows: (string | number | null)[][]): SheetSpec => ({ name: t(name), rows: [header.map((h) => t(h)), ...rows], rtl });
  return [
    sheet("Students", ["Name", "Phone", "Email", "Status", "Registered", "Portal", "Notes"],
      db.students.map((s) => [s.name, s.phone, s.email, t(s.status === "active" ? "Active" : "Inactive"), s.registeredAt, s.portal, s.notes])),
    sheet("Enrollments", ["Student", "Phone", "Course", "Group", "Agreed price", "Paid", "Remaining", "Enrolled", "Status"],
      db.enrollments.map((e) => {
        const g = groupOf(e.groupId); const paid = paidBy.get(e.id) ?? 0;
        return [student(e.studentId), byId(db.students, e.studentId)?.phone ?? "", g ? courseOf(g.courseId) : "", g?.name ?? "", e.agreedPrice, paid, Math.max(0, Math.round((e.agreedPrice - paid) * 100) / 100), e.enrolledAt, e.status];
      })),
    sheet("Payments", ["Receipt", "Date", "Student", "Course", "Group", "Amount", "Method", "Notes"],
      [...db.payments].sort((a, b) => a.receiptNo - b.receiptNo).map((p) => { const l = enrolLabel(p.enrollmentId); return [p.receiptNo, p.date, l.student, l.course, l.group, p.amount, p.method, p.notes]; })),
    sheet("Installments", ["Due date", "Student", "Course", "Group", "Amount"],
      [...db.installments].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((i) => { const l = enrolLabel(i.enrollmentId); return [i.dueDate, l.student, l.course, l.group, i.amount]; })),
    sheet("Attendance", ["Date", "Course", "Group", "Student", "Mark"],
      [...db.sessions].sort((a, b) => a.date.localeCompare(b.date)).flatMap((s) => {
        const g = groupOf(s.groupId);
        return Object.entries(s.marks).map(([sid, m]) => [s.date, g ? courseOf(g.courseId) : "", g?.name ?? "", student(sid), t(m === "present" ? "Present" : m === "late" ? "Late" : "Absent")]);
      })),
    sheet("Courses", ["Course", "Price", "Weeks", "Instructor", "Description"],
      db.courses.map((c) => [c.name, c.price, c.durationWeeks, instr(c.instructorId), c.description])),
    sheet("Groups", ["Course", "Group", "Instructor", "Room", "Capacity", "Starts", "Ends", "Students"],
      db.groups.map((g) => [courseOf(g.courseId), g.name, instr(g.instructorId), g.room, g.capacity, g.startDate, g.endDate, db.enrollments.filter((e) => e.groupId === g.id && e.status === "active").length])),
    sheet("Instructors", ["Name", "Phone", "Email", "Commission", "Paid out"],
      db.instructors.map((i) => [i.name, i.phone, i.email, i.commissionType === "percent" ? `${i.commissionValue}%` : i.commissionValue, i.paidOut])),
    sheet("Expenses", ["Date", "Category", "Description", "Amount"],
      [...db.expenses].sort((a, b) => a.date.localeCompare(b.date)).map((x) => [x.date, x.category, x.description, x.amount])),
  ];
}
