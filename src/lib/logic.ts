// Business rules computed from the raw records. Nothing here is stored, so the
// numbers on every screen always agree with each other.

import type { AttendanceMark, Center, Db, Enrollment, Installment, Material, PlanId, ReportSummary, Shift, Student } from "./types";
import { addDays, addMonths, daysBetween, fromISO, monthKey, today } from "./dates";
import { byId, derived, where } from "./lookup";

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** At most two decimals. (n * 100 isn't exact for amounts like 1.1 or 19.99, so never compare that.) */
export const isCents = (n: number) => Math.abs(round2(n) - n) < 1e-6;

export function paidForEnrollment(db: Db, enrollmentId: string): number {
  const paid = derived(db.payments, "paid", () => {
    const m = new Map<string, number>();
    for (const p of db.payments) m.set(p.enrollmentId, (m.get(p.enrollmentId) ?? 0) + p.amount);
    return m;
  });
  return round2(paid.get(enrollmentId) ?? 0);
}

export interface EnrollmentInfo {
  enrollment: Enrollment;
  courseName: string;
  groupName: string;
  paid: number;
  balance: number;
}

export function enrollmentInfo(db: Db, e: Enrollment): EnrollmentInfo {
  const group = byId(db.groups, e.groupId);
  const course = byId(db.courses, group?.courseId);
  const paid = paidForEnrollment(db, e.id);
  return {
    enrollment: e,
    courseName: course?.name ?? "—",
    groupName: group?.name ?? "—",
    paid,
    balance: round2(Math.max(0, e.agreedPrice - paid)),
  };
}

export function studentEnrollments(db: Db, studentId: string): EnrollmentInfo[] {
  return where(db.enrollments, "studentId", studentId)
    .slice().sort((a, b) => b.enrolledAt.localeCompare(a.enrolledAt))
    .map((e) => enrollmentInfo(db, e));
}

export function studentTotals(db: Db, studentId: string) {
  const list = studentEnrollments(db, studentId).filter((x) => x.enrollment.status !== "withdrawn");
  const fees = round2(list.reduce((s, x) => s + x.enrollment.agreedPrice, 0));
  const paid = round2(list.reduce((s, x) => s + x.paid, 0));
  return { fees, paid, balance: round2(Math.max(0, fees - paid)) };
}

export type InstallmentStatus = "paid" | "partial" | "overdue" | "upcoming";

export interface InstallmentInfo {
  installment: Installment;
  paid: number;
  remaining: number;
  status: InstallmentStatus;
  daysLate: number;
}

/**
 * Payments for an enrollment are applied to its installments in due-date order,
 * so the earliest installment is always settled first.
 */
export function installmentsForEnrollment(db: Db, enrollmentId: string, asOf = today()): InstallmentInfo[] {
  let pool = paidForEnrollment(db, enrollmentId);
  return where(db.installments, "enrollmentId", enrollmentId)
    .slice().sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .map((inst) => {
      const paid = round2(Math.min(pool, inst.amount));
      pool = round2(pool - paid);
      const remaining = round2(inst.amount - paid);
      let status: InstallmentStatus;
      if (remaining <= 0) status = "paid";
      else if (inst.dueDate < asOf) status = "overdue";
      else if (paid > 0) status = "partial";
      else status = "upcoming";
      return {
        installment: inst,
        paid,
        remaining,
        status,
        daysLate: status === "overdue" ? daysBetween(inst.dueDate, asOf) : 0,
      };
    });
}

export function allInstallments(db: Db, asOf = today()) {
  return db.enrollments
    .filter((e) => e.status !== "withdrawn")
    .flatMap((e) => installmentsForEnrollment(db, e.id, asOf).map((info) => ({ ...info, enrollment: e })));
}

type Tally = { present: number; late: number; absent: number };

/** Attendance marks per student, and per student in each group, from all sessions. */
function tallies(db: Db) {
  return derived(db.sessions, "tallies", () => {
    const all = new Map<string, Tally>();
    const inGroup = new Map<string, Tally>();
    const bump = (m: Map<string, Tally>, k: string, mark: AttendanceMark) => {
      let t = m.get(k);
      if (!t) m.set(k, (t = { present: 0, late: 0, absent: 0 }));
      if (mark === "present" || mark === "late" || mark === "absent") t[mark]++;
    };
    for (const s of db.sessions) {
      for (const sid in s.marks) {
        const mark = s.marks[sid];
        bump(all, sid, mark);
        bump(inGroup, s.groupId + "|" + sid, mark);
      }
    }
    return { all, inGroup };
  });
}

export function attendanceFor(db: Db, studentId: string, groupId?: string) {
  const t = tallies(db);
  const { present, late, absent } = (groupId ? t.inGroup.get(groupId + "|" + studentId) : t.all.get(studentId)) ?? { present: 0, late: 0, absent: 0 };
  const total = present + late + absent;
  return { present, late, absent, total, rate: total ? ((present + late) / total) * 100 : null };
}

export function groupEnrollments(db: Db, groupId: string) {
  return where(db.enrollments, "groupId", groupId).filter((e) => e.status !== "withdrawn");
}

export function instructorEarnings(db: Db, instructorId: string) {
  const inst = byId(db.instructors, instructorId);
  if (!inst) return { students: 0, earned: 0, paidOut: 0, owed: 0 };
  const enrolls = where(db.groups, "instructorId", instructorId)
    .flatMap((g) => where(db.enrollments, "groupId", g.id)).filter((e) => e.status !== "withdrawn");
  let earned = 0;
  if (inst.commissionType === "fixed") earned = enrolls.length * inst.commissionValue;
  else {
    const collected = enrolls.reduce((s, e) => s + paidForEnrollment(db, e.id), 0);
    earned = (collected * inst.commissionValue) / 100;
  }
  earned = round2(earned);
  return {
    students: enrolls.length,
    earned,
    paidOut: inst.paidOut,
    owed: round2(Math.max(0, earned - inst.paidOut)),
  };
}

// The same numbers are in cc_plan_price / cc_plan_limit in supabase/schema.sql.
export const PLANS = {
  free: { price: 0, maxStudents: 25 },
  starter: { price: 299, maxStudents: 150 },
  growth: { price: 499, maxStudents: 1000 },
  pro: { price: 999, maxStudents: 5000 },
} as const;

/** How many months a subscription payment can cover. */
export const SUB_MONTHS = [1, 3, 6, 12] as const;

/** The plan a center is on today: a paid plan lasts up to and including paidUntil. */
export function effectivePlan(c: Pick<Center, "plan" | "paidUntil">, on = today()): PlanId {
  return c.plan !== "free" && c.paidUntil && c.paidUntil >= on ? c.plan : "free";
}

export function activeStudents(db: Db): number {
  return derived(db.students, "active", () => db.students.filter((s) => s.status === "active").length);
}

/** How many active students the center's plan allows today. */
export function studentLimit(db: Db): number {
  return PLANS[effectivePlan(db.center)].maxStudents;
}

/** The period an approved payment would cover (same rule as cc_review_subscription). */
export function subscriptionPeriod(c: Pick<Center, "plan" | "paidUntil">, plan: PlanId, months: number, on = today()) {
  const from = effectivePlan(c, on) === plan ? addDays(c.paidUntil!, 1) : on;
  return { from, to: addDays(addMonths(from, months), -1) };
}

export function newId(prefix: string): string {
  return prefix + "_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

/** InstaPay amounts reported for an enrollment and still waiting for staff. */
export function pendingInstaPay(db: Db, enrollmentId: string): number {
  return round2(where(db.paymentRequests, "enrollmentId", enrollmentId).filter((r) => r.status === "pending").reduce((s, r) => s + r.amount, 0));
}

/** Normalise an InstaPay transaction reference the way the server does. */
export function cleanReference(ref: string): string {
  return ref.replace(/\s/g, "").toUpperCase();
}

// ---------------------------------------------------------------- course material

export type LockReason = "unpaid" | "overdue" | "not-paid-up" | "withdrawn";

/**
 * Whether a student may open the material of the course in this enrollment.
 * The same rule runs on the server (cc_material_open in supabase/schema.sql).
 */
export function materialAccess(db: Db, e: Enrollment, asOf = today()): { open: true } | { open: false; reason: LockReason } {
  if (e.status === "withdrawn") return { open: false, reason: "withdrawn" };
  const paid = paidForEnrollment(db, e.id);
  if (db.center.materialsAccess === "paid-up") {
    return paid >= e.agreedPrice - 0.005 ? { open: true } : { open: false, reason: "not-paid-up" };
  }
  if (e.agreedPrice > 0 && paid <= 0) return { open: false, reason: "unpaid" };
  if (installmentsForEnrollment(db, e.id, asOf).some((i) => i.status === "overdue")) return { open: false, reason: "overdue" };
  return { open: true };
}

/** Material and assignments posted for this group or its whole course, newest first. */
export function materialsForGroup(db: Db, groupId: string): Material[] {
  const g = byId(db.groups, groupId);
  if (!g) return [];
  return where(db.materials, "courseId", g.courseId)
    .filter((m) => m.groupId === null || m.groupId === groupId)
    .slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Groups an instructor teaches: their own, plus unassigned groups of their courses. */
export function instructorGroups(db: Db, instructorId: string) {
  return db.groups.filter((g) => g.instructorId === instructorId
    || (g.instructorId === null && byId(db.courses, g.courseId)?.instructorId === instructorId));
}

/** Courses an instructor teaches: ones they lead, and the courses of their groups. */
export function teacherCourses(db: Db, instructorId: string) {
  const groups = instructorGroups(db, instructorId);
  const ids = [...new Set([...db.courses.filter((c) => c.instructorId === instructorId).map((c) => c.id), ...groups.map((g) => g.courseId)])];
  return ids.map((id) => byId(db.courses, id)).filter((c) => !!c)
    .map((c) => ({ course: c, leads: c.instructorId === instructorId, groups: groups.filter((g) => g.courseId === c.id) }));
}

/** Students currently in the groups a material is meant for. */
export function materialAudience(db: Db, m: Material) {
  return where(db.groups, "courseId", m.courseId).filter((g) => m.groupId === null || g.id === m.groupId)
    .flatMap((g) => where(db.enrollments, "groupId", g.id)).filter((e) => e.status !== "withdrawn");
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// ---------------------------------------------------------------- learning overview

export interface ClassOccurrence {
  date: string;
  start: string;
  end: string;
  groupId: string;
  course: string;
  group: string;
  room: string;
  instructor: string;
}

/** Classes on the timetable from `from` for `days` days, optionally only some groups. */
export function upcomingClasses(db: Db, from: string, days: number, groupIds?: string[], limit = 6): ClassOccurrence[] {
  const out: ClassOccurrence[] = [];
  for (let k = 0; k < days && out.length < limit; k++) {
    const d = addDays(from, k);
    const dow = fromISO(d).getDay();
    const todays = db.groups
      .filter((g) => g.startDate <= d && g.endDate >= d && (!groupIds || groupIds.includes(g.id)))
      .flatMap((g) => g.schedule.filter((s) => s.day === dow).map((s) => ({ g, s })))
      .sort((a, b) => a.s.start.localeCompare(b.s.start));
    for (const { g, s } of todays) {
      out.push({
        date: d, start: s.start, end: s.end, groupId: g.id,
        course: byId(db.courses, g.courseId)?.name ?? "",
        group: g.name, room: g.room,
        instructor: byId(db.instructors, g.instructorId ?? byId(db.courses, g.courseId)?.instructorId)?.name ?? "",
      });
    }
  }
  return out.slice(0, limit);
}

/** Share of attendance marks that were present or late since a date (null if none). */
export function attendanceRateSince(db: Db, since: string): number | null {
  let ok = 0, all = 0;
  for (const s of db.sessions) {
    if (s.date < since) continue;
    for (const m of Object.values(s.marks)) {
      all++;
      if (m !== "absent") ok++;
    }
  }
  return all ? (ok / all) * 100 : null;
}

/** Answers handed in that haven't been graded yet. */
export function answersToGrade(db: Db): number {
  return db.submissions.filter((s) => !s.gradedAt).length;
}

// ---------------------------------------------------------------- instructor tools

export interface TeacherStudent {
  student: Student;
  enrollments: Enrollment[];
  /** Attendance in the instructor's groups. */
  attendance: ReturnType<typeof attendanceFor>;
  handedIn: number;
  assignments: number;
  /** Average of graded assignments and tests, as a percentage. */
  average: number | null;
}

/** The students in an instructor's groups, with how they're doing there. */
export function teacherStudents(db: Db, instructorId: string): TeacherStudent[] {
  const byStudent = new Map<string, Enrollment[]>();
  for (const g of instructorGroups(db, instructorId)) {
    for (const e of where(db.enrollments, "groupId", g.id)) {
      if (e.status === "withdrawn") continue;
      const list = byStudent.get(e.studentId);
      if (list) list.push(e);
      else byStudent.set(e.studentId, [e]);
    }
  }
  const out: TeacherStudent[] = [];
  for (const [sid, ens] of byStudent) {
    const student = byId(db.students, sid);
    if (!student) continue;
    let present = 0, late = 0, absent = 0;
    for (const e of ens) {
      const a = attendanceFor(db, sid, e.groupId);
      present += a.present; late += a.late; absent += a.absent;
    }
    const total = present + late + absent;
    const mats = [...new Map(ens.flatMap((e) => materialsForGroup(db, e.groupId)).map((m) => [m.id, m])).values()];
    const assignments = mats.filter((m) => m.kind === "assignment");
    const subs = where(db.submissions, "studentId", sid);
    const handedIn = assignments.filter((m) => subs.some((s) => s.materialId === m.id)).length;
    const scored = mats.filter((m) => m.kind !== "material" && m.maxScore)
      .map((m) => ({ m, s: subs.find((s) => s.materialId === m.id) }))
      .filter((x) => x.s?.score !== undefined);
    const average = scored.length ? scored.reduce((n, x) => n + (x.s!.score! / x.m.maxScore!) * 100, 0) / scored.length : null;
    out.push({ student, enrollments: ens, attendance: { present, late, absent, total, rate: total ? ((present + late) / total) * 100 : null },
      handedIn, assignments: assignments.length, average });
  }
  return out.sort((a, b) => a.student.name.localeCompare(b.student.name));
}

/** The figures for a student's monthly report, from the instructor's groups. */
export function monthSummary(db: Db, studentId: string, month: string, groupIds: string[], asOf = today()): ReportSummary {
  const ens = where(db.enrollments, "studentId", studentId).filter((e) => groupIds.includes(e.groupId));
  const groups = ens.map((e) => e.groupId);
  const attendance = { present: 0, late: 0, absent: 0 };
  for (const s of groups.flatMap((g) => where(db.sessions, "groupId", g))) {
    if (monthKey(s.date) !== month) continue;
    const m = s.marks[studentId];
    if (m) attendance[m]++;
  }
  const mats = [...new Map(groups.flatMap((g) => materialsForGroup(db, g)).map((m) => [m.id, m])).values()];
  const course = (m: Material) => byId(db.courses, m.courseId)?.name ?? "";
  const when = (m: Material) => m.dueDate ?? m.createdAt.slice(0, 10);
  const sub = (m: Material) => where(db.submissions, "studentId", studentId).find((s) => s.materialId === m.id);
  const inMonth = mats.filter((m) => monthKey(when(m)) === month).sort((a, b) => when(a).localeCompare(when(b)));
  const assignments: ReportSummary["assignments"] = [];
  for (const m of inMonth.filter((x) => x.kind === "assignment")) {
    const s = sub(m);
    const status = s?.gradedAt ? "graded" : s ? "handed" : "missing";
    // An assignment not yet due and not handed in isn't missing yet.
    if (!s && m.dueDate && m.dueDate >= asOf) continue;
    assignments.push({ title: m.title, course: course(m), due: m.dueDate, score: s?.score ?? null, max: m.maxScore ?? 0, status });
  }
  const tests = inMonth.filter((x) => x.kind === "test")
    .map((m) => ({ title: m.title, course: course(m), date: m.dueDate, score: sub(m)?.score ?? null, max: m.maxScore ?? 0 }));
  return { attendance, assignments, tests };
}

/** Overall percentage across scored work in a summary (null if nothing scored). */
export function summaryAverage(s: ReportSummary): number | null {
  const all = [...s.assignments, ...s.tests].filter((x) => x.score !== null && x.max > 0);
  return all.length ? all.reduce((n, x) => n + (x.score! / x.max) * 100, 0) / all.length : null;
}

/** The local month (YYYY-MM) a time falls in. */
export function monthOfTime(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Minutes worked in a shift (an open shift counts up to now). */
export function shiftMinutes(s: Shift, now = Date.now()): number {
  const end = s.end ? Date.parse(s.end) : now;
  return Math.max(0, Math.round((end - Date.parse(s.start)) / 60000));
}

/** An instructor's shifts in a month, newest first, and the minutes worked. */
export function monthShifts(db: Db, instructorId: string, month: string, now = Date.now()) {
  const shifts = db.shifts.filter((s) => s.instructorId === instructorId && monthOfTime(s.start) === month)
    .sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
  return { shifts, minutes: shifts.reduce((n, s) => n + shiftMinutes(s, now), 0) };
}

export function openShift(db: Db, instructorId: string): Shift | undefined {
  return db.shifts.find((s) => s.instructorId === instructorId && s.end === null);
}

/** "3 h 20 min" style. */
export function hoursText(min: number, t: (s: string, v?: Record<string, string | number>) => string): string {
  const h = Math.floor(min / 60), m = min % 60;
  return h ? (m ? t("{h} h {m} min", { h, m }) : t("{h} h", { h })) : t("{m} min", { m });
}

/** A student's assignments they can open and haven't handed in, soonest due first. */
export function assignmentsToDo(db: Db, studentId: string) {
  const mine = where(db.submissions, "studentId", studentId);
  return where(db.enrollments, "studentId", studentId)
    .filter((e) => e.status !== "withdrawn" && materialAccess(db, e).open)
    .flatMap((e) => materialsForGroup(db, e.groupId).filter((m) => m.kind === "assignment").map((m) => ({ m, enrollment: e })))
    .filter(({ m }) => !mine.some((s) => s.materialId === m.id))
    .sort((a, b) => (a.m.dueDate ?? "9999").localeCompare(b.m.dueDate ?? "9999"));
}
