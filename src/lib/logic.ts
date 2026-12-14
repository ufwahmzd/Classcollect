// Business rules computed from the raw records. Nothing here is stored, so the
// numbers on every screen always agree with each other.

import type { AttendanceMark, Center, Db, Enrollment, Installment, Material, PlanId } from "./types";
import { addDays, addMonths, daysBetween, fromISO, today } from "./dates";

export const round2 = (n: number) => Math.round(n * 100) / 100;

export function paidForEnrollment(db: Db, enrollmentId: string): number {
  return round2(
    db.payments.filter((p) => p.enrollmentId === enrollmentId).reduce((s, p) => s + p.amount, 0),
  );
}

export interface EnrollmentInfo {
  enrollment: Enrollment;
  courseName: string;
  groupName: string;
  paid: number;
  balance: number;
}

export function enrollmentInfo(db: Db, e: Enrollment): EnrollmentInfo {
  const group = db.groups.find((g) => g.id === e.groupId);
  const course = db.courses.find((c) => c.id === group?.courseId);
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
  return db.enrollments
    .filter((e) => e.studentId === studentId)
    .sort((a, b) => b.enrolledAt.localeCompare(a.enrolledAt))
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
  return db.installments
    .filter((i) => i.enrollmentId === enrollmentId)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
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

export function attendanceFor(db: Db, studentId: string, groupId?: string) {
  let present = 0;
  let late = 0;
  let absent = 0;
  for (const s of db.sessions) {
    if (groupId && s.groupId !== groupId) continue;
    const m: AttendanceMark | undefined = s.marks[studentId];
    if (m === "present") present++;
    else if (m === "late") late++;
    else if (m === "absent") absent++;
  }
  const total = present + late + absent;
  return { present, late, absent, total, rate: total ? ((present + late) / total) * 100 : null };
}

export function groupEnrollments(db: Db, groupId: string) {
  return db.enrollments.filter((e) => e.groupId === groupId && e.status !== "withdrawn");
}

export function instructorEarnings(db: Db, instructorId: string) {
  const inst = db.instructors.find((i) => i.id === instructorId);
  if (!inst) return { students: 0, earned: 0, paidOut: 0, owed: 0 };
  const groups = db.groups.filter((g) => g.instructorId === instructorId).map((g) => g.id);
  const enrolls = db.enrollments.filter((e) => groups.includes(e.groupId) && e.status !== "withdrawn");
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
} as const;

/** How many months a subscription payment can cover. */
export const SUB_MONTHS = [1, 3, 6, 12] as const;

/** The plan a center is on today: a paid plan lasts up to and including paidUntil. */
export function effectivePlan(c: Pick<Center, "plan" | "paidUntil">, on = today()): PlanId {
  return c.plan !== "free" && c.paidUntil && c.paidUntil >= on ? c.plan : "free";
}

export function activeStudents(db: Db): number {
  return db.students.filter((s) => s.status === "active").length;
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
  return round2(db.paymentRequests.filter((r) => r.enrollmentId === enrollmentId && r.status === "pending").reduce((s, r) => s + r.amount, 0));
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
  const g = db.groups.find((x) => x.id === groupId);
  if (!g) return [];
  return db.materials
    .filter((m) => m.courseId === g.courseId && (m.groupId === null || m.groupId === groupId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Groups an instructor teaches: their own, plus unassigned groups of their courses. */
export function instructorGroups(db: Db, instructorId: string) {
  return db.groups.filter((g) => g.instructorId === instructorId
    || (g.instructorId === null && db.courses.find((c) => c.id === g.courseId)?.instructorId === instructorId));
}

/** Students currently in the groups a material is meant for. */
export function materialAudience(db: Db, m: Material) {
  const groups = db.groups.filter((g) => g.courseId === m.courseId && (m.groupId === null || g.id === m.groupId)).map((g) => g.id);
  return db.enrollments.filter((e) => groups.includes(e.groupId) && e.status !== "withdrawn");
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
        course: db.courses.find((c) => c.id === g.courseId)?.name ?? "",
        group: g.name, room: g.room,
        instructor: db.instructors.find((i) => i.id === (g.instructorId ?? db.courses.find((c) => c.id === g.courseId)?.instructorId))?.name ?? "",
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

/** A student's assignments they can open and haven't handed in, soonest due first. */
export function assignmentsToDo(db: Db, studentId: string) {
  return db.enrollments
    .filter((e) => e.studentId === studentId && e.status !== "withdrawn" && materialAccess(db, e).open)
    .flatMap((e) => materialsForGroup(db, e.groupId).filter((m) => m.kind === "assignment").map((m) => ({ m, enrollment: e })))
    .filter(({ m }) => !db.submissions.some((s) => s.materialId === m.id && s.studentId === studentId))
    .sort((a, b) => (a.m.dueDate ?? "9999").localeCompare(b.m.dueDate ?? "9999"));
}
