// WhatsApp reminders: who should get one today, and the message they get.
// Staff send each one from their own WhatsApp (a wa.me link opens the chat
// with the message typed in); the app keeps a note of what was sent, so two
// people at the front desk don't remind the same student twice.

import type { Db, Lang, Reminder, ReminderKind } from "./types";
import { allInstallments, round2, upcomingClasses } from "./logic";
import { addDays, today } from "./dates";
import { byId, where, derived } from "./lookup";

export const DEFAULT_TEMPLATES: Record<Lang, Record<ReminderKind, string>> = {
  en: {
    due: "Hello {name}, a reminder from {center}: your installment of {amount} for {course} is due on {due}. You can pay at the center or from the student portal. Thank you!",
    overdue: "Hello {name}, this is {center}. Your installment of {amount} for {course} was due on {due} ({days} days ago). Please pay at your earliest convenience. Thank you!",
    class: "Hello {name}, a reminder from {center}: your {course} class ({group}) is tomorrow, {date} at {time}{room}. See you there!",
  },
  ar: {
    due: "مرحباً {name}، تذكير من {center}: قسط {course} بقيمة {amount} مستحق يوم {due}. يمكنك الدفع في المركز أو من بوابة الطالب. شكراً لك!",
    overdue: "مرحباً {name}، معك {center}. قسط {course} بقيمة {amount} كان مستحقاً يوم {due} (منذ {days} يوم). برجاء السداد في أقرب وقت. شكراً لك!",
    class: "مرحباً {name}، تذكير من {center}: محاضرة {course} ({group}) غداً {date} الساعة {time}{room}. في انتظارك!",
  },
};

/** Fill {placeholders} in a message. Unknown ones are left as they are. */
export function fillTemplate(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export function templateFor(db: Db, kind: ReminderKind, lang: Lang): string {
  return db.center.reminderTemplates?.[kind]?.trim() || DEFAULT_TEMPLATES[lang][kind];
}

/**
 * A phone number as WhatsApp wants it: digits with the country code.
 * Egyptian mobiles written locally (01xxxxxxxxx) get +20; anything that
 * isn't a plausible number gives null.
 */
export function whatsappNumber(phone: string): string | null {
  let d = phone.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (/^01\d{9}$/.test(d)) d = "20" + d.slice(1);
  d = d.replace(/\D/g, "");
  return d.length >= 10 && d.length <= 15 ? d : null;
}

export function whatsappLink(phone: string, text: string): string | null {
  const n = whatsappNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
}

export interface ReminderItem {
  key: string;
  kind: ReminderKind;
  refId: string;
  studentId: string;
  name: string;
  phone: string;
  /** Values for the message's placeholders (formatted for the screen's language). */
  vars: Record<string, string | number>;
  /** Sort key: the due date or class time. */
  when: string;
  /** Last time someone sent this reminder, if ever. */
  last?: Reminder;
}

type Fmt = { money: (n: number) => string; date: (iso: string) => string; time: (hhmm: string) => string; t: (s: string, v?: Record<string, string | number>) => string };

/** The latest reminder sent for each student + kind + item. */
function lastSent(db: Db) {
  return derived(db.reminders, "last", () => {
    const m = new Map<string, Reminder>();
    for (const r of db.reminders) {
      const k = `${r.kind}|${r.refId}|${r.studentId}`;
      const prev = m.get(k);
      if (!prev || prev.at < r.at) m.set(k, r);
    }
    return m;
  });
}

/** Installments due within `days` days (not yet paid), and overdue ones. */
export function paymentReminders(db: Db, days: number, f: Fmt, asOf = today()) {
  const last = lastSent(db);
  const until = addDays(asOf, days);
  const due: ReminderItem[] = [];
  const overdue: ReminderItem[] = [];
  for (const i of allInstallments(db, asOf)) {
    if (i.remaining <= 0 || i.enrollment.status !== "active") continue;
    const s = byId(db.students, i.enrollment.studentId);
    if (!s || s.status !== "active") continue;
    const isOver = i.status === "overdue";
    if (!isOver && i.installment.dueDate > until) continue;
    const g = byId(db.groups, i.enrollment.groupId);
    const kind: ReminderKind = isOver ? "overdue" : "due";
    const item: ReminderItem = {
      key: `${kind}|${i.installment.id}|${s.id}`, kind, refId: i.installment.id, studentId: s.id, name: s.name, phone: s.phone,
      when: i.installment.dueDate,
      vars: {
        name: s.name.split(/\s+/)[0], center: db.center.name, amount: f.money(round2(i.remaining)),
        course: byId(db.courses, g?.courseId)?.name ?? "", group: g?.name ?? "", due: f.date(i.installment.dueDate), days: i.daysLate,
      },
      last: last.get(`${kind}|${i.installment.id}|${s.id}`),
    };
    (isOver ? overdue : due).push(item);
  }
  due.sort((a, b) => a.when.localeCompare(b.when));
  overdue.sort((a, b) => a.when.localeCompare(b.when));
  return { due, overdue };
}

/** Every active student in tomorrow's classes. */
export function classReminders(db: Db, f: Fmt, asOf = today()): ReminderItem[] {
  const last = lastSent(db);
  const tomorrow = addDays(asOf, 1);
  const out: ReminderItem[] = [];
  for (const c of upcomingClasses(db, tomorrow, 1, undefined, 1000)) {
    for (const e of where(db.enrollments, "groupId", c.groupId)) {
      if (e.status !== "active") continue;
      const s = byId(db.students, e.studentId);
      if (!s || s.status !== "active") continue;
      const refId = `${c.groupId}|${c.date}`;
      out.push({
        key: `class|${refId}|${s.id}`, kind: "class", refId, studentId: s.id, name: s.name, phone: s.phone,
        when: c.date + "T" + c.start,
        vars: {
          name: s.name.split(/\s+/)[0], center: db.center.name, course: c.course, group: c.group,
          date: f.date(c.date), time: f.time(c.start), room: c.room ? f.t(", room {r}", { r: c.room }) : "",
        },
        last: last.get(`class|${refId}|${s.id}`),
      });
    }
  }
  return out.sort((a, b) => a.when.localeCompare(b.when) || a.name.localeCompare(b.name));
}
