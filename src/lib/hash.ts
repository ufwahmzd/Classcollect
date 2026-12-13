/**
 * Demo-only password hash (cyrb53). It keeps plain passwords out of local
 * storage, but it is NOT secure: a real backend (e.g. Supabase Auth) must
 * handle passwords before this app is used with real students.
 */
export function hashPassword(password: string): string {
  const str = "classcollect:" + password;
  let h1 = 0xdeadbeef ^ 53;
  let h2 = 0x41c6ce57 ^ 53;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
