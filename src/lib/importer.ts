// Importing students from an Excel or CSV file: read the rows, match the
// columns, check every row, then build the records to add. Nothing is saved
// here; the Import screen shows the result and applies it in one change.

import type { Course, Db, Enrollment, Group, Payment, Student } from "./types";
import { addMonths, toISO, today } from "./dates";
import { newId, round2, studentLimit, activeStudents } from "./logic";

export type Cell = string | number | boolean | Date | null | undefined;

export const FIELDS = ["name", "phone", "email", "registeredAt", "status", "notes", "course", "group", "price", "paid"] as const;
export type Field = (typeof FIELDS)[number];
export const REQUIRED: Field[] = ["name", "phone"];

/** Column headings people use, in English and Arabic (lower case). */
const HEADINGS: Record<Field, string[]> = {
  name: ["name", "student", "student name", "full name", "الاسم", "اسم الطالب", "الطالب", "الاسم بالكامل"],
  phone: ["phone", "mobile", "phone number", "mobile number", "tel", "telephone", "whatsapp", "الهاتف", "التليفون", "تليفون", "رقم الهاتف", "الموبايل", "موبايل", "رقم الموبايل", "واتساب", "الجوال"],
  email: ["email", "e-mail", "mail", "email address", "البريد", "البريد الإلكتروني", "البريد الالكتروني", "الإيميل", "الايميل", "ايميل"],
  registeredAt: ["registered", "registered at", "registration date", "registration", "joined", "date", "تاريخ التسجيل", "التاريخ", "تاريخ الالتحاق"],
  status: ["status", "state", "الحالة"],
  notes: ["notes", "note", "comments", "comment", "ملاحظات", "ملاحظة"],
  course: ["course", "course name", "الكورس", "الدورة", "اسم الكورس", "اسم الدورة", "كورس", "المادة"],
  group: ["group", "group name", "class", "المجموعة", "مجموعة", "الجروب", "اسم المجموعة"],
  price: ["price", "agreed price", "fee", "fees", "course price", "total", "السعر", "الرسوم", "المصاريف", "سعر الكورس", "المبلغ المتفق عليه"],
  paid: ["paid", "paid so far", "amount paid", "paid amount", "المدفوع", "مدفوع", "المبلغ المدفوع"],
};

const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_*]+/g, " ").replace(/[أإآ]/g, "ا").replace(/ة$/, "ه");

/** Which column (index) holds each field, guessed from the header row. */
export function guessColumns(header: Cell[]): Partial<Record<Field, number>> {
  const heads = header.map((h) => norm(String(h ?? "")));
  const out: Partial<Record<Field, number>> = {};
  const taken = new Set<number>();
  // Exact matches first, then headings that contain a known word.
  for (const exact of [true, false]) {
    for (const f of FIELDS) {
      if (out[f] !== undefined) continue;
      const words = HEADINGS[f].map(norm);
      const i = heads.findIndex((h, i) => !taken.has(i) && h !== "" && (exact ? words.includes(h) : words.some((w) => w.length > 3 && h.includes(w))));
      if (i >= 0) { out[f] = i; taken.add(i); }
    }
  }
  return out;
}

/** Read a CSV file: comma, semicolon or tab separated, quotes allowed. */
export function parseCsv(text: string): string[][] {
  text = text.replace(/^﻿/, "");
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const sep = [",", ";", "\t"].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"' && cell === "") q = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** Arabic-Indic digits → 0-9. */
const latinDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));

const text = (v: Cell) => (v instanceof Date ? toISO(v) : v === null || v === undefined ? "" : String(v)).trim();

/** A phone number as people type it; Excel drops the leading 0 of 01xxxxxxxxx. */
export function cleanPhone(v: Cell): string {
  let s = latinDigits(typeof v === "number" ? String(Math.round(v)) : text(v)).replace(/[\s\-().]/g, "");
  if (/^1\d{9}$/.test(s)) s = "0" + s;
  return s;
}
/** The digits used to spot the same student twice (+20 1… = 01…). */
export function phoneKey(p: string): string {
  let d = latinDigits(p).replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("20") && d.length === 12) d = "0" + d.slice(2);
  if (/^1\d{9}$/.test(d)) d = "0" + d;
  return d;
}

