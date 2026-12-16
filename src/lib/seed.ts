// Builds the demo training center. Everything is fictional and generated from a
// fixed random seed, with dates placed relative to today so the demo always
// shows current classes, recent payments and overdue installments.

import type { AttendanceMark, ClassSlot, Course, Db, Enrollment, Expense, Group, Installment, Instructor, Payment, PaymentMethod, PaymentRequest, Material, Submission, Session, Staff, Student, Shift } from "./types";
import { addDays, addMonths, classDates, today } from "./dates";
import { round2 } from "./logic";
import { hashPassword } from "./hash";

export const DB_VERSION = 1;

/** Example Zoom links for the demo's online classes (they aren't real meetings). */
export const DEMO_ZOOM: Record<string, string> = {
  grp_engE: "https://zoom.us/j/81234567890?pwd=demo",
  grp_web3: "https://zoom.us/j/89876543210?pwd=demo",
};

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const slot = (day: number, start: string, end: string): ClassSlot => ({ day, start, end });

export function seedDb(): Db {
  const rand = rng(20261213);
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
  const T = today();

  const instructors: Instructor[] = [
    { id: "ins_karim", name: "Karim Fathy", phone: "01001234501", email: "karim@example.com", commissionType: "percent", commissionValue: 30, paidOut: 9000 },
    { id: "ins_mona", name: "Mona Adel", phone: "01001234502", email: "instructor@classcollect.app", commissionType: "fixed", commissionValue: 400, paidOut: 4000, portal: "active", portalPassword: hashPassword("Demo@Teacher2026") },
    { id: "ins_omar", name: "Omar Hesham", phone: "01001234503", email: "omar@example.com", commissionType: "fixed", commissionValue: 300, paidOut: 2400 },
    { id: "ins_sara", name: "Sara Nabil", phone: "01001234504", email: "sara@example.com", commissionType: "percent", commissionValue: 35, paidOut: 3000 },
    { id: "ins_youssef", name: "Youssef Samir", phone: "01001234505", email: "youssef@example.com", commissionType: "percent", commissionValue: 25, paidOut: 0 },
  ];

  const courses: Course[] = [
    { id: "crs_web", name: "Web Development Bootcamp", description: "HTML, CSS, JavaScript and React from zero to project.", price: 6000, durationWeeks: 12, instructorId: "ins_karim" },
    { id: "crs_eng", name: "General English B1", description: "Intermediate conversation, grammar and writing.", price: 2400, durationWeeks: 10, instructorId: "ins_mona" },
    { id: "crs_icdl", name: "ICDL Computer Skills", description: "Windows, Word, Excel, PowerPoint and internet essentials.", price: 1800, durationWeeks: 8, instructorId: "ins_omar" },
    { id: "crs_design", name: "Graphic Design Essentials", description: "Photoshop, Illustrator and design principles for social media.", price: 4500, durationWeeks: 10, instructorId: "ins_sara" },
    { id: "crs_acc", name: "Accounting Basics", description: "Double-entry bookkeeping, journals, ledgers and financial statements.", price: 3000, durationWeeks: 8, instructorId: "ins_youssef" },
  ];

  const g = (id: string, courseId: string, name: string, instructorId: string, room: string, capacity: number, startOff: number, endOff: number, schedule: ClassSlot[]): Group =>
    ({ id, courseId, name, instructorId, room, capacity, startDate: addDays(T, startOff), endDate: addDays(T, endOff), schedule });

  const groups: Group[] = [
    g("grp_web2", "crs_web", "Web Dev Cohort 2", "ins_karim", "Lab 2", 18, -150, -66, [slot(1, "19:00", "22:00"), slot(4, "19:00", "22:00")]),
    g("grp_web3", "crs_web", "Web Dev Cohort 3", "ins_karim", "Lab 2", 18, -50, 34, [slot(1, "19:00", "22:00"), slot(4, "19:00", "22:00")]),
    g("grp_engS", "crs_eng", "GE-B1 Summer", "ins_mona", "Room 1", 16, -170, -100, [slot(6, "10:00", "12:00"), slot(1, "10:00", "12:00")]),
    g("grp_engM", "crs_eng", "GE-B1 Morning", "ins_mona", "Room 1", 16, -40, 30, [slot(0, "10:00", "12:00"), slot(2, "10:00", "12:00")]),
    g("grp_engE", "crs_eng", "GE-B1 Evening", "ins_mona", "Room 2", 16, -42, 27, [slot(1, "18:00", "20:00"), slot(3, "18:00", "20:00")]),
    g("grp_icdlA", "crs_icdl", "ICDL Group A", "ins_omar", "Lab 1", 20, -33, 23, [slot(0, "16:00", "18:00"), slot(2, "16:00", "18:00")]),
    g("grp_icdlB", "crs_icdl", "ICDL Group B", "ins_mona", "Lab 1", 20, -3, 53, [slot(6, "12:00", "14:00"), slot(3, "12:00", "14:00")]),
    g("grp_design", "crs_design", "Design Studio 1", "ins_sara", "Studio", 12, -30, 40, [slot(6, "17:00", "20:00"), slot(1, "17:00", "20:00")]),
    g("grp_acc", "crs_acc", "Accounting Evening", "ins_youssef", "Room 3", 20, -20, 36, [slot(2, "18:00", "20:00"), slot(4, "18:00", "20:00")]),
  ];
  for (const x of groups) if (x.id in DEMO_ZOOM) x.meetingUrl = DEMO_ZOOM[x.id];

  const first = ["Ahmed", "Mohamed", "Omar", "Youssef", "Hassan", "Ali", "Karim", "Mostafa", "Amr", "Hazem", "Seif", "Fady", "Adham", "Sherif", "Tarek",
    "Nour", "Hana", "Salma", "Mariam", "Aya", "Farida", "Habiba", "Laila", "Jana", "Mai", "Nada", "Rana", "Yasmin", "Lina", "Malak", "Reem", "Dalia", "Heba", "Sara"];
  const last = ["Mansour", "Gaber", "Zaki", "Lotfy", "Shawky", "Helmy", "Hamdy", "Kamel", "Fawzy", "Barakat", "Ragab", "Saeed", "Nasser", "Farouk", "Ezzat", "Salem"];
  const prefixes = ["010", "011", "012", "015"];

  const students: Student[] = [];
  const used = new Set<string>();
  // The student-portal demo account.
  students.push({ id: "stu_dina", name: "Dina Zaki", phone: "01010190056", email: "student@classcollect.app", status: "active", registeredAt: addDays(T, -46), notes: "", portal: "active", portalPassword: hashPassword("Demo@Student2026") });
  used.add("Dina Zaki");
  while (students.length < 38) {
    const name = `${pick(first)} ${pick(last)}`;
    if (used.has(name)) continue;
    used.add(name);
    const n = students.length;
    const email = rand() < 0.8 ? `${name.split(" ")[0].toLowerCase()}${n}@example.com` : "";
    students.push({
      id: `stu_${n}`,
      name,
      phone: pick(prefixes) + String(Math.floor(rand() * 1e8)).padStart(8, "0"),
      email,
      status: rand() < 0.92 ? "active" : "inactive",
      registeredAt: T, // set from first enrollment below
      notes: "",
      portal: email && rand() < 0.15 ? "invited" : "none",
    });
  }

  const enrollments: Enrollment[] = [];
  const installments: Installment[] = [];
  const payments: Payment[] = [];
  const methods: PaymentMethod[] = ["cash", "cash", "cash", "card", "transfer", "wallet"];
  let eN = 0;
  let iN = 0;
  let pN = 0;

  const groupFill = new Map<string, number>();
  const enroll = (student: Student, group: Group, opts: { plan?: number; payRatio?: number } = {}) => {
    if ((groupFill.get(group.id) ?? 0) >= group.capacity) return;
    if (enrollments.some((e) => e.studentId === student.id && e.groupId === group.id)) return;
    groupFill.set(group.id, (groupFill.get(group.id) ?? 0) + 1);
    const course = courses.find((c) => c.id === group.courseId)!;
    const discount = rand() < 0.2 ? 0.9 : 1;
    const price = Math.round((course.price * discount) / 10) * 10;
    const enrolledAt = addDays(group.startDate, -Math.floor(rand() * 10));
    const e: Enrollment = {
      id: `enr_${++eN}`,
      studentId: student.id,
      groupId: group.id,
      agreedPrice: price,
      enrolledAt: enrolledAt > T ? T : enrolledAt,
      status: group.endDate < T ? "completed" : "active",
    };
    enrollments.push(e);

    // Installment plan: 1 to 3 monthly parts, starting on the enrollment date.
    const parts = opts.plan ?? pick([1, 2, 3, 3]);
    const each = round2(price / parts);
    const plan: Installment[] = [];
    for (let k = 0; k < parts; k++) {
      const amount = k === parts - 1 ? round2(price - each * (parts - 1)) : each;
      plan.push({ id: `ins_${++iN}`, enrollmentId: e.id, dueDate: addMonths(e.enrolledAt, k), amount });
    }
    installments.push(...plan);

    // Payments: most students pay due installments; some fall behind.
    const behaviour = opts.payRatio ?? rand();
    for (const inst of plan) {
      if (inst.dueDate > T) break;
      if (behaviour < 0.18) break; // pays nothing more
      if (behaviour < 0.32 && inst !== plan[0]) break; // paid only the first part
      const late = Math.floor(rand() * 6);
      let date = addDays(inst.dueDate, late);
      if (date > T) date = T;
      const partial = behaviour < 0.42 && rand() < 0.5;
      payments.push({
        id: `pay_${++pN}`,
        receiptNo: 0,
        enrollmentId: e.id,
        amount: partial ? round2(Math.round(inst.amount / 2 / 50) * 50) : inst.amount,
        date,
        method: pick(methods),
        notes: inst === plan[0] ? "First payment" : "",
      });
    }
  };

  const dina = students[0];
  enroll(dina, groups.find((x) => x.id === "grp_engE")!, { plan: 3, payRatio: 0.9 });
  enroll(dina, groups.find((x) => x.id === "grp_web3")!, { plan: 3, payRatio: 0.9 });

  for (const s of students.slice(1)) {
    const count = rand() < 0.3 ? 2 : 1;
    for (let k = 0; k < count; k++) enroll(s, pick(groups));
  }

  // Registration date = first enrollment.
  for (const s of students) {
    const mine = enrollments.filter((e) => e.studentId === s.id).map((e) => e.enrolledAt).sort();
    s.registeredAt = mine[0] ?? addDays(T, -Math.floor(rand() * 60));
  }

  // Receipt numbers follow payment order and are never reused.
  payments.sort((a, b) => a.date.localeCompare(b.date));
  payments.forEach((p, i) => (p.receiptNo = i + 1));

  // Attendance for every class held so far.
  const sessions: Session[] = [];
  let sN = 0;
  for (const grp of groups) {
    const until = grp.endDate < T ? grp.endDate : addDays(T, -1);
    const dates = classDates(grp.startDate, until, grp.schedule.map((x) => x.day));
    const members = enrollments.filter((e) => e.groupId === grp.id);
    for (const date of dates) {
      const marks: Record<string, AttendanceMark> = {};
      for (const m of members) {
        if (m.enrolledAt > date) continue;
        const r = rand();
        marks[m.studentId] = r < 0.8 ? "present" : r < 0.88 ? "late" : "absent";
      }
      sessions.push({ id: `ses_${++sN}`, groupId: grp.id, date, marks });
    }
  }

  // Monthly running costs for the past year.
  const expenses: Expense[] = [];
  let xN = 0;
  for (let m = 11; m >= 0; m--) {
    const base = addMonths(T, -m).slice(0, 8);
    const add = (day: string, category: Expense["category"], amount: number, description: string) => {
      const date = base + day;
      if (date <= T) expenses.push({ id: `exp_${++xN}`, date, category, amount, description });
    };
    add("01", "rent", 8000, "Monthly rent");
    add("05", "utilities", 900 + Math.round(rand() * 600), "Electricity, water and internet");
    add("25", "salaries", 6000, "Reception and admin salaries");
    if (rand() < 0.6) add("12", "marketing", 500 + Math.round(rand() * 1500), "Facebook and Instagram ads");
    if (rand() < 0.4) add("18", "supplies", 200 + Math.round(rand() * 800), "Printer paper, markers and supplies");
  }

  const staff: Staff[] = [
    { id: "stf_owner", name: "Demo Owner", email: "demo@classcollect.app", role: "owner", status: "active" },
    { id: "stf_salma", name: "Salma Reda", email: "salma@example.com", role: "admin", status: "active" },
    { id: "stf_tamer", name: "Tamer Wahba", email: "tamer@example.com", role: "accountant", status: "active" },
    { id: "stf_rana", name: "Rana Adly", email: "rana@example.com", role: "receptionist", status: "invited" },
  ];

  // One InstaPay payment waiting for staff to check (not Dina's, so the demo
  // student can try paying herself).
  const paymentRequests: PaymentRequest[] = [];
  for (const e of enrollments) {
    if (e.studentId === "stu_dina" || e.status !== "active") continue;
    const paid = payments.filter((p) => p.enrollmentId === e.id).reduce((s, p) => s + p.amount, 0);
    const remaining = e.agreedPrice - paid;
    if (remaining < 500) continue;
    const amount = Math.min(remaining, Math.round(remaining / 2 / 50) * 50 || remaining);
    paymentRequests.push({
      id: "prq_demo1", studentId: e.studentId, enrollmentId: e.id, amount,
      reference: "IPN" + String(Math.floor(rand() * 1e9)).padStart(9, "0"),
      senderName: students.find((s) => s.id === e.studentId)!.name,
      paidAt: T, createdAt: new Date().toISOString(), status: "pending",
    });
    break;
  }

  const { materials, submissions } = demoMaterials(T, enrollments, rand);
  const teaching = demoTeaching(T, enrollments, rand);
  materials.push(...teaching.materials);
  submissions.push(...teaching.submissions);

  return {
    version: DB_VERSION,
    center: {
      name: "Nile Bridge Training Academy",
      address: "12 Fictional St., Nasr City, Cairo",
      phone: "+20 2 0000 0000",
      plan: "starter",
      paidUntil: addDays(T, 12),
      defaultLang: "en",
      receiptFooter: "Thank you for learning with us! Fees are non-refundable after the 2nd session.",
      nextReceiptNo: payments.length + 1,
      instapay: { enabled: true, address: "nilebridge.demo@instapay", accountName: "Nile Bridge Training (demo)", phone: "", link: "" },
    },
    staff,
    instructors,
    courses,
    groups,
    students,
    enrollments,
    installments,
    payments,
    sessions,
    expenses,
    paymentRequests,
    materials,
    submissions,
    shifts: teaching.shifts,
    reports: [],
    reminders: [],
  };
}

