// video-join: gives an instructor or student a pass into their group's live
// video class. Who may come in is decided by the database (cc_live_join),
// called with the person's own sign-in; this function only signs the pass,
// because the Jitsi private key must never reach the browser.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   JAAS_APP_ID       vpaas-magic-cookie-…
//   JAAS_KEY_ID       vpaas-magic-cookie-…/abc123  (the API key's ID)
//   JAAS_PRIVATE_KEY  the private key file's contents
import { signPass } from "./jaas.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "method" });
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return reply(401, { error: "signin" });
  let group = "";
  try { group = String((await req.json()).groupId ?? ""); } catch { /* empty body */ }
  if (!group || group.length > 100) return reply(400, { error: "group" });

  const appId = Deno.env.get("JAAS_APP_ID"), kid = Deno.env.get("JAAS_KEY_ID"), key = Deno.env.get("JAAS_PRIVATE_KEY");
  if (!appId || !kid || !key) return reply(503, { error: "not_configured" });

  const url = Deno.env.get("SUPABASE_URL")!;
  const apikey = req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const r = await fetch(`${url}/rest/v1/rpc/cc_live_join`, {
    method: "POST",
    headers: { apikey, Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify({ p_group: group }),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok) return reply(r.status === 401 ? 401 : 403, { error: "forbidden", message: j?.message ?? "" });
  if (!j?.ok) return reply(200, { ok: false, reason: j?.reason ?? "not_live" });

  try {
    const jwt = await signPass({ appId, kid, privateKey: key, room: j.room, user: { id: j.userId, name: j.name, moderator: !!j.moderator } });
    return reply(200, { ok: true, domain: "8x8.vc", appId, room: `${appId}/${j.room}`, jwt, moderator: !!j.moderator, subject: j.subject, mark: j.mark ?? null, live: j.live });
  } catch {
    return reply(500, { error: "key" });
  }
});
