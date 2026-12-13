// Data model. Every record belongs to one training center; ids are strings so a
// database backend (e.g. Supabase/Postgres UUIDs) can replace the demo store.

export type Lang = "en" | "ar";
export type Role = "owner" | "admin" | "accountant" | "receptionist";
export type PlanId = "free" | "starter" | "growth";

export interface Center {
  name: string;
  address: string;
  phone: string;
  plan: PlanId;
  defaultLang: Lang;
  receiptFooter: string;
  nextReceiptNo: number;
}

export interface Staff {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: "active" | "invited";
}

export interface Instructor {
  id: string;
  name: string;
  phone: string;
  email: string;
  commissionType: "fixed" | "percent"; // fixed = EGP per enrolled student
  commissionValue: number;
  paidOut: number;
}

export interface Course {
  id: string;
  name: string;
  description: string;
  price: number;
  durationWeeks: number;
  instructorId: string | null;
}

/** 0 = Sunday … 6 = Saturday; times are "HH:MM" (24h). */
export interface ClassSlot {
  day: number;
  start: string;
  end: string;
}

export interface Group {
  id: string;
  courseId: string;
  name: string;
  instructorId: string | null;
  room: string;
  capacity: number;
  startDate: string; // YYYY-MM-DD
  endDate: string;
  schedule: ClassSlot[];
}

export type StudentStatus = "active" | "inactive";
export type PortalStatus = "none" | "invited" | "active";

export interface Student {
  id: string;
  name: string;
  phone: string;
  email: string;
  status: StudentStatus;
  registeredAt: string;
  notes: string;
  portal: PortalStatus;
  /** Hash of the student's portal password, set when they create their account. */
  portalPassword?: string;
}

export interface Enrollment {
  id: string;
  studentId: string;
  groupId: string;
  agreedPrice: number;
  enrolledAt: string;
  status: "active" | "completed" | "withdrawn";
}

export interface Installment {
  id: string;
  enrollmentId: string;
  dueDate: string;
  amount: number;
}

export type PaymentMethod = "cash" | "card" | "transfer" | "wallet";

export interface Payment {
  id: string;
  receiptNo: number;
  enrollmentId: string;
  amount: number;
  date: string;
  method: PaymentMethod;
  notes: string;
}

export type AttendanceMark = "present" | "late" | "absent";

export interface Session {
  id: string;
  groupId: string;
  date: string;
  marks: Record<string, AttendanceMark>; // studentId -> mark
}

export interface Expense {
  id: string;
  date: string;
  category: "rent" | "salaries" | "utilities" | "marketing" | "supplies" | "other";
  amount: number;
  description: string;
}

export interface Db {
  version: number;
  center: Center;
  staff: Staff[];
  instructors: Instructor[];
  courses: Course[];
  groups: Group[];
  students: Student[];
  enrollments: Enrollment[];
  installments: Installment[];
  payments: Payment[];
  sessions: Session[];
  expenses: Expense[];
}

export type User =
  | { kind: "staff"; staffId: string }
  | { kind: "student"; studentId: string };
