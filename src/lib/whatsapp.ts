// The WhatsApp assistant's data for the staff screens. It isn't part of the
// center's records (store.ts): chats change on their own while the assistant
// talks, so this keeps its own copy and asks for a fresh one now and then.
// In the demo everything here is sample data kept in this browser.

import { useEffect, useSyncExternalStore } from "react";
import * as cloud from "./cloud";
import { getDb, useAppState } from "./store";
import { byId } from "./lookup";
import { newId } from "./logic";
import type { Course, Db, Group, User, WaChat, WaInfo, WaMessage, WaState } from "./types";

const KEY = "classcollect.demo.whatsapp";
const HOUR = 3_600_000;

// ---------------------------------------------------------------- the copy on this screen

let owner = "";
let current: WaState | null = null;
let mode: "demo" | "cloud" | null = null;
const listeners = new Set<() => void>();
const set = (s: WaState | null) => { current = s; listeners.forEach((l) => l()); };

/** Ask for the latest chats and bookings. Keeps what is shown when the connection drops. */
export async function refreshWhatsApp(): Promise<void> {
  if (mode === "demo") return set(loadDemo().state);
  if (mode !== "cloud") return set(null);
  const asked = owner;
  const s = await cloud.waState().catch(() => current);
  if (asked === owner) set(s);
}

/** Null when this center has no assistant. Refreshed every `seconds` while the page is in view. */
export function useWhatsApp(allowed: boolean, seconds = 60): WaState | null {
  const { mode: m, user } = useAppState();
  const who = allowed && m && user ? `${m}:${JSON.stringify(user)}` : "";
  useEffect(() => {
    if (owner !== who) { owner = who; mode = who ? m : null; current = null; }
    void refreshWhatsApp();
    if (!who) return;
    const tick = () => { if (document.visibilityState === "visible") void refreshWhatsApp(); };
    const id = window.setInterval(tick, seconds * 1000);
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearInterval(id); document.removeEventListener("visibilitychange", tick); };
  }, [who, m, seconds]);
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => current);
}

/** Chats a person should look at: an open booking or request, or new messages in a chat they took over. */
export function needsPerson(s: WaState, c: WaChat): boolean {
  return (c.mode === "staff" && c.unread > 0) || s.leads.some((l) => !l.done && l.chatId === c.id);
}
export const waWaiting = (s: WaState) => s.chats.filter((c) => needsPerson(s, c)).length;

/** WhatsApp lets a business reply freely for 24 hours after the person's last message. */
export const canReply = (c: WaChat) => !!c.lastInAt && Date.now() - Date.parse(c.lastInAt) < 24 * HOUR;

// ---------------------------------------------------------------- what staff do
// Each returns an error key for t(), or null.

async function change(live: () => Promise<string | null>, demo: (d: Demo) => void): Promise<string | null> {
  if (mode === "demo") {
    const d = loadDemo();
    demo(d);
    saveDemo(d);
    set(d.state);
    return null;
  }
  const err = await live();
  await refreshWhatsApp();
  return err;
}

export async function loadChat(id: string): Promise<WaMessage[] | string> {
  if (mode === "demo") {
    const d = loadDemo();
    const c = d.state.chats.find((x) => x.id === id);
    if (c?.unread) { c.unread = 0; saveDemo(d); set(d.state); }
    return d.messages[id] ?? [];
  }
  try { return await cloud.waChat(id); } catch (e) { return cloud.describeError(e); }
}

export function sendReply(id: string, text: string): Promise<string | null> {
  return change(() => cloud.waSend(id, text), (d) => {
    const c = d.state.chats.find((x) => x.id === id);
    if (!c) return;
    const at = new Date().toISOString();
    (d.messages[id] ??= []).push({ id: Date.now(), author: "staff", kind: "text", body: text, status: "sent", by: staffName(), at });
    Object.assign(c, { mode: "staff", unread: 0, at, last: { author: "staff", kind: "text", body: text, status: "sent" } });
    d.state.chats.sort((a, b) => b.at.localeCompare(a.at));
  });
}

export function setMode(id: string, to: WaChat["mode"]): Promise<string | null> {
  return change(() => cloud.waDo("cc_wa_set_mode", { p_chat: id, p_mode: to }), (d) => {
    const c = d.state.chats.find((x) => x.id === id);
    if (c) c.mode = to;
  });
}

