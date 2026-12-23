// Talking to Meta's WhatsApp Cloud API.

// Read when used, so a secret changed in Supabase needs no new deployment.
const env = (k: string) => (Deno.env.get(k) ?? "").trim();
const api = (path: string) => `${env("WHATSAPP_API_URL") || "https://graph.facebook.com"}/${env("WHATSAPP_API_VERSION") || "v26.0"}/${path}`;
const auth = () => ({ authorization: `Bearer ${env("WHATSAPP_TOKEN")}` });

/** Compare without giving away, by timing, how much of it was right. */
export function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Whether Meta sent this: the body is signed with the app secret. */
export async function signed(body: Uint8Array<ArrayBuffer>, header: string | null): Promise<boolean> {
  const secret = env("WHATSAPP_APP_SECRET");
  if (!secret || !header?.startsWith("sha256=")) return false;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, body));
  return same([...mac].map((b) => b.toString(16).padStart(2, "0")).join(""), header.slice(7).toLowerCase());
}

export interface Incoming {
  phoneId: string;
  waId: string;
  phone: string;
  userRef: string;
  name: string;
  kind: string;
  body: string;
  mediaId?: string;
}
export interface Delivery { waId: string; status: string; error: string | null }

// deno-lint-ignore no-explicit-any
type Json = any;

const MEDIA = ["image", "audio", "video", "document", "sticker"];

/** The messages and delivery updates inside one webhook call. */
export function read(payload: Json): { messages: Incoming[]; deliveries: Delivery[] } {
  const messages: Incoming[] = [], deliveries: Delivery[] = [];
  for (const entry of payload?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      if (change?.field !== "messages") continue;
      const v = change.value ?? {};
      for (const m of v.messages ?? []) {
        const got = content(m);
        if (!m.id || !got) continue;
        // Someone with a username may come without a phone number, only with Meta's id for them.
        const who = (v.contacts ?? []).find((c: Json) => (m.from && c.wa_id === m.from) || (m.from_user_id && c.user_id === m.from_user_id)) ?? v.contacts?.[0];
        messages.push({
          phoneId: String(v.metadata?.phone_number_id ?? ""), waId: String(m.id),
          phone: String(m.from ?? ""), userRef: String(m.from_user_id ?? who?.user_id ?? ""),
          name: String(who?.profile?.name ?? ""), ...got,
        });
      }
      for (const s of v.statuses ?? []) {
        const e = s.errors?.[0];
        deliveries.push({ waId: String(s.id ?? ""), status: String(s.status ?? ""), error: e ? problem(e.code, e.title ?? e.message) : null });
      }
    }
  }
  return { messages, deliveries };
}

/** What a message says. Null for reactions and system notes, which need no answer. */
function content(m: Json): { kind: string; body: string; mediaId?: string } | null {
  if (m.type === "text") return { kind: "text", body: m.text?.body ?? "" };
  if (m.type === "button") return { kind: "text", body: m.button?.text ?? "" };
  if (m.type === "interactive") return { kind: "text", body: m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "" };
  if (MEDIA.includes(m.type)) return { kind: m.type, body: m[m.type]?.caption ?? "", mediaId: m[m.type]?.id };
  if (m.type === "location") return { kind: "location", body: [m.location?.name, m.location?.address].filter(Boolean).join(", ") };
  if (m.type === "reaction" || m.type === "system") return null;
  return { kind: m.type === "contacts" ? "contacts" : "other", body: "" };
}

/** Meta's error in words the staff can act on. The app translates these. */
function problem(code: number, title = ""): string {
  switch (code) {
    case 131047: return "More than 24 hours have passed since their last message.";
    case 131030: return "This number isn't on the test number's list of allowed people.";
    case 131026: return "This number can't receive WhatsApp messages.";
    case 0: case 190: case 200: return "WhatsApp's access key has expired or isn't valid.";
    case 4: case 80007: case 130429: case 131056: return "Too many messages at once. Try again in a minute.";
    case 131042: return "WhatsApp needs a payment method for this number.";
    default: return `WhatsApp error ${code}: ${title}`.slice(0, 200);
  }
}

export interface To { phoneId: string; phone: string | null; userRef: string | null }
export type Sent = { id: string } | { error: string };

