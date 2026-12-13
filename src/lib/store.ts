// Demo backend: the whole database lives in the browser's localStorage.
// Screens only use useDb() and mutate(), so this file is the single place to
// swap in a real backend such as Supabase later.

import { useSyncExternalStore } from "react";
import type { Db, User } from "./types";
import { DB_VERSION, seedDb } from "./seed";

const DB_KEY = "classcollect.demo.db";
const USER_KEY = "classcollect.demo.user";

function load(): Db {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Db;
      if (parsed.version === DB_VERSION) return parsed;
    }
  } catch {
    /* fall through to a fresh demo */
  }
  const fresh = seedDb();
  save(fresh);
  return fresh;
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
  } else if (e === DEMO_ACCOUNTS.student.email && password === DEMO_ACCOUNTS.student.password) {
    const s = db.students.find((x) => x.email.toLowerCase() === e);
    if (s) next = { kind: "student", studentId: s.id };
  }
  if (!next) return "Wrong email or password. In this demo, use one of the demo accounts below.";
  user = next;
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  userListeners.forEach((l) => l());
  return null;
}

export function signOut() {
  user = null;
  localStorage.removeItem(USER_KEY);
  userListeners.forEach((l) => l());
}
