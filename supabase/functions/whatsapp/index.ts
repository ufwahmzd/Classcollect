// The WhatsApp assistant's server side (setup: docs/whatsapp.md).
//
//   GET  /whatsapp        Meta checks that this address is ours.
//   POST /whatsapp        Meta delivers messages: save them, answer "got it"
//                         at once, then write the reply in the background.
//   POST /whatsapp/send   staff reply from ClassCollect.
//   POST /whatsapp/media  staff open a photo or voice note.
//   POST /whatsapp/check  a ClassCollect admin tests the connection.
//
// Logs hold error codes only, never names, numbers or what people wrote.

import { db, dbAs, DbError } from "./db.ts";
import { check, media, read, same, sendAlert, sendText, signed, typing, type Incoming, type Sent, type To } from "./meta.ts";
import { mobile, reply, type Task, type Usage } from "./assistant.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

/** People often send one thought as three messages: wait this long for the next one. */
const PAUSE_MS = Number(Deno.env.get("WHATSAPP_PAUSE_MS") ?? 3500);

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const action = url.pathname.split("/").filter(Boolean).at(-1);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method === "GET") return verify(url);
  if (req.method !== "POST") return new Response("Not found", { status: 404 });
  if (action === "send" || action === "media" || action === "check") {
    try {
      const p = await req.json().catch(() => ({})) as Record<string, unknown>;
      const who = req.headers.get("authorization") ?? "";
      return await (action === "send" ? staffSend(who, p) : action === "media" ? staffMedia(who, p) : adminCheck(who, p));
    } catch (e) {
      if (e instanceof DbError && e.status < 500) return json({ error: "Your role doesn't allow this change." }, 403);
      console.error(action, e instanceof Error ? e.message : "failed");
      return json({ error: "Something went wrong. Please try again." }, 500);
    }
  }
  return webhook(req);
});

