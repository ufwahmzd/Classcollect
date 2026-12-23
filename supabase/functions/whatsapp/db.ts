// The function's only way into the database: the cc_wa_* functions in
// supabase/schema.sql, called through Supabase's REST address.

const URL_ = Deno.env.get("SUPABASE_URL") ?? "";

/** Supabase gives functions its keys as a JSON list; older projects as single values. */
function key(list: string, single: string): string {
  try {
    const keys = JSON.parse(Deno.env.get(list) ?? "{}") as Record<string, string>;
    const k = keys.default ?? Object.values(keys)[0];
    if (k) return k;
  } catch { /* not set: use the single value */ }
  return Deno.env.get(single) ?? "";
}

async function call<T>(fn: string, args: unknown, headers: Record<string, string>): Promise<T> {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await r.text();
  // The message names the rule that failed (CC_…), never what a student wrote.
  if (!r.ok) throw new DbError(fn, r.status, text);
  return (text ? JSON.parse(text) : null) as T;
}

export class DbError extends Error {
  constructor(fn: string, readonly status: number, body: string) {
    super(`${fn} ${status} ${/CC_[A-Z]+: [\w' ]+/.exec(body)?.[0] ?? /"code":\s*"(\w+)"/.exec(body)?.[1] ?? ""}`.trim());
  }
}

/** As the function itself: for messages from Meta. */
export function db<T = unknown>(fn: string, args: unknown): Promise<T> {
  const k = key("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
  // Old keys are sign-in tokens and go in both headers; new ones only in apikey.
  return call<T>(fn, args, k.startsWith("eyJ") ? { apikey: k, authorization: `Bearer ${k}` } : { apikey: k });
}

/** As the signed-in person who called: the database checks what they may do. */
export function dbAs<T = unknown>(authorization: string, fn: string, args: unknown): Promise<T> {
  return call<T>(fn, args, { apikey: key("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY"), authorization });
}
