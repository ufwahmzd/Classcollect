// Data model. Every record belongs to one training center; ids are strings so a
// database backend (e.g. Supabase/Postgres UUIDs) can replace the demo store.

export type Lang = "en" | "ar";
export type Role = "owner" | "admin" | "accountant" | "receptionist";
export type PlanId = "free" | "starter" | "growth" | "pro";

export interface Center {
  name: string;
  address: string;
  phone: string;
  /** Set by ClassCollect when a subscription payment is approved. */
  plan: PlanId;
  /** Last day the paid plan covers (YYYY-MM-DD). After it, the center is on Free. */
  paidUntil?: string;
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
  /** WhatsApp reminder messages; missing = the defaults in src/lib/reminders.ts. */
  reminderTemplates?: Partial<Record<ReminderKind, string>>;
  /** When an owner or admin last downloaded a full backup. */
  lastBackupAt?: string;
}

export type ReminderKind = "due" | "overdue" | "class";

/** A WhatsApp reminder a staff member sent, so nobody sends it twice. */
export interface Reminder {
  id: string;
  studentId: string;
  kind: ReminderKind;
  /** The installment, or "groupId|date" for a class. */
  refId: string;
  /** When it was sent (ISO time). */
  at: string;
  /** Who sent it (staff name). */
  by: string;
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
  /** Zoom meeting link for the group's online classes (shown to students only while a class is live). */
  meetingUrl?: string;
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

/** An instructor's QR check-in for one group's class, as their screen shows it. */
export interface QrState {
  id: string;
  groupId: string;
  date: string;
  sessionId: string;
  /** Minutes after opening when check-ins count as late; 0 = never late. */
  lateAfter: number;
  /** Location check: how close (metres) students must be to where the QR was opened; null = off. */
  radius: number | null;
  /** Check-ins refused because the student was too far away. */
  farTries: number;
  openedAt: string;
  closed: boolean;
  /** The 6-digit code to show now (null once closed). */
  code: string | null;
  /** When the code changes, and the server's clock, both in ms. */
  changesAt: number;
  now: number;
  marks: Record<string, AttendanceMark>;
}

export type CheckInResult =
  | { ok: true; already: boolean; mark: "present" | "late"; groupId: string; date: string }
  | { ok: false; reason: "wrong" | "slow_down" | "not_open" | "need_location" | "rough_location" }
  | { ok: false; reason: "too_far"; distance: number };

/** A live online class (video) for one group, as the app sees it. */
export interface LiveClass {
  id: string;
  groupId: string;
  date: string;
  startedAt: string; // ISO time
  on: boolean;
  /** Students marked present or late so far. */
  joined: number;
  /** Students only: whether they may come in (paid rule, like course material). */
  open?: boolean;
  /** The group's Zoom link: for its instructor, and for students who may come in. */
  url?: string;
}

/** Joining a live class: the group's Zoom link (and the student's attendance mark), or why not. */
export type LiveJoin =
  | { ok: true; url: string; mark: AttendanceMark | null; live: LiveClass }
  | { ok: false; reason: "not_live" | "locked" };

/** A point from the phone's location, with how precise it is in metres. */
export interface Spot {
  lat: number;
  lng: number;
  acc: number;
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
  /** A test has no hand-in: the instructor enters each student's score. */
  kind: "material" | "assignment" | "test";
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

/** An instructor's time at work, stamped by the server when they clock in and out. */
export interface Shift {
  id: string;
  instructorId: string;
  start: string; // ISO time
  end: string | null; // null while clocked in
  note?: string;
}

/** The figures a monthly report shows, as the instructor reviewed them. */
export interface ReportSummary {
  attendance: { present: number; late: number; absent: number };
  assignments: { title: string; course: string; due?: string; score: number | null; max: number; status: "graded" | "handed" | "missing" }[];
  tests: { title: string; course: string; date?: string; score: number | null; max: number }[];
}

/** An instructor's monthly report on one student. */
export interface StudentReport {
  id: string;
  studentId: string;
  instructorId: string;
  month: string; // YYYY-MM
  comment: string;
  /** Shared with the student in their portal. */
  published: boolean;
  summary: ReportSummary;
  createdAt: string;
  updatedAt: string;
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
  shifts: Shift[];
  reports: StudentReport[];
  reminders: Reminder[];
}

export type User =
  | { kind: "staff"; staffId: string }
  | { kind: "student"; studentId: string }
  | { kind: "instructor"; instructorId: string }
  /** Someone who runs ClassCollect itself and has no center of their own. */
  | { kind: "platform" };

// ---------------------------------------------------------------- subscriptions
// A center pays ClassCollect for a plan by InstaPay; a ClassCollect admin
// checks the transfer arrived and approves it.

export type PaidPlan = Exclude<PlanId, "free">;

export interface SubscriptionRequest {
  id: string;
  centerId?: string;
  /** Only in the admin's list. */
  centerName?: string;
  plan: PaidPlan;
  months: number;
  amount: number;
  reference: string;
  senderName: string;
  paidAt: string; // YYYY-MM-DD
  createdAt: string; // ISO time
  status: "pending" | "approved" | "rejected";
  /** Why it was rejected. */
  note?: string;
  reviewedAt?: string;
  /** The days it paid for, once approved. */
  periodFrom?: string;
  periodTo?: string;
}

/** What a center's owners and admins see about paying ClassCollect. */
export interface Billing {
  /** ClassCollect's InstaPay account; missing while it isn't set up. */
  instapay?: InstaPaySettings;
  requests: SubscriptionRequest[];
}

export interface PlatformCenter {
  id: string;
  name: string;
  phone?: string;
  plan: PlanId;
  paidUntil?: string;
  createdAt: string;
  activeStudents: number;
  owners: { name: string; email: string }[];
  /** The WhatsApp assistant, once it was ever connected. */
  whatsapp?: { phoneId?: string; phone: string; limit: number; enabled: boolean; conversations: number; costUsd: number };
}

/** What a ClassCollect admin sees. */
export interface Platform {
  settings: { instapay: InstaPaySettings };
  centers: PlatformCenter[];
  requests: SubscriptionRequest[];
}

// ---- WhatsApp assistant (see supabase/functions/whatsapp)

/** What the assistant may say. It answers from this text and nothing else. */
export interface WaInfo { courses: string; place: string; rules: string }

export type WaKind = "text" | "image" | "audio" | "video" | "document" | "sticker" | "location" | "contacts" | "other";
export type WaAuthor = "student" | "bot" | "staff";

export interface WaMessage {
  id: number;
  author: WaAuthor;
  kind: WaKind;
  body: string;
  /** There is a photo, voice note or file to open. */
  media?: boolean;
  status: "" | "sent" | "delivered" | "read" | "failed";
  error?: string;
  /** The staff member who wrote it. */
  by?: string;
  at: string;
}

export interface WaChat {
  id: string;
  name: string;
  /** Digits with the country code; missing when the person hides their number. */
  phone?: string;
  /** Who answers: the assistant, or a person. */
  mode: "bot" | "staff";
  unread: number;
  at: string;
  /** WhatsApp lets the center reply for 24 hours after this. */
  lastInAt?: string;
  last?: { author: WaAuthor; kind: WaKind; body: string; status: WaMessage["status"] };
}

/** Something for reception to do: confirm a booking, or answer a chat the assistant handed over. */
export interface WaLead {
  id: string;
  chatId: string;
  kind: "booking" | "staff";
  name: string;
  phone: string;
  course: string;
  slot: string;
  note: string;
  done: boolean;
  doneBy?: string;
  /** The WhatsApp notice to reception: "" = none was sent. */
  notice: "" | "sent" | "failed";
  at: string;
}

export interface WaState {
  settings: { connected: boolean; phone: string; enabled: boolean; info: WaInfo; alertPhone: string; limit: number };
  /** This calendar month. */
  month: { conversations: number; bookings: number; handed: number };
  chats: WaChat[];
  leads: WaLead[];
}

export interface WaCheck { name: string; ok: boolean; detail?: string }