export function setLeadDone(id: string, done: boolean): Promise<string | null> {
  return change(() => cloud.waDo("cc_wa_lead_done", { p_lead: id, p_done: done }), (d) => {
    const l = d.state.leads.find((x) => x.id === id);
    if (l) { l.done = done; l.doneBy = done ? staffName() : undefined; }
  });
}

export function deleteChat(id: string): Promise<string | null> {
  return change(() => cloud.waDo("cc_wa_delete_chat", { p_chat: id }), (d) => {
    d.state.chats = d.state.chats.filter((c) => c.id !== id);
    d.state.leads = d.state.leads.filter((l) => l.chatId !== id);
    delete d.messages[id];
  });
}

export function saveAssistant(p: { info: WaInfo; enabled: boolean; alertPhone: string }): Promise<string | null> {
  if (p.enabled && !p.info.courses.trim()) return Promise.resolve("Write your courses and prices first, so the assistant has something to answer from.");
  return change(() => cloud.waSave(p), (d) => { Object.assign(d.state.settings, p); });
}

/** Demo only has placeholders; live files come from Meta through the whatsapp function. */
export async function openMedia(message: number): Promise<{ url: string } | { error: string }> {
  return mode === "cloud" ? cloud.waMedia(message) : { error: "The demo has no photos or voice notes to open." };
}

function staffName(): string {
  const user: User = JSON.parse(owner.slice(owner.indexOf(":") + 1));
  return user.kind === "staff" ? byId(getDb().staff, user.staffId)?.name ?? "" : "";
}

// ---------------------------------------------------------------- the center's own courses

/** The courses and the groups that are running or coming, written out for the assistant. */
export function coursesText(db: Db, today: string, say: { course: (c: Course) => string; group: (g: Group) => string }): string {
  return db.courses.map((c) => [
    say.course(c),
    ...db.groups.filter((g) => g.courseId === c.id && g.endDate >= today).map((g) => "- " + say.group(g)),
  ].join("\n")).join("\n\n");
}

// ---------------------------------------------------------------- demo

interface Demo { state: WaState; messages: Record<string, WaMessage[]> }

function loadDemo(): Demo {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Demo;
  } catch { /* start again */ }
  const d = freshDemo();
  saveDemo(d);
  return d;
}
function saveDemo(d: Demo) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* keep working in memory */ }
}

