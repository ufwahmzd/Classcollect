// Signing a Jitsi as a Service (8x8.vc) pass: an RS256 JWT made with the
// private key from the JaaS console. Works with Web Crypto (Deno and Node).

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function derLength(n: number): number[] {
  if (n < 0x80) return [n];
  const out: number[] = [];
  while (n > 0) { out.unshift(n & 0xff); n >>= 8; }
  return [0x80 | out.length, ...out];
}

/** "-----BEGIN PRIVATE KEY-----" (PKCS#8) or "-----BEGIN RSA PRIVATE KEY-----" (PKCS#1) → PKCS#8 bytes. */
export function pemToPkcs8(pem: string): Uint8Array {
  const body = pem.replace(/\\n/g, "\n").replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const raw = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  if (!/BEGIN RSA PRIVATE KEY/.test(pem)) return raw;
  // Wrap PKCS#1 in a PKCS#8 envelope: version 0, rsaEncryption, the key.
  const algo = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const octet = [0x04, ...derLength(raw.length), ...raw];
  const inner = [0x02, 0x01, 0x00, ...algo, ...octet];
  return Uint8Array.from([0x30, ...derLength(inner.length), ...inner]);
}

export interface PassUser {
  id: string;
  name: string;
  moderator: boolean;
}

/** A pass for one room, valid for 3 hours. kid is the key ID shown in the JaaS console ("vpaas-magic-cookie-…/abc123"). */
export async function signPass(o: { appId: string; kid: string; privateKey: string; room: string; user: PassUser; now?: number }): Promise<string> {
  const now = Math.floor((o.now ?? Date.now()) / 1000);
  const header = { alg: "RS256", kid: o.kid, typ: "JWT" };
  const payload = {
    aud: "jitsi", iss: "chat", sub: o.appId, room: o.room,
    iat: now, nbf: now - 10, exp: now + 3 * 3600,
    context: {
      user: { id: o.user.id, name: o.user.name, avatar: "", email: "", moderator: o.user.moderator ? "true" : "false", "hidden-from-recorder": "false" },
      features: { livestreaming: "false", recording: "false", transcription: "false", "outbound-call": "false", "sip-outbound-call": "false" },
    },
  };
  const data = `${b64url(enc.encode(JSON.stringify(header)))}.${b64url(enc.encode(JSON.stringify(payload)))}`;
  const key = await crypto.subtle.importKey("pkcs8", pemToPkcs8(o.privateKey), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(data)));
  return `${data}.${b64url(sig)}`;
}