async function post(phoneId: string, body: unknown): Promise<Sent> {
  for (let attempt = 0; ; attempt++) {
    let status = 0, code = -1, title = "no answer";
    try {
      const r = await fetch(api(`${phoneId}/messages`), {
        method: "POST", headers: { ...auth(), "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
      });
      const j: Json = await r.json().catch(() => ({}));
      if (r.ok) return { id: String(j.messages?.[0]?.id ?? "") };
      status = r.status; code = Number(j.error?.code ?? status); title = String(j.error?.message ?? "");
    } catch (e) {
      // No answer in time: it may have been sent, so never send it twice.
      if (e instanceof DOMException) return { error: problem(-1, "no answer from Meta") };
    }
    // Only when Meta is busy or down; anything else fails the same way again.
    if (attempt > 0 || (status && status < 500 && ![130429, 131056].includes(code))) {
      console.error("send refused", status, code);
      return { error: problem(code, title) };
    }
    await new Promise((ok) => setTimeout(ok, 2000));
  }
}

const address = (to: To) => to.phone ? { to: "+" + to.phone } : { recipient: to.userRef };

export function sendText(to: To, body: string): Promise<Sent> {
  return post(to.phoneId, { messaging_product: "whatsapp", recipient_type: "individual", ...address(to), type: "text", text: { preview_url: false, body } });
}

/**
 * Tell reception. WhatsApp only delivers a message a business starts if its
 * wording was approved, so this uses the template named in
 * WHATSAPP_ALERT_TEMPLATE (four blanks, see docs/whatsapp.md). Without one it
 * tries plain text, which arrives only if that phone wrote to the center's
 * number in the last 24 hours.
 */
export function sendAlert(phoneId: string, phone: string, parts: string[]): Promise<Sent> {
  const to = { phoneId, phone, userRef: null };
  const name = env("WHATSAPP_ALERT_TEMPLATE");
  if (!name) return sendText(to, parts.join("\n"));
  // A blank can't be empty or hold line breaks or long gaps.
  const text = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 300) || "-";
  return post(phoneId, {
    messaging_product: "whatsapp", recipient_type: "individual", ...address(to), type: "template",
    template: { name, language: { code: env("WHATSAPP_ALERT_LANGUAGE") || "ar" }, components: [{ type: "body", parameters: parts.map((p) => ({ type: "text", text: text(p) })) }] },
  });
}

/** Blue ticks and "typing…" while the reply is written. Nothing depends on it working. */
export async function typing(phoneId: string, waId: string): Promise<void> {
  await fetch(api(`${phoneId}/messages`), {
    method: "POST", headers: { ...auth(), "content-type": "application/json" }, signal: AbortSignal.timeout(5_000),
    body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: waId, typing_indicator: { type: "text" } }),
  }).then((r) => r.body?.cancel()).catch(() => undefined);
}

/** A photo, voice note or file someone sent. Meta keeps them for 7 days. */
export async function media(id: string): Promise<Response | null> {
  const r = await fetch(api(encodeURIComponent(id)), { headers: auth(), signal: AbortSignal.timeout(15_000) });
  if (!r.ok) { await r.body?.cancel(); return null; }
  const { url } = await r.json() as { url?: string };
  // The access key goes with this request, so only ever to Meta.
  if (!url || !(env("WHATSAPP_API_URL") || /^https:\/\/([\w-]+\.)*(fbsbx\.com|facebook\.com|fbcdn\.net|whatsapp\.net)\//.test(url))) return null;
  const f = await fetch(url, { headers: auth(), signal: AbortSignal.timeout(30_000) });
  if (!f.ok) { await f.body?.cancel(); return null; }
  return f;
}

export interface Check { name: string; ok: boolean; detail?: string }

/**
 * Which part of the setup is missing, for the ClassCollect admin's "Check
 * connection". With a PIN it also registers the number: a real one can't send
 * or receive until that is done, and Meta's website has no button for it.
 */
export async function check(phoneId: string, accountId: string, pin: string): Promise<Check[]> {
  const out: Check[] = ["ANTHROPIC_API_KEY", "WHATSAPP_TOKEN", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN"].map((name) => ({ name, ok: !!env(name) }));
  out.push({ name: "WHATSAPP_ALERT_TEMPLATE", ok: !!env("WHATSAPP_ALERT_TEMPLATE") });
  if (!env("WHATSAPP_TOKEN")) return out;
  const get = async (path: string, method = "GET", body?: Json): Promise<Json> => {
    try {
      const r = await fetch(api(path), { method, headers: { ...auth(), ...(body && { "content-type": "application/json" }) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
      const j: Json = await r.json().catch(() => ({}));
      return r.ok ? j : { problem: problem(Number(j.error?.code ?? r.status), j.error?.message) };
    } catch { return { problem: problem(-1, "no answer from Meta") }; }
  };
  if (pin) {
    const p = await get(`${phoneId}/register`, "POST", { messaging_product: "whatsapp", pin });
    out.push({ name: "registered", ok: p.success === true, detail: p.problem });
  }
  const n = await get(`${phoneId}?fields=display_phone_number,verified_name,status`);
  out.push({ name: "number", ok: !n.problem, detail: n.problem ?? [n.display_phone_number, n.verified_name, n.status].filter(Boolean).join(" · ") });
  if (accountId) {
    // Without this Meta never sends the account's messages to the function.
    const s = await get(`${accountId}/subscribed_apps`, "POST");
    out.push({ name: "subscribed", ok: s.success === true, detail: s.problem });
  }
  return out;
}
