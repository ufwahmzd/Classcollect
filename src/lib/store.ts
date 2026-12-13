// Demo backend: the whole database lives in the browser's localStorage.
// Screens only use useDb() and mutate(), so this file is the single place to
// swap in a real backend such as Supabase later.

import { useSyncExternalStore } from "react";
import type { Db, User } from "./types";
import { DB_VERSION, seedDb } from "./seed";
import { hashPassword } from "./hash";

const DB_KEY = "classcollect.demo.db";
const USER_KEY = "classcollect.demo.user";

function load(): Db {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Db;
      if (parsed.version === DB_VERSION) return migrate(parsed);
    }
  } catch {
    /* fall through to a fresh demo */
  }
  const fresh = seedDb();
  save(fresh);
  return fresh;
}

/** Bring data saved by an older version of the demo up to date. */
function migrate(d: Db): Db {
  for (const s of d.students) {
    // Portal accounts now need a password. The demo student keeps theirs;
    // anyone else marked active without one goes back to "invited".
    if (s.id === "stu_dina" && !s.portalPassword) s.portalPassword = hashPassword("Demo@Student2026");
    if (s.portal === "active" && !s.portalPassword) s.portal = "invited";
  }
  return d;
}

function save(db: Db) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {
    /* storage full or disabled: keep working in memory */
  }
}

let db: Db = load();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useDb(): Db {
  return useSyncExternalStore(subscribe, () => db);
}

export function getDb(): Db {
  return db;
}

/** Apply a change to a copy of the database, then save and re-render. */
export function mutate(fn: (draft: Db) => void) {
  const draft = structuredClone(db);
  fn(draft);
  db = draft;
  save(db);
  emit();
}

export function resetDemo() {
  db = seedDb();
  save(db);
  emit();
}

// ---------- signed-in user ----------

let user: User | null = (() => {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || "null");
  } catch {
    return null;
  }
})();
const userListeners = new Set<() => void>();

export function useUser(): User | null {
  return useSyncExternalStore(
    (l) => {
      userListeners.add(l);
      return () => userListeners.delete(l);
    },
    () => user,
  );
}

export const DEMO_ACCOUNTS = {
  staff: { email: "demo@classcollect.app", password: "Demo@ClassCollect2026" },
  student: { email: "student@classcollect.app", password: "Demo@Student2026" },
};

/** Returns an error key, or null when signed in. */
export function signIn(email: string, password: string): string | null {
  const e = email.trim().toLowerCase();
  let next: User | null = null;
  if (e === DEMO_ACCOUNTS.staff.email && password === DEMO_ACCOUNTS.staff.password) {
    next = { kind: "staff", staffId: "stf_owner" };
  } else {
    const s = db.students.find((x) => x.email.trim().toLowerCase() === e && x.portal === "active");
    if (s?.portalPassword && s.portalPassword === hashPassword(password)) next = { kind: "student", studentId: s.id };
  }
  if (!next) return "Wrong email or password. In this demo, use one of the demo accounts below.";
  setUser(next);
  return null;
}

/**
 * A student creates their portal account. Only emails the center has invited
 * can sign up. Returns an error key, or null when the account was created.
 */
export function signUpStudent(email: string, password: string): string | null {
  const e = email.trim().toLowerCase();
  const s = db.students.find((x) => x.email.trim().toLowerCase() === e);
  if (!s || s.portal === "none") return "There is no invitation for this email. Ask your training center to invite you to the portal.";
  if (s.portal === "active") return "This email already has an account. Sign in instead.";
  if (password.length < 8) return "Use at least 8 characters for your password.";
  mutate((d) => {
    const x = d.students.find((y) => y.id === s.id)!;
    x.portal = "active";
    x.portalPassword = hashPassword(password);
  });
  setUser({ kind: "student", studentId: s.id });
  return null;
}

function setUser(next: User | null) {
  user = next;
  if (next) localStorage.setItem(USER_KEY, JSON.stringify(next));
  else localStorage.removeItem(USER_KEY);
  userListeners.forEach((l) => l());
}

export function signOut() {
  setUser(null);
}

// Revoking a student's portal access (or deleting them) ends their session at once.
subscribe(() => {
  const u = user;
  if (u?.kind === "student") {
    const s = db.students.find((x) => x.id === u.studentId);
    if (!s || s.portal !== "active") setUser(null);
  }
});