/**
 * The demo instructor's test with scores, and a month of clock-ins (she
 * teaches GE-B1 Evening on Mondays and Wednesdays, and ICDL Group B).
 */
export function demoTeaching(T: string, enrollments: Enrollment[], rand: () => number = Math.random) {
  const at = (days: number, h = 10) => `${addDays(T, days)}T${String(h).padStart(2, "0")}:00:00.000Z`;
  const materials: Material[] = [
    { id: "mat_eng5", courseId: "crs_eng", groupId: "grp_engE", kind: "test", title: "Unit 1–3 quiz", body: "Vocabulary and grammar from units 1 to 3. 40 minutes, in class.",
      link: "", files: [], dueDate: addDays(T, -5), maxScore: 20, instructorId: "ins_mona", createdAt: at(-9), updatedAt: at(-9) },
  ];
  const submissions: Submission[] = [];
  for (const e of enrollments) {
    if (e.groupId !== "grp_engE" || e.status === "withdrawn") continue;
    const score = e.studentId === "stu_dina" ? 16 : 9 + Math.floor(rand() * 11);
    submissions.push({ id: `sub_q_${e.studentId}`, materialId: "mat_eng5", studentId: e.studentId, files: [], note: "",
      submittedAt: at(-5, 18), score, feedback: "", gradedAt: at(-5, 18) });
  }
  const shifts: Shift[] = [];
  for (let k = -35; k < 0; k++) {
    const d = addDays(T, k);
    const dow = new Date(d + "T12:00:00").getDay();
    if (dow === 1 || dow === 3) shifts.push({ id: `sft_${d}e`, instructorId: "ins_mona", start: `${d}T15:40:00.000Z`, end: `${d}T18:15:00.000Z` });
    if (dow === 6) shifts.push({ id: `sft_${d}i`, instructorId: "ins_mona", start: `${d}T09:50:00.000Z`, end: `${d}T12:10:00.000Z` });
  }
  return { materials, submissions, shifts };
}