function parseDate(v: Cell): string | null {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : toISO(new Date(v.getFullYear(), v.getMonth(), v.getDate()));
  if (typeof v === "number") {
    // An Excel date number (days since 30 Dec 1899).
    if (v < 20000 || v > 80000) return null;
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const s = latinDigits(text(v));
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  let y: number, mo: number, da: number;
  if (m) { y = +m[1]; mo = +m[2]; da = +m[3]; }
  else if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/))) { da = +m[1]; mo = +m[2]; y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; }
  else return null;
  const d = new Date(Date.UTC(y, mo - 1, da));
  if (d.getUTCFullYear() !== y || d.getUTCMonth() !== mo - 1 || y < 1990 || y > 2100) return null;
  return d.toISOString().slice(0, 10);
}

function parseAmount(v: Cell): number | null {
  if (typeof v === "number") return v;
  const s = latinDigits(text(v)).replace(/[,\s]|EGP|LE|ج\.?م\.?|جنيه/gi, "").replace(/٫/g, ".");
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function parseStatus(v: Cell): "active" | "inactive" | null {
  const s = norm(text(v));
  if (s === "" || ["active", "نشط", "فعال", "yes", "1"].includes(s)) return "active";
  if (["inactive", "غير نشط", "متوقف", "no", "0", "stopped"].includes(s)) return "inactive";
  return null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A problem with a row; msg is English, with {words} filled from vars. */
export interface Problem { msg: string; vars?: Record<string, string | number> }

export interface RowResult {
  line: number; // the row number in the file (1 = header)
  name: string;
  phone: string;
  problems: Problem[];
  /** What happens to this row, e.g. "new" or "existing". */
  student: "new" | "existing" | "repeat" | null;
  enroll: string | null; // "Course — Group"
  paid: number;
  skippedEnrollment?: boolean;
}

export interface ImportPlan {
  rows: RowResult[];
  students: Student[];
  courses: Course[];
  groups: Group[];
  enrollments: Enrollment[];
  payments: Omit<Payment, "receiptNo">[];
  /** Rows with problems are left out; this says how many. */
  bad: number;
  /** Set when the plan's student limit would be passed. */
  overLimit: { limit: number; after: number } | null;
}

export interface ImportOptions {
  createMissing: boolean;
}

/** Check every row and work out what to add. */
export function planImport(db: Db, rows: Cell[][], cols: Partial<Record<Field, number>>, opts: ImportOptions): ImportPlan {
  const at = (r: Cell[], f: Field): Cell => (cols[f] === undefined ? undefined : r[cols[f]!]);
  const plan: ImportPlan = { rows: [], students: [], courses: [], groups: [], enrollments: [], payments: [], bad: 0, overLimit: null };
  const byPhone = new Map<string, { id: string; existing: boolean }>();
  for (const s of db.students) { const k = phoneKey(s.phone); if (k && !byPhone.has(k)) byPhone.set(k, { id: s.id, existing: true }); }
  const courses = [...db.courses];
  const groups = [...db.groups];
  const enrolled = new Set(db.enrollments.filter((e) => e.status !== "withdrawn").map((e) => `${e.studentId}|${e.groupId}`));
  const now = today();

  rows.forEach((r, i) => {
    const line = i + 2;
    if (r.every((c) => text(c) === "")) return;
    const problems: Problem[] = [];
    const name = text(at(r, "name")).replace(/\s+/g, " ").slice(0, 200);
    const phone = cleanPhone(at(r, "phone")).slice(0, 40);
    const email = text(at(r, "email")).toLowerCase();
    if (!name) problems.push({ msg: "Name is missing" });
    if (!phone) problems.push({ msg: "Phone is missing" });
    else if (!/^\+?\d{7,15}$/.test(phone)) problems.push({ msg: "Phone number doesn't look right" });
    if (email && (!EMAIL.test(email) || email.length > 254)) problems.push({ msg: "Email doesn't look right" });
    const dateCell = at(r, "registeredAt");
    const registeredAt = text(dateCell) === "" ? now : parseDate(dateCell);
    if (!registeredAt) problems.push({ msg: "Date isn't a real date (use day/month/year)" });
    else if (registeredAt > now) problems.push({ msg: "Date is in the future" });
    const status = parseStatus(at(r, "status"));
    if (!status) problems.push({ msg: "Status should be active or inactive" });
    const notes = text(at(r, "notes")).slice(0, 5000);

    // Enrollment, when the row names a course.
    const courseName = text(at(r, "course")).replace(/\s+/g, " ").slice(0, 200);
    const groupName = text(at(r, "group")).replace(/\s+/g, " ").slice(0, 200);
    const price = parseAmount(at(r, "price"));
    const paid = parseAmount(at(r, "paid"));
    let course: Course | undefined, group: Group | undefined;
    if (!courseName && groupName) problems.push({ msg: "Group is filled in but course is empty" });
    if (courseName) {
      course = courses.find((c) => norm(c.name) === norm(courseName));
      if (!course && !opts.createMissing) problems.push({ msg: "No course called \"{c}\"", vars: { c: courseName } });
      const inCourse = course ? groups.filter((g) => g.courseId === course!.id) : [];
      if (groupName) group = inCourse.find((g) => norm(g.name) === norm(groupName));
      else if (inCourse.length === 1) group = inCourse[0];
      if (course && !group && !opts.createMissing) problems.push(groupName ? { msg: "No group called \"{g}\" in {c}", vars: { g: groupName, c: course.name } } : { msg: "Choose a group: {c} has {n} groups", vars: { c: course.name, n: inCourse.length } });
    }
    if (price !== null && (Number.isNaN(price) || price < 0 || price > 10000000)) problems.push({ msg: "Price isn't a number" });
    if (paid !== null && (Number.isNaN(paid) || paid < 0 || paid > 10000000)) problems.push({ msg: "Paid isn't a number" });
    if (!courseName && paid) problems.push({ msg: "Paid is filled in but course is empty" });

    const res: RowResult = { line, name, phone, problems, student: null, enroll: courseName ? `${courseName} — ${groupName || group?.name || "Group 1"}` : null, paid: 0 };
    plan.rows.push(res);
    if (problems.length) { plan.bad++; return; }

    const agreed = round2(price ?? course?.price ?? 0);
    if (courseName && paid && paid > agreed + 0.005) {
      res.problems.push({ msg: "Paid is more than the price" }); plan.bad++;
      return;
    }
    // Create the course and group now that the row is good.
    if (courseName && !course) {
      course = { id: newId("crs"), name: courseName, description: "", price: agreed, durationWeeks: 0, instructorId: null };
      courses.push(course); plan.courses.push(course);
    }
    if (course && !group) {
      group = { id: newId("grp"), courseId: course.id, name: groupName || "Group 1", instructorId: course.instructorId, room: "", capacity: 30, startDate: now, endDate: addMonths(now, 3), schedule: [] };
      groups.push(group); plan.groups.push(group);
    }

    const key = phoneKey(phone);
    let who = byPhone.get(key);
    if (who) res.student = who.existing ? "existing" : "repeat";
    else {
      const s: Student = { id: newId("stu"), name, phone, email, status: status!, registeredAt: registeredAt!, notes, portal: "none" };
      plan.students.push(s);
      who = { id: s.id, existing: false };
      byPhone.set(key, who);
      res.student = "new";
    }
    if (course && group) {
      res.enroll = `${course.name} — ${group.name}`;
      if (enrolled.has(`${who.id}|${group.id}`)) { res.skippedEnrollment = true; return; }
      enrolled.add(`${who.id}|${group.id}`);
      if (group.capacity < 10000 && plan.groups.includes(group)) group.capacity = Math.max(group.capacity, plan.enrollments.filter((e) => e.groupId === group!.id).length + 1);
      const e: Enrollment = { id: newId("enr"), studentId: who.id, groupId: group.id, agreedPrice: agreed, enrolledAt: registeredAt!, status: "active" };
      plan.enrollments.push(e);
      if (paid && paid > 0) {
        plan.payments.push({ id: newId("pay"), enrollmentId: e.id, amount: round2(paid), date: registeredAt!, method: "cash", notes: "Opening balance (imported)" });
        res.paid = round2(paid);
      }
    }
  });

  const after = activeStudents(db) + plan.students.filter((s) => s.status === "active").length;
  const limit = studentLimit(db);
  if (plan.students.some((s) => s.status === "active") && after > limit) plan.overLimit = { limit, after };
  return plan;
}

/** Add what planImport worked out. Call inside mutate(). */
export function applyImport(d: Db, plan: ImportPlan) {
  d.courses.push(...plan.courses);
  d.groups.push(...plan.groups);
  d.students.push(...plan.students);
  d.enrollments.push(...plan.enrollments);
  for (const p of plan.payments) d.payments.push({ ...p, receiptNo: d.center.nextReceiptNo++ });
}

/** The columns of the template file, in order. */
export const TEMPLATE_HEADER: Record<"en" | "ar", string[]> = {
  en: ["Name", "Phone", "Email", "Registration date", "Status", "Notes", "Course", "Group", "Price", "Paid"],
  ar: ["الاسم", "الهاتف", "البريد الإلكتروني", "تاريخ التسجيل", "الحالة", "ملاحظات", "الكورس", "المجموعة", "السعر", "المدفوع"],
};
