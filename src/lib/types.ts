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
  /** How students pay online. Missing or disabled = no "Pay with InstaPay". */
  instapay?: InstaPaySettings;
  /**
   * When a student may open a course's material:
   *   paid     after a first payment, paused while an installment is overdue (default)
   *   paid-up  only once the course is fully paid
   */
  materialsAccess?: "paid" | "paid-up";
}

export interface InstaPaySettings {
  enabled: boolean;
  /** InstaPay payment address (IPA), e.g. nilebridge@instapay. */
  address: string;
  /** Name the student sees when sending, so they can check it's the center. */
  accountName: string;
  /** Mobile number linked to InstaPay (optional). */
  phone: string;
  /** Optional InstaPay payment link (https://ipn.eg/...). */
  link: string;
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
  /** Account to upload course material. Missing = "none". */
  portal?: PortalStatus;
  /** Demo only: hash of the instructor's password. */
  portalPassword?: string;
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

export type PaymentMethod = "cash" | "card" | "transfer" | "wallet" | "instapay";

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

/**
 * A student's report that they paid by InstaPay. Staff check the transfer
 * arrived, then approve it (which records a real payment) or reject it.
 */
export interface PaymentRequest {
  id: string;
  studentId: string;
  enrollmentId: string;
  amount: number;
  /** InstaPay transaction reference from the student's receipt. */
  reference: string;
  senderName: string;
  paidAt: string; // YYYY-MM-DD
  createdAt: string; // ISO time
  status: "pending" | "approved" | "rejected";
  reviewedAt?: string;
  /** The payment created on approval. */
  paymentId?: string;
  /** Why it was rejected, shown to the student. */
  note?: string;
}

/** A file kept in storage. `path` is where it lives; the rest is for display. */
export interface FileRef {
  path: string;
  name: string;
  size: number;
  type: string;
}

/**
 * Course material or an assignment, posted by the course's instructor for the
 * whole course (groupId null) or one of its groups.
 */
export interface Material {
  id: string;
  courseId: string;
  groupId: string | null;
  kind: "material" | "assignment";
  title: string;
  body: string;
  /** Optional web link (video, slides, …). */
  link: string;
  files: FileRef[];
  /** Assignments only. */
  dueDate?: string;
  maxScore?: number;
  instructorId: string;
  createdAt: string; // ISO time
  updatedAt: string;
}

/** A student's answer to an assignment. */
export interface Submission {
  id: string;
  materialId: string;
  studentId: string;
  files: FileRef[];
  note: string;
  submittedAt: string; // ISO time
  /** Set by the instructor. */
  score?: number;
  feedback?: string;
  gradedAt?: string;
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
  paymentRequests: PaymentRequest[];
  materials: Material[];
  submissions: Submission[];
}

export type User =
  | { kind: "staff"; staffId: string }
  | { kind: "student"; studentId: string }
  | { kind: "instructor"; instructorId: string };