/** Sample course material and assignments, with some answers already in. */
export function demoMaterials(T: string, enrollments: Enrollment[], rand: () => number = Math.random) {
  const at = (days: number, h = 10) => `${addDays(T, days)}T${String(h).padStart(2, "0")}:00:00.000Z`;
  const pdf = (id: string, name: string, size: number) => ({ path: `demo/${id}/${name}`, name, size, type: "application/pdf" });
  const base = { link: "", files: [], body: "" };
  const materials: Material[] = [
    { ...base, id: "mat_eng1", courseId: "crs_eng", groupId: null, kind: "material", title: "Course outline and book list", body: "What we cover each week, how you are assessed, and the books to buy.", files: [pdf("mat_eng1", "GE-B1 course outline.pdf", 182_000)], instructorId: "ins_mona", createdAt: at(-38), updatedAt: at(-38) },
    { ...base, id: "mat_eng2", courseId: "crs_eng", groupId: null, kind: "material", title: "Unit 3: Travel vocabulary", body: "Word list from class, and a short video to practise the pronunciation.", link: "https://www.youtube.com/results?search_query=travel+vocabulary+b1", files: [pdf("mat_eng2", "Unit 3 vocabulary.pdf", 96_000)], instructorId: "ins_mona", createdAt: at(-12), updatedAt: at(-12) },
    { ...base, id: "mat_eng3", courseId: "crs_eng", groupId: "grp_engE", kind: "assignment", title: "Listening worksheet 2", body: "Listen to the recording from class and answer questions 1–10.", files: [pdf("mat_eng3", "Listening worksheet 2.pdf", 64_000)], dueDate: addDays(T, -3), maxScore: 10, instructorId: "ins_mona", createdAt: at(-10), updatedAt: at(-10) },
    { ...base, id: "mat_eng4", courseId: "crs_eng", groupId: null, kind: "assignment", title: "Essay: a place I'd like to visit", body: "Write 150–200 words. Use at least five words from Unit 3. Upload a Word file or a photo of your handwriting.", dueDate: addDays(T, 5), maxScore: 20, instructorId: "ins_mona", createdAt: at(-2), updatedAt: at(-2) },
    { ...base, id: "mat_web1", courseId: "crs_web", groupId: null, kind: "material", title: "Week 1 slides: HTML basics", body: "", files: [pdf("mat_web1", "Week 1 - HTML basics.pdf", 1_250_000)], instructorId: "ins_karim", createdAt: at(-45), updatedAt: at(-45) },
    { ...base, id: "mat_web2", courseId: "crs_web", groupId: "grp_web3", kind: "assignment", title: "Build your profile page", body: "One HTML page about yourself with a heading, a photo, a list and a link. Upload it as a ZIP.", dueDate: addDays(T, 9), maxScore: 100, instructorId: "ins_karim", createdAt: at(-4), updatedAt: at(-4) },
  ];
  // Most of the evening English group handed in the worksheet; some are graded.
  const submissions: Submission[] = [];
  let n = 0;
  for (const e of enrollments) {
    if (e.groupId !== "grp_engE" || e.status === "withdrawn" || e.studentId === "stu_dina") continue;
    if (rand() < 0.25) continue;
    const id = `sub_${++n}`;
    const graded = n % 2 === 0;
    submissions.push({
      id, materialId: "mat_eng3", studentId: e.studentId, note: n === 1 ? "I wasn't sure about question 7." : "",
      files: [{ path: `demo/${id}/worksheet.pdf`, name: "worksheet.pdf", size: 40_000 + n * 3000, type: "application/pdf" }],
      submittedAt: at(-4 - (n % 3), 20),
      ...(graded ? { score: 6 + (n % 5), feedback: "Good work. Check your spelling of the past tense.", gradedAt: at(-2, 12) } : {}),
    });
  }
  return { materials, submissions };
}

/** An empty database, used while signed out and as the start of a real center. */
export function emptyDb(): Db {
  return {
    version: DB_VERSION,
    center: { name: "", address: "", phone: "", plan: "free", defaultLang: "en", receiptFooter: "", nextReceiptNo: 1 },
    staff: [], instructors: [], courses: [], groups: [], students: [],
    enrollments: [], installments: [], payments: [], sessions: [], expenses: [], paymentRequests: [], materials: [], submissions: [],
    shifts: [], reports: [], reminders: [],
  };
}
