// The app's data store. Screens only use useDb() and mutate(); this file
// decides where the data lives:
//   demo  - the sample academy, kept in this browser's localStorage.
//   cloud - a real center in Supabase, shared across devices (see cloud.ts).
// Both modes can be used from the same site: the demo buttons on the sign-in
// page always open the demo, real accounts always use Supabase.

import { useSyncExternalStore } from "react";
import type { Db, FileRef, Material, Submission, User } from "./types";
import { DB_VERSION, demoMaterials, emptyDb, seedDb } from "./seed";
import { demoFiles, downloadBlob, fileProblem, fileType, safeName, toRef } from "./files";
import { today } from "./dates";
import { hashPassword } from "./hash";
import * as cloud from "./cloud";
import { canWrite, roleOf } from "./roles";
import { cleanReference, newId, paidForEnrollment, pendingInstaPay, round2 } from "./logic";

export type Mode = "demo" | "cloud";

const DB_KEY = "classcollect.demo.db";
const USER_KEY = "classcollect.demo.user";

// Defined before the demo data loads (migrate() uses it).
export const DEMO_ACCOUNTS = {
  staff: { email: "demo@classcollect.app", password: "Demo@ClassCollect2026" },
  student: { email: "student@classcollect.app", password: "Demo@Student2026" },
  instructor: { email: "instructor@classcollect.app", password: "Demo@Teacher2026" },
};

// ---------------------------------------------------------------- tiny observable state

interface State {
  mode: Mode | null;
  db: Db;
  user: User | null;
  /** True while a saved cloud session is being restored. */
  loading: boolean;
  /** True after opening a password-reset link: show "choose a new password". */
  recovery: boolean;
  /** Number of cloud writes still in flight. */
  saving: number;
  /** Last cloud error, shown to the user. */
  syncError: string | null;
  /** A message for the sign-in page, e.g. after opening an email link. */
  notice: cloud.InitResult["notice"];
}

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  emit();
}

// ---------------------------------------------------------------- demo storage

function loadDemo(): Db {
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
  saveDemo(fresh);
  return fresh;
}

/** Bring data saved by an older version of the demo up to date. */
function migrate(d: Db): Db {
  // InstaPay arrived after the first demo version.
  if (!d.paymentRequests) {
    d.paymentRequests = [];
    d.center.instapay ??= { enabled: true, address: "nilebridge.demo@instapay", accountName: "Nile Bridge Training (demo)", phone: "", link: "" };
  }
  // Course material arrived later still.
  if (!d.materials) {
    Object.assign(d, demoMaterials(today(), d.enrollments));
    const mona = d.instructors.find((i) => i.id === "ins_mona");
    if (mona) Object.assign(mona, { email: DEMO_ACCOUNTS.instructor.email, portal: "active", portalPassword: hashPassword(DEMO_ACCOUNTS.instructor.password) });
  }
  for (const s of d.students) {
    if (s.id === "stu_dina" && !s.portalPassword) s.portalPassword = hashPassword("Demo@Student2026");
    if (s.portal === "active" && !s.portalPassword) s.portal = "invited";
  }
  return d;
}

function saveDemo(db: Db) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {
    /* storage full or disabled: keep working in memory */
  }
}

function savedDemoUser(): User | null {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || "null");
  } catch {
    return null;
  }
}

const demoUser = savedDemoUser();
let state: State = {
  mode: demoUser ? "demo" : null,
  db: demoUser ? loadDemo() : emptyDb(),
  user: demoUser,
  loading: cloud.enabled,
  recovery: false,
  saving: 0,
  syncError: null,
  notice: null,
};

// ---------------------------------------------------------------- hooks used by screens

export function useDb(): Db {
  return useSyncExternalStore(subscribe, () => state.db);
}
export function getDb(): Db {
  return state.db;
}
export function useUser(): User | null {
  return useSyncExternalStore(subscribe, () => state.user);
}
export function useAppState(): State {
  return useSyncExternalStore(subscribe, () => state);
}
export const isCloudConfigured = cloud.enabled;

/** Apply a change to a copy of the database, then save and re-render. */
export function mutate(fn: (draft: Db) => void) {
  const prev = state.db;
  const draft = structuredClone(prev);
  fn(draft);
  if (state.mode === "cloud") {
    // Check the role before showing the change; the database checks again.
    const changes = cloud.diff(prev, draft);
    const denied = deniedBy(changes);
    if (denied) {
      set({ syncError: denied });
      return;
    }
    set({ db: draft });
    queueSave(changes);
    return;
  }
  set({ db: draft });
  if (state.mode === "demo") saveDemo(draft);
}