/** Made-up people asking about the demo academy's courses. */
function freshDemo(): Demo {
  const now = Date.now();
  let id = 0;
  const messages: Demo["messages"] = {};
  const chats: WaChat[] = [];
  type Line = [WaMessage["author"], string, WaMessage["kind"]?];
  const chat = (name: string, phone: string | undefined, hoursAgo: number, who: WaChat["mode"], unread: number, lines: Line[]) => {
    const c = newId("wa");
    const start = now - hoursAgo * HOUR - lines.length * 40_000;
    messages[c] = lines.map(([author, body, kind = "text"], i) => ({
      id: ++id, author, kind, body, media: kind !== "text" || undefined, status: author === "student" ? "" : "read",
      by: author === "staff" ? "Rana Adly" : undefined, at: new Date(start + i * 40_000).toISOString(),
    }));
    const all = messages[c], last = all[all.length - 1];
    chats.push({
      id: c, name, phone, mode: who, unread, at: last.at, lastInAt: [...all].reverse().find((m) => m.author === "student")!.at,
      last: { author: last.author, kind: last.kind, body: last.body, status: last.status },
    });
    return c;
  };

  const yasser = chat("Yasser M.", "201000000101", 0.4, "bot", 2, [
    ["student", "السلام عليكم، كورس الإنجليزي بكام؟"],
    ["bot", "وعليكم السلام، أهلاً بيك في Nile Bridge. أنا المساعد الآلي للسنتر.\nكورس General English B1 بـ 2,400 جنيه ومدته 10 أسابيع. يناسبك الصبح ولا بالليل؟"],
    ["student", "بالليل، بخلص شغل 5"],
    ["bot", "فيه مجموعة مسائية الاثنين والأربعاء من 6 لـ 8. تحب أسجّل حجز مبدئي؟ محتاج الاسم ورقم الموبايل."],
    ["student", "ياسر محمود، على الرقم ده"],
    ["bot", "تمام، سجّلت حجز مبدئي في المجموعة المسائية. الاستقبال هيكلمك في مواعيد الشغل يأكد المكان وطريقة الدفع."],
  ]);
  const mai = chat("Mai", "201000000102", 1.2, "staff", 1, [
    ["student", "Hi, I paid the second installment but the app still says it's late"],
    ["bot", "Hello, I'm the center's automatic assistant. I can't check payments myself, so I've passed this to the team. Someone will reply to you here."],
    ["student", "Transfer receipt", "image"],
  ]);
  const omnia = chat("أم يوسف", "201000000103", 3, "bot", 0, [
    ["student", "", "audio"],
    ["bot", "أهلاً بيكي، أنا المساعد الآلي للسنتر. معلش مش بقدر أسمع الرسايل الصوتية، ممكن تكتبيلي السؤال؟"],
    ["student", "ابني عنده 16 سنة وعايز يتعلم فوتوشوب، ينفع؟"],
    ["bot", "كورس Graphic Design Essentials بيشرح Photoshop وIllustrator، بـ 4,500 جنيه، السبت والاثنين من 5 لـ 8 م. السن المناسب مش مكتوب عندي، فهخلي الفريق يأكده. تحبي أسيب لهم اسمك ورقمك؟"],
    ["student", "آه، نهى سامي على نفس الرقم"],
    ["bot", "تمام، سجّلت حجز مبدئي والاستقبال هيكلمك يأكد السن المناسب والمكان."],
  ]);
  chat("Kareem", undefined, 20, "bot", 0, [
    ["student", "do you have a python course?"],
    ["bot", "Hello, I'm the center's automatic assistant. We don't have a Python course right now. The closest is the Web Development Bootcamp (HTML, CSS, JavaScript and React): 12 weeks, 6,000 EGP. Would you like the times?"],
    ["student", "no thanks"],
    ["bot", "No problem. Write here any time if you need anything else."],
  ]);
  const hoda = chat("Hoda", "201000000105", 30, "staff", 0, [
    ["student", "ممكن خصم لو أنا وأختي اشتركنا سوا؟"],
    ["bot", "أهلاً، أنا المساعد الآلي للسنتر. الخصومات بيحددها الفريق، فبعت لهم طلبك وحد هيرد عليك هنا."],
    ["staff", "أهلاً يا هدى، معاكي رنا. عندنا خصم 10% للأخوات. تحبي نحجز لكم سوا؟"],
    ["student", "تمام هنعدي عليكم بكرة"],
  ]);

  const lead = (chatId: string, kind: "booking" | "staff", rest: Partial<WaState["leads"][number]>) => ({
    id: newId("wl"), chatId, kind, name: "", phone: "", course: "", slot: "", note: "", done: false, notice: "sent" as const,
    at: chats.find((c) => c.id === chatId)!.at, ...rest,
  });
  return {
    messages,
    state: {
      settings: {
        connected: true, phone: "+20 100 000 0100", enabled: true, alertPhone: "01000000199", limit: 250,
        info: {
          courses: "General English B1: 2,400 ج.م، 10 أسابيع\n- الصبح: الأحد والثلاثاء 10 لـ 12\n- بالليل: الاثنين والأربعاء 6 لـ 8 م\n\nICDL Computer Skills: 1,800 ج.م، 8 أسابيع\n- السبت والأربعاء 12 لـ 2 م\n\nGraphic Design Essentials: 4,500 ج.م، 10 أسابيع\n- السبت والاثنين 5 لـ 8 م\n\nWeb Development Bootcamp: 6,000 ج.م، 12 أسبوع\n- الاثنين والخميس 7 لـ 10 م",
          place: "مدينة نصر، القاهرة. السبت لـ الخميس من 10 ص لـ 9 م.",
          rules: "الدفع كاش أو InstaPay، وممكن على قسطين. اختبار تحديد المستوى مجاني.",
        },
      },
      month: { conversations: 34, bookings: 11, handed: 6 },
      chats,
      leads: [
        lead(yasser, "booking", { name: "ياسر محمود", phone: "01000000101", course: "General English B1", slot: "الاثنين والأربعاء 6 لـ 8 م", note: "بيخلص شغل الساعة 5" }),
        lead(mai, "staff", { name: "Mai", phone: "201000000102", note: "بتقول دفعت القسط التاني ولسه ظاهر متأخر" }),
        lead(omnia, "booking", { name: "نهى سامي", phone: "01000000103", course: "Graphic Design Essentials", slot: "السبت والاثنين 5 لـ 8 م", note: "لابنها، 16 سنة. نأكد السن المناسب" }),
        lead(hoda, "staff", { name: "Hoda", phone: "201000000105", note: "عايزة خصم ليها ولأختها", done: true, doneBy: "Rana Adly" }),
      ],
    },
  };
}