function verify(url: URL): Response {
  const q = url.searchParams, token = Deno.env.get("WHATSAPP_VERIFY_TOKEN")?.trim() ?? "";
  if (q.get("hub.mode") === "subscribe" && token && same(q.get("hub.verify_token") ?? "", token)) {
    return new Response(q.get("hub.challenge") ?? "", { headers: { "content-type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

// ---------------------------------------------------------------- messages from Meta

async function webhook(req: Request): Promise<Response> {
  const body = new Uint8Array(await req.arrayBuffer());
  if (!await signed(body, req.headers.get("x-hub-signature-256"))) return new Response("Forbidden", { status: 401 });
  let payload: unknown;
  try { payload = JSON.parse(new TextDecoder().decode(body)); } catch { return new Response("Bad request", { status: 400 }); }

  const { messages, deliveries } = read(payload);
  // Save first: if that fails Meta is told so and delivers again later.
  const waiting = new Map<string, number>();
  try {
    for (const m of messages) {
      const got = await db<{ chat: string; message: number } | null>("cc_wa_receive", { p: m satisfies Incoming });
      if (got) waiting.set(got.chat, got.message);
    }
    for (const d of deliveries) await db("cc_wa_status", { p_wa_id: d.waId, p_status: d.status, p_error: d.error });
  } catch (e) {
    console.error("save", e instanceof Error ? e.message : "failed");
    return new Response("Try again", { status: 500 });
  }
  if (waiting.size) {
    const work = Promise.all([...waiting].map(([chat, message]) =>
      answer(chat, message).catch((e) => console.error("answer", e instanceof Error ? e.message : "failed"))));
    if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(work);
  }
  return new Response("OK");
}

interface Claim extends Task, To { action: "answer" | "limit" | "cap"; upTo: number; lastWaId: string; alertPhone: string }

const ARABIC = /[\u0600-\u06FF]/;
/** When no reply could be written, the person still hears that a human will. */
const sorry = (history: Task["history"]) => ARABIC.test(history.filter((m) => m.author === "student").at(-1)?.body ?? "ا")
  ? "وصلتنا رسالتك، وحد من فريق السنتر هيرد عليك هنا في أقرب وقت."
  : "We got your message. Someone from the center's team will reply here as soon as possible.";

async function answer(chat: string, first: number): Promise<void> {
  // Goes round again only when more messages arrived while a reply was being written.
  for (let message: number | null = first, round = 0; message && round < 3; round++) {
    await new Promise((ok) => setTimeout(ok, PAUSE_MS));
    const c: Claim | null = await db<Claim | null>("cc_wa_claim", { p_chat: chat, p_message: message });
    if (!c) return;
    const usage: Usage = { in: 0, cached: 0, out: 0, cost: 0 };
    try {
      await respond(chat, c, usage);
    } finally {
      message = await db<number | null>("cc_wa_release", { p_chat: chat, p_up_to: c.upTo, p_usage: usage.out ? usage : null });
    }
  }
}

async function respond(chat: string, c: Claim, usage: Usage): Promise<void> {
  const lead = async (kind: "booking" | "staff", d: Record<string, unknown>) => {
    const id = await db<string>("cc_wa_add_lead", { p_chat: chat, p: { ...d, kind } });
    await tell(c, id, kind, d);
  };
  let text: string;
  if (c.action !== "answer") {
    await lead("staff", { note: c.action === "limit" ? "خلصت محادثات الشهر، والمساعد ما ردّش على المحادثة دي" : "المحادثة طويلة جداً، محتاجة موظف" });
    text = sorry(c.history);
  } else {
    void typing(c.phoneId, c.lastWaId);
    let handed = false;
    try {
      text = await reply(c, {
        book: (b) => lead("booking", { ...b }),
        handOver: (note) => { handed = true; return lead("staff", { note }); },
      }, usage);
    } catch (e) {
      console.error("reply", e instanceof Error ? `${e.name} ${"status" in e ? e.status : e.message}` : "failed");
      if (!handed) await lead("staff", { note: "المساعد ما قدرش يرد، محتاج موظف" });
      text = sorry(c.history);
    }
  }
  const sent = await sendText(c, text);
  await db("cc_wa_log", { p: { chat, author: "bot", body: text, ...outcome(sent) } });
}

const outcome = (s: Sent) => "error" in s ? { error: s.error } : { waId: s.id };

/** A WhatsApp notice to reception. The booking is already saved, so a failure here only means no notice. */
async function tell(c: Claim, lead: string, kind: "booking" | "staff", d: Record<string, unknown>): Promise<void> {
  const to = mobile(c.alertPhone);
  if (!to) return;
  const s = (k: string) => typeof d[k] === "string" ? d[k] as string : "";
  const sent = await sendAlert(c.phoneId, to.startsWith("0") ? "2" + to : to.slice(1), [
    kind === "booking" ? "حجز مبدئي جديد من واتساب" : "محادثة واتساب محتاجة موظف",
    s("name") || "غير معروف", s("phone") || (c.phone ? "+" + c.phone : "الرقم مخفي"),
    [s("course"), s("slot"), s("note")].filter(Boolean).join("، "),
  ]);
  await db("cc_wa_notice", { p_lead: lead, p_wa_id: "id" in sent ? sent.id : null, p_ok: "id" in sent });
}

// ---------------------------------------------------------------- calls from ClassCollect
// Each one runs as the signed-in person, so the database decides what they may do.

async function staffSend(who: string, p: Record<string, unknown>): Promise<Response> {
  const text = typeof p.text === "string" ? p.text.trim() : "";
  if (!text || text.length > 4000 || typeof p.chat !== "string") return json({ error: "Write a message first." }, 400);
  const to = await dbAs<(To & { open: boolean; staffId: string }) | null>(who, "cc_wa_outgoing", { p_chat: p.chat });
  if (!to) return json({ error: "Your role doesn't allow this change." }, 403);
  if (!to.open) return json({ error: "More than 24 hours have passed since their last message." }, 409);
  const sent = await sendText(to, text);
  await db("cc_wa_log", { p: { chat: p.chat, author: "staff", body: text, staffId: to.staffId, ...outcome(sent) } });
  return "error" in sent ? json({ error: sent.error }, 502) : json({ ok: true });
}

async function staffMedia(who: string, p: Record<string, unknown>): Promise<Response> {
  const id = await dbAs<string | null>(who, "cc_wa_media", { p_message: p.message });
  const f = id ? await media(id) : null;
  if (!f) return json({ error: "This file is no longer available. WhatsApp keeps files for 7 days." }, 404);
  return new Response(f.body, { headers: { ...CORS, "content-type": f.headers.get("content-type") ?? "application/octet-stream", "cache-control": "private, no-store" } });
}

async function adminCheck(who: string, p: Record<string, unknown>): Promise<Response> {
  if (!await dbAs<boolean>(who, "cc_is_admin", {})) return json({ error: "Only ClassCollect admins can do this." }, 403);
  const id = (k: string) => /^\d{5,30}$/.test(String(p[k] ?? "")) ? String(p[k]) : "";
  if (!id("phoneId")) return json({ error: "Enter the phone number ID from Meta (digits only)." }, 400);
  const pin = String(p.pin ?? "");
  if (pin && !/^\d{6}$/.test(pin)) return json({ error: "The PIN has 6 digits." }, 400);
  return json({ checks: await check(id("phoneId"), id("accountId"), pin) });
}