/** Why the signed-in user's role can't make these changes, or null if it can. */
function deniedBy(ch: cloud.Changes): string | null {
  if (cloud.isEmpty(ch)) return null;
  const role = roleOf(state.db, state.user);
  const prevIds = (col: cloud.Changes["upserts"][number]["collection"]) => new Set((state.db[col] as { id: string }[]).map((r) => r.id));
  for (const u of ch.upserts) {
    const existing = prevIds(u.collection);
    for (const r of u.rows) {
      if (!canWrite(role, u.collection, existing.has(r.id) ? "update" : "insert")) return "Your role doesn't allow this change.";
    }
  }
  for (const d of ch.deletes) if (!canWrite(role, d.collection, "delete")) return "Your role doesn't allow this change.";
  if (ch.center) {
    const { nextReceiptNo: _a, ...before } = state.db.center;
    const { nextReceiptNo: _b, ...after } = ch.center;
    if (before.plan !== after.plan && role !== "owner") return "Only an owner can change the plan.";
    if (JSON.stringify(before) !== JSON.stringify(after) && role !== "owner" && role !== "admin") return "Your role doesn't allow this change.";
  }
  return null;
}

export function resetDemo() {
  if (state.mode !== "demo") return;
  const fresh = seedDb();
  saveDemo(fresh);
  demoFiles.clear();
  set({ db: fresh });
}

// ---------------------------------------------------------------- cloud saving

let chain: Promise<void> = Promise.resolve();

/** Counts local edits, so a background refresh never overwrites one. */
let edits = 0;

function queueSave(changes: cloud.Changes) {
  if (cloud.isEmpty(changes)) return;
  edits++;
  set({ saving: state.saving + 1, syncError: null });
  chain = chain
    .then(() => cloud.save(changes))
    .then(() => set({ saving: state.saving - 1 }))
    .catch(async (e: unknown) => {
      set({ saving: state.saving - 1, syncError: cloud.describeError(e) });
      // The screen showed a change that didn't reach the server: load the truth.
      await reload().catch(() => undefined);
    });
}

/** Re-read the signed-in user's center from Supabase. */
async function reload(background = false): Promise<boolean> {
  const startedAt = edits;
  const access = await cloud.claim();
  if (!access) {
    await endCloudSession(null);
    return false;
  }
  const db = await cloud.loadDb(access);
  // Ignore the result if the user signed out meanwhile.
  if (state.mode !== "cloud") return false;
  if (background && (edits !== startedAt || state.saving > 0)) return false;
  set({ db, user: access.user });
  return true;
}

async function endCloudSession(message: string | null) {
  await cloud.signOut().catch(() => undefined);
  set({ mode: null, db: emptyDb(), user: null, saving: 0, syncError: message });
}

// Pick up changes made by colleagues (or by the center, for students) when
// the tab comes back into view.
if (typeof document !== "undefined") {
  const refresh = () => {
    if (document.visibilityState === "visible" && state.mode === "cloud" && state.saving === 0) {
      reload(true).catch(() => undefined);
    }
  };
  document.addEventListener("visibilitychange", refresh);
  // New InstaPay payments and colleagues' changes show up without a reload.
  setInterval(refresh, 60_000);
}

// ---------------------------------------------------------------- start-up

async function startCloud() {
  if (!cloud.enabled) return;
  try {
    const { session, recovery, notice, fromLink } = await cloud.init(() => {
      // Signed out in another tab, or the session expired.
      if (state.mode === "cloud") set({ mode: null, db: emptyDb(), user: null });
    });
    set({ notice });
    // An email link always wins over a demo left open in this browser.
    if (session && fromLink && state.mode === "demo") {
      localStorage.removeItem(USER_KEY);
      set({ mode: null, db: emptyDb(), user: null });
    }
    if (session && state.mode !== "demo") {
      set({ mode: "cloud", recovery });
      await reload();
    }
  } catch (e) {
    set({ mode: null, db: emptyDb(), user: null, syncError: cloud.describeError(e) });
  }
  set({ loading: false });
}
startCloud();

// ---------------------------------------------------------------- demo accounts


function startDemo(user: User, db?: Db) {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  set({ mode: "demo", db: db ?? loadDemo(), user, syncError: null, recovery: false });
}

/** Local demo sign-in. Returns true when the credentials belong to the demo. */
function demoSignIn(email: string, password: string): boolean {
  if (email === DEMO_ACCOUNTS.staff.email && password === DEMO_ACCOUNTS.staff.password) {
    startDemo({ kind: "staff", staffId: "stf_owner" });
    return true;
  }
  // Students invited inside the demo (only when there is no real backend).
  if (!cloud.enabled || email === DEMO_ACCOUNTS.student.email) {
    const db = loadDemo();
    const s = db.students.find((x) => x.email.trim().toLowerCase() === email && x.portal === "active");
    if (s?.portalPassword && s.portalPassword === hashPassword(password)) {
      startDemo({ kind: "student", studentId: s.id }, db);
      return true;
    }
  }
  if (!cloud.enabled || email === DEMO_ACCOUNTS.instructor.email) {
    const db = loadDemo();
    const i = db.instructors.find((x) => x.email.trim().toLowerCase() === email && x.portal === "active");
    if (i?.portalPassword && i.portalPassword === hashPassword(password)) {
      startDemo({ kind: "instructor", instructorId: i.id }, db);
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------- sign in / sign up / sign out
// Errors are English keys for t().

const NOT_LINKED = "This account isn't linked to a training center. Ask your center to invite you, or create a new center.";

export async function signIn(email: string, password: string, captchaToken?: string): Promise<string | null> {
  const e = email.trim().toLowerCase();
  if (demoSignIn(e, password)) return null;
  if (!cloud.enabled) return "Wrong email or password. In this demo, use one of the demo accounts below.";

  const err = await cloud.signIn(e, password, captchaToken);
  if (err) return err;
  return enterCloud();
}

async function enterCloud(): Promise<string | null> {
  set({ mode: "cloud", syncError: null });
  try {
    if (!(await reload())) return NOT_LINKED;
  } catch (x) {
    await endCloudSession(null);
    return cloud.describeError(x);
  }
  return null;
}

/** Same rule as the Supabase project: at least 8 characters, letters and numbers. */
export function passwordProblem(pw: string): string | null {
  if (pw.length < 8) return "Use at least 8 characters for your password.";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Use both letters and numbers in your password.";
  return null;
}

export type SignUpResult = { error: string } | { done: "signed-in" | "check-email" };

/** A new center owner creates their account and center. */
export async function signUpCenter(f: { centerName: string; name: string; email: string; password: string; lang: string }, captchaToken?: string): Promise<SignUpResult> {
  if (!cloud.enabled) return { error: "This is a demo, so new centers can't be created yet. Use the demo account to explore." };
  const weak = passwordProblem(f.password);
  if (weak) return { error: weak };
  return finishSignUp(await cloud.signUp(f.email.trim().toLowerCase(), f.password, {
    center_name: f.centerName.trim(), full_name: f.name.trim(), lang: f.lang,
  }, captchaToken));
}

/**
 * Someone a center invited (a student or a staff member) creates their
 * account. Without a real backend this uses the in-browser demo.
 */
export async function signUpInvited(email: string, password: string, captchaToken?: string): Promise<SignUpResult> {
  const e = email.trim().toLowerCase();
  const weak = passwordProblem(password);
  if (weak) return { error: weak };
  if (cloud.enabled) return finishSignUp(await cloud.signUp(e, password, {}, captchaToken));

  const db = loadDemo();
  const ins = db.instructors.find((x) => x.email.trim().toLowerCase() === e && x.portal && x.portal !== "none");
  if (ins) {
    if (ins.portal === "active") return { error: "This email already has an account. Sign in instead." };
    ins.portal = "active";
    ins.portalPassword = hashPassword(password);
    saveDemo(db);
    startDemo({ kind: "instructor", instructorId: ins.id }, db);
    return { done: "signed-in" };
  }
  const s = db.students.find((x) => x.email.trim().toLowerCase() === e);
  if (!s || s.portal === "none") return { error: "There is no invitation for this email. Ask your training center to invite you to the portal." };
  if (s.portal === "active") return { error: "This email already has an account. Sign in instead." };
  s.portal = "active";
  s.portalPassword = hashPassword(password);
  saveDemo(db);
  startDemo({ kind: "student", studentId: s.id }, db);
  return { done: "signed-in" };
}

async function finishSignUp(r: cloud.SignUpOutcome): Promise<SignUpResult> {
  if ("error" in r || r.done === "check-email") return r;
  const err = await enterCloud();
  return err ? { error: err } : { done: "signed-in" };
}

export async function requestPasswordReset(email: string, captchaToken?: string): Promise<string | null> {
  return cloud.requestPasswordReset(email.trim().toLowerCase(), captchaToken);
}

export async function setNewPassword(password: string): Promise<string | null> {
  const weak = passwordProblem(password);
  if (weak) return weak;
  // The page shows "Password changed" until the user continues (finishRecovery).
  return cloud.updatePassword(password);
}

export function finishRecovery() {
  set({ recovery: false });
}

export function signOut() {
  if (state.mode === "cloud") {
    endCloudSession(null);
    return;
  }
  localStorage.removeItem(USER_KEY);
  set({ mode: null, db: emptyDb(), user: null });
}

/**
 * A student reports an InstaPay transfer. Returns an error key or null.
 * The server repeats every check; the demo applies them here.
 */
export async function submitInstaPay(r: { enrollmentId: string; amount: number; reference: string; senderName: string; paidAt: string }): Promise<string | null> {
  const ref = cleanReference(r.reference);
  if (!/^[A-Z0-9-]{4,40}$/.test(ref)) return "Enter the transaction reference from your InstaPay receipt (letters and numbers only).";
  if (!(r.amount > 0) || Math.round(r.amount * 100) !== r.amount * 100) return "Enter a valid amount.";
  const u = state.user;
  if (u?.kind !== "student") return "Something went wrong. Please try again.";
  if (state.mode === "cloud") {
    const err = await cloud.submitPayment({ ...r, reference: ref });
    if (!err) await reload().catch(() => undefined);
    return err;
  }
  const db = state.db;
  const e = db.enrollments.find((x) => x.id === r.enrollmentId && x.studentId === u.studentId);
  if (!e) return "Something went wrong. Please try again.";
  if (db.paymentRequests.some((x) => x.reference === ref && x.status !== "rejected")) return "This transaction reference was already submitted.";
  if (r.amount > round2(e.agreedPrice - paidForEnrollment(db, e.id) - pendingInstaPay(db, e.id)) + 0.005) return "The amount is more than the remaining balance.";
  mutate((d) => d.paymentRequests.push({
    id: newId("prq"), studentId: u.studentId, enrollmentId: e.id, amount: r.amount, reference: ref,
    senderName: r.senderName.trim().slice(0, 100), paidAt: r.paidAt, createdAt: new Date().toISOString(), status: "pending",
  }));
  return null;
}

// ---------------------------------------------------------------- course material
// Errors are English keys for t().

const OOPS = "Something went wrong. Please try again.";

/** Download a course file to this device. */
export async function openFile(ref: FileRef): Promise<string | null> {
  try {
    if (state.mode === "cloud") {
      const a = document.createElement("a");
      a.href = await cloud.fileLink(ref);
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
    } else {
      downloadBlob(await demoFiles.get(ref), ref.name);
    }
    return null;
  } catch (e) {
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}

/** Upload files into a folder; returns their references. Undoes itself on failure. */
async function putFiles(folder: string, files: File[]): Promise<FileRef[]> {
  const done: FileRef[] = [];
  try {
    for (const f of files) {
      const ref = toRef(folder + safeName(f.name), f);
      if (state.mode === "cloud") await cloud.uploadFile(ref.path, f, ref.type);
      else await demoFiles.put(ref.path, f);
      done.push(ref);
    }
    return done;
  } catch (e) {
    await dropFiles(done.map((r) => r.path));
    throw e;
  }
}

async function dropFiles(paths: string[]) {
  if (!paths.length) return;
  if (state.mode === "cloud") await cloud.removeFiles(paths).catch(() => undefined);
  else await demoFiles.remove(paths).catch(() => undefined);
}

function filesProblem(files: File[], kept: number): string | null {
  if (files.length + kept > 10) return "You can attach up to 10 files.";
  for (const f of files) {
    const p = fileProblem(f, state.mode !== "cloud");
    if (p) return p;
  }
  return null;
}

/**
 * An instructor posts (or edits) course material or an assignment.
 * `m.files` are the files kept; `add` are new ones to upload.
 */
export async function saveMaterialPost(m: Material, add: File[]): Promise<string | null> {
  const u = state.user;
  if (u?.kind !== "instructor") return OOPS;
  const bad = filesProblem(add, m.files.length);
  if (bad) return bad;
  const before = state.db.materials.find((x) => x.id === m.id);
  const removed = (before?.files ?? []).filter((f) => !m.files.some((k) => k.path === f.path)).map((f) => f.path);
  const folder = state.mode === "cloud" ? cloud.materialFolder(m.id) : `demo/${m.id}/`;
  let added: FileRef[] = [];
  try {
    added = await putFiles(folder, add);
    const now = new Date().toISOString();
    const post: Material = { ...m, files: [...m.files, ...added], instructorId: u.instructorId, createdAt: before?.createdAt ?? now, updatedAt: now };
    if (state.mode === "cloud") {
      await cloud.saveMaterial(post);
      await dropFiles(removed);
      await reload();
    } else {
      mutate((d) => {
        const i = d.materials.findIndex((x) => x.id === m.id);
        if (i >= 0) d.materials[i] = post; else d.materials.push(post);
      });
      await dropFiles(removed);
    }
    return null;
  } catch (e) {
    await dropFiles(added.map((r) => r.path));
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}

/** Remove a post, its files and the answers handed in (instructor, or an owner/admin). */
export async function deleteMaterialPost(id: string): Promise<string | null> {
  const db = state.db;
  const m = db.materials.find((x) => x.id === id);
  if (!m) return null;
  const answers = db.submissions.filter((x) => x.materialId === id);
  const paths = [...m.files, ...answers.flatMap((a) => a.files)].map((f) => f.path);
  try {
    if (state.mode === "cloud") {
      await cloud.removeFiles(paths);
      if (state.user?.kind === "instructor") {
        await cloud.deleteMaterial(id);
        await reload();
        return null;
      }
    } else {
      await demoFiles.remove(paths);
    }
    mutate((d) => {
      d.submissions = d.submissions.filter((x) => x.materialId !== id);
      d.materials = d.materials.filter((x) => x.id !== id);
    });
    return null;
  } catch (e) {
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}

/** An instructor grades an answer. */
export async function gradeAnswer(id: string, score: number | null, feedback: string): Promise<string | null> {
  if (state.user?.kind !== "instructor") return OOPS;
  const sub = state.db.submissions.find((x) => x.id === id);
  const mat = state.db.materials.find((x) => x.id === sub?.materialId);
  if (!sub || !mat) return OOPS;
  if (score !== null && (!(score >= 0) || score > (mat.maxScore ?? 0))) return "Enter a score between 0 and the maximum.";
  try {
    if (state.mode === "cloud") {
      await cloud.gradeSubmission(id, score, feedback.trim());
      await reload();
    } else {
      mutate((d) => {
        const x = d.submissions.find((y) => y.id === id)!;
        delete x.score;
        if (score !== null) x.score = score;
        x.feedback = feedback.trim().slice(0, 2000);
        x.gradedAt = new Date().toISOString();
      });
    }
    return null;
  } catch (e) {
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}

/** A student hands in (or replaces) their answer. `keep` are files already handed in. */
export async function handInAnswer(materialId: string, keep: FileRef[], add: File[], note: string): Promise<string | null> {
  const u = state.user;
  if (u?.kind !== "student") return OOPS;
  if (!keep.length && !add.length && !note.trim()) return "Add a file or a note before handing in.";
  const bad = filesProblem(add, keep.length);
  if (bad) return bad;
  const before = state.db.submissions.find((x) => x.materialId === materialId && x.studentId === u.studentId);
  if (before?.gradedAt) return "This answer was already graded, so it can't be changed.";
  const removed = (before?.files ?? []).filter((f) => !keep.some((k) => k.path === f.path)).map((f) => f.path);
  const folder = state.mode === "cloud" ? cloud.answerFolder(materialId, u.studentId) : `demo/${materialId}/${u.studentId}/`;
  let added: FileRef[] = [];
  try {
    added = await putFiles(folder, add);
    const files = [...keep, ...added];
    if (state.mode === "cloud") {
      await cloud.submitAssignment(materialId, files, note.trim());
      await dropFiles(removed);
      await reload();
    } else {
      const answer: Submission = { id: before?.id ?? newId("sub"), materialId, studentId: u.studentId, files, note: note.trim().slice(0, 2000), submittedAt: new Date().toISOString() };
      mutate((d) => {
        d.submissions = d.submissions.filter((x) => x.id !== answer.id);
        d.submissions.push(answer);
      });
      await dropFiles(removed);
    }
    return null;
  } catch (e) {
    await dropFiles(added.map((r) => r.path));
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}

export { fileType };

export function dismissSyncError() {
  set({ syncError: null, notice: null });
}

// In the demo, revoking a student's portal access (or deleting them) ends
// their session at once. In the cloud the database does this.
subscribe(() => {
  const u = state.user;
  if (state.mode === "demo" && u?.kind === "student") {
    const s = state.db.students.find((x) => x.id === u.studentId);
    if (!s || s.portal !== "active") signOut();
  }
  if (state.mode === "demo" && u?.kind === "instructor") {
    const i = state.db.instructors.find((x) => x.id === u.instructorId);
    if (!i || i.portal !== "active") signOut();
  }
});
