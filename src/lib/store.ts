// The app's data store. Screens only use useDb() and mutate(); this file
// decides where the data lives:
//   demo  - the sample academy, kept in this browser's localStorage.
//   cloud - a real center in Supabase, shared across devices (see cloud.ts).
// Both modes can be used from the same site: the demo buttons on the sign-in
// page always open the demo, real accounts always use Supabase.

import { useSyncExternalStore } from "react";
import { produce, setAutoFreeze } from "immer";
import type { AttendanceMark, Billing, CheckInResult, Db, FileRef, InstaPaySettings, Material, PaidPlan, PlanId, Platform, PlatformCenter, QrState, LiveClass, LiveJoin, ReportSummary, Session, Spot, Submission, SubscriptionRequest, User } from "./types";
import { DB_VERSION, DEMO_ZOOM, demoMaterials, demoTeaching, emptyDb, seedDb } from "./seed";
import { demoFiles, downloadBlob, fileProblem, fileType, safeName, toRef } from "./files";
import { addDays, addMonths, today } from "./dates";
import { hashPassword } from "./hash";
import * as cloud from "./cloud";
import { canWrite, roleOf } from "./roles";
import { activeStudents, materialAccess, cleanReference, instructorGroups, newId, paidForEnrollment, pendingInstaPay, PLANS, round2, studentLimit, subscriptionPeriod } from "./logic";
import { byId } from "./lookup";

// Screens never edit the store's data in place; skip the cost of freezing it.
setAutoFreeze(false);

export type Mode = "demo" | "cloud";

const DB_KEY = "classcollect.demo.db";
const USER_KEY = "classcollect.demo.user";
const PLATFORM_KEY = "classcollect.demo.platform";
const QR_KEY = "classcollect.demo.qr";
/** The demo academy's id in the demo ClassCollect admin page. */
const DEMO_CENTER = "demo";

// Defined before the demo data loads (migrate() uses it).
export const DEMO_ACCOUNTS = {
  staff: { email: "demo@classcollect.app", password: "Demo@ClassCollect2026" },
  student: { email: "student@classcollect.app", password: "Demo@Student2026" },
  instructor: { email: "instructor@classcollect.app", password: "Demo@Teacher2026" },
  admin: { email: "admin@classcollect.app", password: "Demo@Admin2026" },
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
  /** Number of cloud writes not yet saved (in flight or waiting for the connection). */
  saving: number;
  /** A save couldn't reach the server: changes wait and are retried. */
  offline: boolean;
  /** Last cloud error, shown to the user. */
  syncError: string | null;
  /** A message for the sign-in page, e.g. after opening an email link. */
  notice: cloud.InitResult["notice"];
  /** Paying ClassCollect for a plan: owners and admins of a center only. */
  billing: Billing | null;
  /** The ClassCollect admin page: only for people who run ClassCollect. */
  platform: Platform | null;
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
    const mona = byId(d.instructors, "ins_mona");
    if (mona) Object.assign(mona, { email: DEMO_ACCOUNTS.instructor.email, portal: "active", portalPassword: hashPassword(DEMO_ACCOUNTS.instructor.password) });
  }
  // Instructor tools (tests, clock-ins, reports) arrived later still.
  if (!d.shifts) {
    const extra = demoTeaching(today(), d.enrollments);
    d.materials.push(...extra.materials.filter((m) => !d.materials.some((x) => x.id === m.id)));
    d.submissions.push(...extra.submissions);
    d.shifts = extra.shifts;
    d.reports = [];
    const g = byId(d.groups, "grp_icdlB");
    if (g?.instructorId === "ins_omar") g.instructorId = "ins_mona";
  }
  // Online classes moved to Zoom: give the demo groups their example links once.
  if (!d.groups.some((g) => "meetingUrl" in g)) for (const g of d.groups) if (g.id in DEMO_ZOOM) g.meetingUrl = DEMO_ZOOM[g.id];
  // WhatsApp reminders arrived later still.
  if (!d.reminders) d.reminders = [];
  // Paid plans got an end date when subscriptions arrived.
  if (d.center.plan !== "free" && !d.center.paidUntil) d.center.paidUntil = addDays(today(), 12);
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

// ---------------------------------------------------------------- demo ClassCollect account
// In the demo, the ClassCollect side (its InstaPay account and the academy's
// subscription payments) is kept in this browser too.

interface DemoPlatform {
  instapay: InstaPaySettings;
  requests: SubscriptionRequest[];
  whatsapp?: PlatformCenter["whatsapp"];
}

function freshDemoPlatform(): DemoPlatform {
  const T = today();
  const to = addDays(T, 12);
  const from = addMonths(addDays(to, 1), -1);
  return {
    instapay: { enabled: true, address: "classcollect.demo@instapay", accountName: "ClassCollect (demo)", phone: "", link: "" },
    requests: [{
      id: "spr_demo1", centerId: DEMO_CENTER, plan: "starter", months: 1, amount: PLANS.starter.price,
      reference: "IPN-DEMO-58120", senderName: "Nile Bridge Training", paidAt: addDays(from, -1),
      createdAt: `${addDays(from, -1)}T09:12:00.000Z`, status: "approved", reviewedAt: `${addDays(from, -1)}T11:40:00.000Z`,
      periodFrom: from, periodTo: to,
    }],
  };
}

function loadDemoPlatform(): DemoPlatform {
  try {
    const raw = localStorage.getItem(PLATFORM_KEY);
    if (raw) return JSON.parse(raw) as DemoPlatform;
  } catch {
    /* start again */
  }
  const fresh = freshDemoPlatform();
  saveDemoPlatform(fresh);
  return fresh;
}

function saveDemoPlatform(p: DemoPlatform) {
  try {
    localStorage.setItem(PLATFORM_KEY, JSON.stringify(p));
  } catch {
    /* keep working in memory */
  }
}

const newestFirst = (a: SubscriptionRequest, b: SubscriptionRequest) => b.createdAt.localeCompare(a.createdAt);

function demoViews(db: Db, user: User | null): Pick<State, "billing" | "platform"> {
  const p = loadDemoPlatform();
  const role = roleOf(db, user);
  return {
    billing: role === "owner" || role === "admin"
      ? { instapay: p.instapay.enabled ? p.instapay : undefined, requests: p.requests.filter((r) => r.centerId === DEMO_CENTER).sort(newestFirst) }
      : null,
    platform: user?.kind === "platform"
      ? {
          settings: { instapay: p.instapay },
          centers: [{
            id: DEMO_CENTER, name: db.center.name, phone: db.center.phone, plan: db.center.plan, paidUntil: db.center.paidUntil,
            createdAt: "2025-09-01T08:00:00.000Z", activeStudents: activeStudents(db),
            owners: db.staff.filter((s) => s.role === "owner" && s.status === "active").map((s) => ({ name: s.name, email: s.email })),
            whatsapp: p.whatsapp ?? { phoneId: "100000000000001", phone: "+20 100 000 0100", limit: 250, enabled: true, conversations: 34, costUsd: 1.92 },
          }],
          requests: p.requests.map((r) => ({ ...r, centerName: db.center.name })).sort(newestFirst),
        }
      : null,
  };
}

const demoUser = savedDemoUser();
const demoDb = demoUser ? loadDemo() : emptyDb();
let state: State = {
  mode: demoUser ? "demo" : null,
  db: demoDb,
  user: demoUser,
  loading: cloud.enabled,
  recovery: false,
  saving: 0,
  offline: false,
  syncError: null,
  notice: null,
  ...(demoUser ? demoViews(demoDb, demoUser) : { billing: null, platform: null }),
};

// In the demo, another tab of the same browser (say, the instructor's QR on
// one tab and the student on another) may change the data: pick that up.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== DB_KEY || !e.newValue || state.mode !== "demo") return;
    try {
      const d = JSON.parse(e.newValue) as Db;
      if (d.version === DB_VERSION) set({ db: migrate(d) });
    } catch {
      /* ignore a half-written value */
    }
  });
}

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
export function useBilling(): Billing | null {
  return useSyncExternalStore(subscribe, () => state.billing);
}
export function usePlatform(): Platform | null {
  return useSyncExternalStore(subscribe, () => state.platform);
}

/**
 * Apply a change to a copy of the database, then save and re-render.
 * Returns false (and shows why) when the change isn't allowed.
 */
export function mutate(fn: (draft: Db) => void): boolean {
  const prev = state.db;
  // Only what fn changes is copied, so a big center's other records keep
  // their identity (cloud.diff and the lookups in lookup.ts rely on it).
  const draft = produce(prev, (d) => { fn(d as Db); });
  // The plan's limit on active students (the database checks it too).
  if (state.user?.kind === "staff") {
    const after = activeStudents(draft);
    if (after > activeStudents(prev) && after > studentLimit(draft)) {
      set({ syncError: "You've reached your plan's limit of active students. Upgrade your plan in Settings → Subscription to add more." });
      return false;
    }
  }
  if (state.mode === "cloud") {
    // Check the role before showing the change; the database checks again.
    const changes = cloud.diff(prev, draft);
    const denied = deniedBy(changes);
    if (denied) {
      set({ syncError: denied });
      return false;
    }
    set({ db: draft });
    queueSave(changes);
    return true;
  }
  set({ db: draft });
  if (state.mode === "demo") saveDemo(draft);
  return true;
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
    // The plan only changes when ClassCollect approves a payment.
    if (before.plan !== after.plan || before.paidUntil !== after.paidUntil) return "Your role doesn't allow this change.";
    if (JSON.stringify(before) !== JSON.stringify(after) && role !== "owner" && role !== "admin") return "Your role doesn't allow this change.";
  }
  return null;
}

export function resetDemo() {
  if (state.mode !== "demo") return;
  const fresh = seedDb();
  saveDemo(fresh);
  saveDemoPlatform(freshDemoPlatform());
  demoFiles.clear();
  localStorage.removeItem("classcollect.demo.whatsapp"); // see whatsapp.ts
  set({ db: fresh, ...demoViews(fresh, state.user) });
}

// ---------------------------------------------------------------- cloud saving


/** Counts local edits, so a background refresh never overwrites one. */
let edits = 0;

const pending: cloud.Changes[] = [];
let flushing = false;
let retry: number | undefined;

const isNetworkError = (e: unknown) => cloud.describeError(e).startsWith("Can't reach the server");

function queueSave(changes: cloud.Changes) {
  if (cloud.isEmpty(changes)) return;
  edits++;
  pending.push(changes);
  set({ saving: pending.length, syncError: null });
  void flush();
}

/**
 * Send waiting changes in order. On a bad connection they stay queued and are
 * retried (every 10 seconds and when the device comes back online), so nothing
 * typed while offline is lost. Saves are upserts and deletes, so a retry after
 * a request that did arrive is harmless.
 */
async function flush() {
  if (flushing || state.mode !== "cloud") return;
  flushing = true;
  window.clearTimeout(retry);
  try {
    while (pending.length) {
      try {
        await cloud.save(pending[0]);
        pending.shift();
        set({ saving: pending.length, offline: false });
      } catch (e) {
        if (isNetworkError(e)) {
          set({ offline: true, saving: pending.length });
          retry = window.setTimeout(() => void flush(), 10_000);
          return;
        }
        pending.shift();
        set({ saving: pending.length, offline: false, syncError: cloud.describeError(e) });
        // The screen showed a change that didn't reach the server: load the truth.
        await reload(false, true).catch(() => undefined);
      }
    }
  } finally {
    flushing = false;
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => void flush());
  // Closing the app with changes still waiting would lose them: ask first.
  window.addEventListener("beforeunload", (e) => {
    if (pending.length) e.preventDefault();
  });
}

/** How far the staff screen's copy has caught up (see cloud.loadChanges). */
let syncMark: cloud.SyncMark | null = null;

/**
 * Re-read the signed-in user's center from Supabase. Staff screens download
 * the whole center once, then only what changed; `full` downloads it all
 * again (after a save the server refused, to show the truth).
 */
async function reload(background = false, full = false): Promise<boolean> {
  const startedAt = edits;
  const access = await cloud.claim();
  const admin = await cloud.isAdmin();
  if (!access && !admin) {
    syncMark = null;
    await endCloudSession(null);
    return false;
  }
  let db = emptyDb();
  let mark: cloud.SyncMark | null = null;
  if (access) {
    const sameScreen = !full && syncMark && access.user.kind === "staff" && syncMark.centerId === access.centerId
      && state.user?.kind === "staff" && state.user.staffId === access.user.staffId;
    const fresh = (sameScreen ? await cloud.loadChanges(state.db, syncMark!) : null) ?? await cloud.loadAll(access);
    db = fresh.db;
    mark = fresh.mark;
  }
  const user: User = access ? access.user : { kind: "platform" };
  const role = roleOf(db, user);
  const billing = role === "owner" || role === "admin" ? await cloud.billing() : null;
  const platform = admin ? await cloud.platform() : null;
  // Ignore the result if the user signed out meanwhile.
  if (state.mode !== "cloud") return false;
  if (background && (edits !== startedAt || state.saving > 0)) return false;
  syncMark = mark;
  set({ db, user, billing, platform });
  return true;
}

async function endCloudSession(message: string | null) {
  syncMark = null;
  await cloud.signOut().catch(() => undefined);
  pending.length = 0;
  set({ mode: null, db: emptyDb(), user: null, saving: 0, offline: false, syncError: message, billing: null, platform: null });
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
  const d = db ?? loadDemo();
  set({ mode: "demo", db: d, user, syncError: null, recovery: false, ...demoViews(d, user) });
}

/** Local demo sign-in. Returns true when the credentials belong to the demo. */
function demoSignIn(email: string, password: string): boolean {
  if (email === DEMO_ACCOUNTS.staff.email && password === DEMO_ACCOUNTS.staff.password) {
    startDemo({ kind: "staff", staffId: "stf_owner" });
    return true;
  }
  if (email === DEMO_ACCOUNTS.admin.email && password === DEMO_ACCOUNTS.admin.password) {
    startDemo({ kind: "platform" });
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
    center_name: f.centerName.trim(), full_name: f.name.trim(), lang: f.lang, terms_accepted: new Date().toISOString(),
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
  if (cloud.enabled) return finishSignUp(await cloud.signUp(e, password, { terms_accepted: new Date().toISOString() }, captchaToken));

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
  // The next person starts on their own home page, not wherever this one was.
  if (location.hash && location.hash !== "#/") location.hash = "#/";
  if (state.mode === "cloud") {
    endCloudSession(null);
    return;
  }
  localStorage.removeItem(USER_KEY);
  set({ mode: null, db: emptyDb(), user: null, billing: null, platform: null });
}

// ---------------------------------------------------------------- subscriptions
// A center pays ClassCollect for a plan by InstaPay; a ClassCollect admin
// approves it. Errors are English keys for t(). The server repeats every check.

const REFERENCE_HINT = "Enter the transaction reference from your InstaPay receipt (letters and numbers only).";

/** An owner reports an InstaPay transfer to ClassCollect for a plan. */
export async function requestSubscription(r: { plan: PaidPlan; months: number; reference: string; senderName: string; paidAt: string }): Promise<string | null> {
  const ref = cleanReference(r.reference);
  if (!/^[A-Z0-9-]{4,40}$/.test(ref)) return REFERENCE_HINT;
  if (roleOf(state.db, state.user) !== "owner") return "Only an owner can pay for the subscription.";
  if (activeStudents(state.db) > PLANS[r.plan].maxStudents) return "You have more active students than this plan allows.";
  if (state.mode === "cloud") {
    const err = await cloud.requestSubscription({ ...r, reference: ref });
    if (!err) await reload().catch(() => undefined);
    return err;
  }
  const p = loadDemoPlatform();
  if (!p.instapay.enabled) return "Paying for a plan online isn't available yet. Please contact ClassCollect.";
  if (p.requests.some((x) => x.centerId === DEMO_CENTER && x.status === "pending")) return "A subscription payment is already waiting for ClassCollect to confirm it.";
  if (p.requests.some((x) => x.reference === ref && x.status !== "rejected")) return "This transaction reference was already submitted.";
  p.requests.push({
    id: newId("spr"), centerId: DEMO_CENTER, plan: r.plan, months: r.months, amount: PLANS[r.plan].price * r.months,
    reference: ref, senderName: r.senderName.trim().slice(0, 100), paidAt: r.paidAt, createdAt: new Date().toISOString(), status: "pending",
  });
  saveDemoPlatform(p);
  set(demoViews(state.db, state.user));
  return null;
}

/** A ClassCollect admin approves (the money arrived) or rejects a payment. */
export async function reviewSubscription(id: string, approve: boolean, note: string): Promise<string | null> {
  if (!state.platform) return OOPS;
  if (state.mode === "cloud") {
    const err = await cloud.reviewSubscription(id, approve, note.trim());
    await reload().catch(() => undefined);
    return err;
  }
  const p = loadDemoPlatform();
  const r = p.requests.find((x) => x.id === id);
  if (!r || r.status !== "pending") {
    set(demoViews(state.db, state.user));
    return "This payment was already reviewed. Your screen has been refreshed.";
  }
  r.reviewedAt = new Date().toISOString();
  if (approve) {
    const period = subscriptionPeriod(state.db.center, r.plan, r.months);
    mutate((d) => { d.center.plan = r.plan; d.center.paidUntil = period.to; });
    Object.assign(r, { status: "approved", periodFrom: period.from, periodTo: period.to });
    delete r.note;
  } else {
    r.status = "rejected";
    const n = note.trim().slice(0, 300);
    if (n) r.note = n;
  }
  saveDemoPlatform(p);
  set(demoViews(state.db, state.user));
  return null;
}

/** A ClassCollect admin sets a center's plan by hand (a free trial, a correction). */
export async function setCenterPlan(centerId: string, plan: PlanId, paidUntil: string | null): Promise<string | null> {
  if (!state.platform) return OOPS;
  if (plan !== "free" && !paidUntil) return "Choose the date the plan is paid until.";
  if (state.mode === "cloud") {
    const err = await cloud.setPlan(centerId, plan, plan === "free" ? null : paidUntil);
    await reload().catch(() => undefined);
    return err;
  }
  mutate((d) => {
    d.center.plan = plan;
    if (plan === "free") delete d.center.paidUntil;
    else d.center.paidUntil = paidUntil!;
  });
  set(demoViews(state.db, state.user));
  return null;
}

/** A ClassCollect admin connects a center's WhatsApp number ("" disconnects it). */
export async function connectWhatsApp(centerId: string, phoneId: string, phone: string, limit: number): Promise<string | null> {
  if (!state.platform) return OOPS;
  if (phoneId && !/^\d{5,30}$/.test(phoneId)) return "Enter the phone number ID from Meta (digits only).";
  if (state.mode === "cloud") {
    const err = await cloud.waDo("cc_wa_connect", { p_center: centerId, p_phone_id: phoneId, p_phone: phone, p_limit: limit });
    await reload().catch(() => undefined);
    return err;
  }
  const p = loadDemoPlatform();
  p.whatsapp = { phoneId: phoneId || undefined, phone, limit, enabled: true, conversations: 34, costUsd: 1.92 };
  saveDemoPlatform(p);
  set(demoViews(state.db, state.user));
  return null;
}

/** A ClassCollect admin sets the InstaPay account centers pay into. */
export async function savePlatformInstaPay(ip: InstaPaySettings): Promise<string | null> {
  if (!state.platform) return OOPS;
  const clean = { enabled: ip.enabled, address: ip.address.trim(), accountName: ip.accountName.trim(), phone: ip.phone.trim(), link: ip.link.trim() };
  if (clean.enabled && !clean.address) return "Enter your InstaPay address to accept payments.";
  if (clean.link && !clean.link.startsWith("https://ipn.eg/")) return "The payment link must start with https://ipn.eg/";
  if (state.mode === "cloud") {
    const err = await cloud.savePlatform(clean);
    await reload().catch(() => undefined);
    return err;
  }
  const p = loadDemoPlatform();
  p.instapay = clean;
  saveDemoPlatform(p);
  set(demoViews(state.db, state.user));
  return null;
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
  const before = byId(state.db.materials, m.id);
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
  const m = byId(db.materials, id);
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
  const sub = byId(state.db.submissions, id);
  const mat = byId(state.db.materials, sub?.materialId);
  if (!sub || !mat) return OOPS;
  if (score !== null && (!(score >= 0) || score > (mat.maxScore ?? 0))) return "Enter a score between 0 and the maximum.";
  try {
    if (state.mode === "cloud") {
      await cloud.gradeSubmission(id, score, feedback.trim());
      await reload();
    } else {
      mutate((d) => {
        const x = byId(d.submissions, id)!;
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

// ---------------------------------------------------------------- instructor tools

/** An instructor clocks in (true) or out (false). The server stamps the time. */
export async function clock(pIn: boolean): Promise<string | null> {
  const u = state.user;
  if (u?.kind !== "instructor") return OOPS;
  try {
    if (state.mode === "cloud") {
      await cloud.clock(pIn);
      await reload();
      return null;
    }
    const now = new Date();
    const open = state.db.shifts.find((s) => s.instructorId === u.instructorId && s.end === null);
    if (pIn) {
      if (open && now.getTime() - Date.parse(open.start) <= 16 * 3600000) return "You're already clocked in. Your screen has been refreshed.";
      mutate((d) => {
        const o = open && byId(d.shifts, open.id);
        if (o) { o.end = new Date(Date.parse(o.start) + 16 * 3600000).toISOString(); o.note = "Closed automatically after 16 hours"; }
        d.shifts.push({ id: newId("sft"), instructorId: u.instructorId, start: now.toISOString(), end: null });
      });
    } else {
      if (!open) return "You aren't clocked in. Your screen has been refreshed.";
      if (now.getTime() - Date.parse(open.start) > 24 * 3600000) return "This shift is longer than 24 hours. Ask your center to correct it.";
      mutate((d) => { byId(d.shifts, open.id)!.end = now.toISOString(); });
    }
    return null;
  } catch (e) {
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}

/** An instructor enters (or clears, with null) students' scores for a test. */
export async function saveTestScores(materialId: string, scores: Record<string, number | null>): Promise<string | null> {
  if (state.user?.kind !== "instructor") return OOPS;
  const mat = state.db.materials.find((m) => m.id === materialId && m.kind === "test");
  if (!mat) return OOPS;
  for (const v of Object.values(scores)) {
    if (v !== null && (!(v >= 0) || v > (mat.maxScore ?? 0) || Math.round(v * 100) !== v * 100)) return "Enter a score between 0 and the maximum.";
  }
  if (!Object.keys(scores).length) return null;
  try {
    if (state.mode === "cloud") {
      await cloud.saveScores(materialId, scores);
      await reload();
      return null;
    }
    const now = new Date().toISOString();
    mutate((d) => {
      for (const [sid, v] of Object.entries(scores)) {
        const id = `sub_t_${materialId}_${sid}`;
        d.submissions = d.submissions.filter((x) => !(x.materialId === materialId && x.studentId === sid));
        if (v !== null) d.submissions.push({ id, materialId, studentId: sid, files: [], note: "", submittedAt: now, score: v, feedback: "", gradedAt: now });
      }
    });
    return null;
  } catch (e) {
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}

/** An instructor saves a student's monthly report (and whether the student can see it). */
export async function saveStudentReport(p: { studentId: string; month: string; comment: string; published: boolean; summary: ReportSummary }): Promise<string | null> {
  const u = state.user;
  if (u?.kind !== "instructor") return OOPS;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(p.month)) return OOPS;
  const mine = instructorGroups(state.db, u.instructorId).map((g) => g.id);
  if (!state.db.enrollments.some((e) => e.studentId === p.studentId && mine.includes(e.groupId))) return "This student isn't in any of your groups.";
  const comment = p.comment.trim().slice(0, 4000);
  try {
    if (state.mode === "cloud") {
      await cloud.saveReport({ ...p, comment });
      await reload();
      return null;
    }
    const id = `rep_${u.instructorId}_${p.studentId}_${p.month}`;
    const now = new Date().toISOString();
    mutate((d) => {
      const old = byId(d.reports, id);
      d.reports = d.reports.filter((r) => r.id !== id);
      d.reports.push({ id, studentId: p.studentId, instructorId: u.instructorId, month: p.month, comment, published: p.published,
        summary: p.summary, createdAt: old?.createdAt ?? now, updatedAt: now });
    });
    return null;
  } catch (e) {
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
    const s = byId(state.db.students, u.studentId);
    if (!s || s.portal !== "active") signOut();
  }
  if (state.mode === "demo" && u?.kind === "instructor") {
    const i = byId(state.db.instructors, u.instructorId);
    if (!i || i.portal !== "active") signOut();
  }
});

// ---------------------------------------------------------------- QR attendance
// The real check-in runs in the database (cc_qr_* in supabase/schema.sql); the
// demo below follows the same rules in this browser.

interface DemoQr {
  id: string;
  groupId: string;
  date: string;
  sessionId: string;
  secret: string;
  instructorId: string;
  lateAfter: number;
  openedAt: number;
  closedAt?: number;
  place?: { lat: number; lng: number; radius: number };
  farTries?: number;
}

const QR_STEP = 20_000; // the code changes every 20 seconds
const QR_OPEN_FOR = 3 * 3600_000; // a QR left open stops working after 3 hours
let demoAttempts: number[] = [];

function demoQrs(): DemoQr[] {
  try {
    return JSON.parse(localStorage.getItem(QR_KEY) || "[]") as DemoQr[];
  } catch {
    return [];
  }
}
function saveDemoQrs(list: DemoQr[]) {
  localStorage.setItem(QR_KEY, JSON.stringify(list.filter((q) => Date.now() - q.openedAt < 2 * 86400_000)));
}
const qrWindow = (t: number) => Math.floor(t / QR_STEP);
const qrCode = (secret: string, w: number) => String(parseInt(hashPassword(secret + ":" + w), 36) % 1_000_000).padStart(6, "0");
const qrLive = (q: DemoQr, t = Date.now()) => !q.closedAt && t - q.openedAt <= QR_OPEN_FOR;

function demoQrState(q: DemoQr): QrState {
  const t = Date.now();
  return {
    id: q.id, groupId: q.groupId, date: q.date, sessionId: q.sessionId, lateAfter: q.lateAfter,
    radius: q.place?.radius ?? null, farTries: q.farTries ?? 0,
    openedAt: new Date(q.openedAt).toISOString(), closed: !qrLive(q, t),
    code: qrLive(q, t) ? qrCode(q.secret, qrWindow(t)) : null,
    changesAt: (qrWindow(t) + 1) * QR_STEP, now: t,
    marks: byId(state.db.sessions, q.sessionId)?.marks ?? {},
  };
}

/** Save attendance marks in the demo whoever is signed in (the database does this for real accounts). */
function demoSetMarks(sessionId: string, fn: (s: Session) => void) {
  const draft = structuredClone(state.db);
  const s = byId(draft.sessions, sessionId);
  if (!s) return;
  fn(s);
  set({ db: draft });
  saveDemo(draft);
}

function myGroups(): string[] {
  const u = state.user;
  return u?.kind === "instructor" ? instructorGroups(state.db, u.instructorId).map((g) => g.id) : [];
}

/** An instructor starts (or goes back to) the QR check-in for a group's class today. */
export async function openQrAttendance(groupId: string, lateAfter: number, place?: { lat: number; lng: number; radius: number }): Promise<QrState | string> {
  const u = state.user;
  if (u?.kind !== "instructor") return "Only instructors take QR attendance.";
  if (!myGroups().includes(groupId)) return "You don't teach this group.";
  const date = today();
  try {
    if (state.mode === "cloud") return await cloud.qrOpen(groupId, date, lateAfter, place);
    const list = demoQrs();
    const open = list.find((q) => q.groupId === groupId && q.date === date && qrLive(q));
    if (open) return demoQrState(open);
    let session = state.db.sessions.find((s) => s.groupId === groupId && s.date === date);
    if (!session) {
      session = { id: newId("ses"), groupId, date, marks: {} };
      const draft = structuredClone(state.db);
      draft.sessions.push(session);
      set({ db: draft });
      saveDemo(draft);
    }
    const q: DemoQr = { id: newId("qr"), groupId, date, sessionId: session.id, secret: newId("sec") + Math.random().toString(36).slice(2),
      instructorId: u.instructorId, lateAfter, openedAt: Date.now(), place };
    saveDemoQrs([...list, q]);
    return demoQrState(q);
  } catch (e) {
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}

/** The current code and who has checked in. */
export async function qrAttendanceState(id: string): Promise<QrState | string> {
  try {
    if (state.mode === "cloud") return await cloud.qrState(id);
    const q = demoQrs().find((x) => x.id === id);
    return q && myGroups().includes(q.groupId) ? demoQrState(q) : OOPS;
  } catch (e) {
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}

/** The instructor finishes: the QR stops working and, if asked, the rest are marked absent. */
export async function closeQrAttendance(id: string, markAbsent: boolean): Promise<QrState | string> {
  try {
    let result: QrState;
    if (state.mode === "cloud") {
      result = await cloud.qrClose(id, markAbsent);
    } else {
      const list = demoQrs();
      const q = list.find((x) => x.id === id);
      if (!q || !myGroups().includes(q.groupId)) return OOPS;
      q.closedAt ??= Date.now();
      saveDemoQrs(list);
      if (markAbsent) {
        const ids = state.db.enrollments.filter((e) => e.groupId === q.groupId && e.status === "active").map((e) => e.studentId);
        demoSetMarks(q.sessionId, (s) => { for (const sid of ids) s.marks[sid] ??= "absent"; });
      }
      result = demoQrState(q);
    }
    if (state.mode === "cloud") await reload();
    return result;
  } catch (e) {
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}

/** A student checks in with the code from the QR (or typed in). */
export async function checkInWithCode(raw: string, spot?: Spot): Promise<CheckInResult | string> {
  const u = state.user;
  if (u?.kind !== "student") return "Sign in with your student account to check in.";
  const code = raw.replace(/\D/g, "");
  try {
    if (state.mode === "cloud") {
      const r = await cloud.qrCheckIn(code, spot);
      if (r.ok) await reload();
      return r;
    }
    const t = Date.now();
    demoAttempts = demoAttempts.filter((a) => t - a < 10 * 60_000);
    if (demoAttempts.length >= 8) return { ok: false, reason: "slow_down" };
    const mine = new Set(state.db.enrollments.filter((e) => e.studentId === u.studentId && e.status === "active").map((e) => e.groupId));
    const open = demoQrs().filter((q) => qrLive(q, t) && mine.has(q.groupId));
    if (!open.length) return { ok: false, reason: "not_open" };
    const w = qrWindow(t);
    const fits = (x: DemoQr) => code === qrCode(x.secret, w) || code === qrCode(x.secret, w - 1)
      || (!!x.place && !!spot && (code === qrCode(x.secret, w - 2) || code === qrCode(x.secret, w - 3)));
    const q = code.length === 6 ? open.find(fits) : undefined;
    if (!q) {
      demoAttempts.push(t);
      return { ok: false, reason: "wrong" };
    }
    const cur = byId(state.db.sessions, q.sessionId)?.marks[u.studentId];
    if (cur === "present" || cur === "late") return { ok: true, already: true, mark: cur, groupId: q.groupId, date: q.date };
    if (q.place) {
      if (!spot) return { ok: false, reason: "need_location" };
      if (!(spot.acc >= 0 && spot.acc <= 1000)) return { ok: false, reason: "rough_location" };
      const d = distanceM(q.place.lat, q.place.lng, spot.lat, spot.lng);
      if (d > q.place.radius + Math.min(spot.acc, q.place.radius)) {
        const list = demoQrs();
        const x = list.find((y) => y.id === q.id);
        if (x) { x.farTries = (x.farTries ?? 0) + 1; saveDemoQrs(list); }
        return { ok: false, reason: "too_far", distance: Math.round(d) };
      }
    }
    const mark: AttendanceMark = q.lateAfter > 0 && t > q.openedAt + q.lateAfter * 60_000 ? "late" : "present";
    demoSetMarks(q.sessionId, (s) => { s.marks[u.studentId] = mark; });
    return { ok: true, already: false, mark, groupId: q.groupId, date: q.date };
  } catch (e) {
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}

/** Distance in metres between two points (haversine), as the database works it out. */
function distanceM(lat1: number, lng1: number, lat2: number, lng2: number) {
  const r = (x: number) => (x * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

// ---------------------------------------------------------------- online classes

const LIVE_KEY = "classcollect.demo.live";
interface DemoLive { id: string; groupId: string; date: string; sessionId: string; startedAt: number; endedAt?: number }
const LIVE_FOR = 4 * 3600_000;
function demoLives(): DemoLive[] {
  try { return JSON.parse(localStorage.getItem(LIVE_KEY) || "[]") as DemoLive[]; } catch { return []; }
}
function saveDemoLives(list: DemoLive[]) {
  localStorage.setItem(LIVE_KEY, JSON.stringify(list.filter((l) => Date.now() - l.startedAt < 2 * 86400_000)));
}
const demoLiveOn = (l: DemoLive, t = Date.now()) => !l.endedAt && t - l.startedAt <= LIVE_FOR;
function demoLiveJson(l: DemoLive): LiveClass {
  const marks = byId(state.db.sessions, l.sessionId)?.marks ?? {};
  return { id: l.id, groupId: l.groupId, date: l.date, startedAt: new Date(l.startedAt).toISOString(), on: demoLiveOn(l),
    joined: Object.values(marks).filter((m) => m === "present" || m === "late").length };
}

/** An instructor starts (or goes back to) today's online class for a group. */
export async function startLiveClass(groupId: string): Promise<LiveClass | string> {
  const u = state.user;
  if (u?.kind !== "instructor") return "Only instructors start online classes.";
  if (!myGroups().includes(groupId)) return "You don't teach this group.";
  const date = today();
  if (!byId(state.db.groups, groupId)?.meetingUrl) return "Add the group's Zoom link first.";
  try {
    if (state.mode === "cloud") return await cloud.liveStart(groupId, date);
    const list = demoLives();
    const open = list.find((l) => l.groupId === groupId && demoLiveOn(l));
    if (open) return demoLiveJson(open);
    let session = state.db.sessions.find((s) => s.groupId === groupId && s.date === date);
    if (!session) {
      session = { id: newId("ses"), groupId, date, marks: {} };
      const draft = structuredClone(state.db);
      draft.sessions.push(session);
      set({ db: draft });
      saveDemo(draft);
    }
    const l: DemoLive = { id: newId("live"), groupId, date, sessionId: session.id, startedAt: Date.now() };
    saveDemoLives([...list, l]);
    return demoLiveJson(l);
  } catch (e) {
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}

/** The instructor ends the class for everyone. */
export async function endLiveClass(id: string): Promise<LiveClass | string> {
  try {
    if (state.mode === "cloud") {
      const r = await cloud.liveEnd(id);
      await reload();
      return r;
    }
    const list = demoLives();
    const l = list.find((x) => x.id === id);
    if (!l || !myGroups().includes(l.groupId)) return OOPS;
    l.endedAt ??= Date.now();
    saveDemoLives(list);
    return demoLiveJson(l);
  } catch (e) {
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}

/** A Zoom meeting link: https on zoom.us or zoom.com (company subdomains too). Matches cc_zoom_url. */
export const isZoomUrl = (u: string) => u === "" || (u.length <= 500 && /^https:\/\/([a-z0-9-]+\.)*zoom\.(us|com)(\/[^\s<>"]*)?$/i.test(u));

/** An instructor saves (or clears) the Zoom link for one of their groups. */
export async function setMeetingUrl(groupId: string, raw: string): Promise<string | null> {
  const url = raw.trim();
  if (!isZoomUrl(url)) return "Paste a Zoom meeting link (it starts with https:// and is on zoom.us).";
  if (state.user?.kind !== "instructor" || !myGroups().includes(groupId)) return "You don't teach this group.";
  try {
    if (state.mode === "cloud") { await cloud.setMeetingUrl(groupId, url); await reload(); return null; }
    const draft = structuredClone(state.db);
    const g = byId(draft.groups, groupId)!;
    if (url) g.meetingUrl = url; else delete g.meetingUrl;
    set({ db: draft });
    saveDemo(draft);
    return null;
  } catch (e) {
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}

// ---------------------------------------------------------------- my account

/** A phone number: digits, spaces, +, - and brackets. Matches cc_update_me. */
export const isPhone = (p: string) => p.length <= 40 && /^[0-9+() -]*$/.test(p);

/**
 * The signed-in person changes their own details: staff their name, students
 * and instructors their phone number. Errors are English keys for t().
 */
export async function updateMyDetails(f: { name: string; phone: string }): Promise<string | null> {
  const u = state.user;
  const name = f.name.trim(), phone = f.phone.trim();
  if (u?.kind === "staff" && !name) return "Enter your name.";
  if (u?.kind !== "staff" && !isPhone(phone)) return "Enter a valid phone number.";
  try {
    if (state.mode === "cloud") { await cloud.updateMe(name, phone); await reload(); return null; }
    const draft = structuredClone(state.db);
    if (u?.kind === "staff") byId(draft.staff, u.staffId)!.name = name;
    else if (u?.kind === "student") byId(draft.students, u.studentId)!.phone = phone;
    else if (u?.kind === "instructor") byId(draft.instructors, u.instructorId)!.phone = phone;
    set({ db: draft });
    saveDemo(draft);
    return null;
  } catch (e) {
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}

/** The signed-in person picks a new password (not in the demo, which has none). */
export async function changeMyPassword(password: string): Promise<string | null> {
  if (state.mode !== "cloud") return "The demo has no passwords to change.";
  const weak = passwordProblem(password);
  if (weak) return weak;
  return cloud.updatePassword(password);
}

/** Online classes running now for the signed-in instructor or student. */
export async function liveClassesNow(): Promise<LiveClass[] | string> {
  const u = state.user;
  try {
    if (state.mode === "cloud") return u?.kind === "instructor" || u?.kind === "student" ? await cloud.liveNow() : [];
    const lives = demoLives().filter((l) => demoLiveOn(l));
    const url = (groupId: string) => byId(state.db.groups, groupId)?.meetingUrl;
    if (u?.kind === "instructor") return lives.filter((l) => myGroups().includes(l.groupId)).map((l) => ({ ...demoLiveJson(l), url: url(l.groupId) }));
    if (u?.kind === "student") {
      return lives.flatMap((l) => {
        const e = state.db.enrollments.find((x) => x.studentId === u.studentId && x.groupId === l.groupId && x.status === "active");
        if (!e) return [];
        const open = materialAccess(state.db, e).open;
        return [{ ...demoLiveJson(l), open, ...(open ? { url: url(l.groupId) } : {}) }];
      });
    }
    return [];
  } catch (e) {
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}

/** Come into a group's live class: a video pass (or the demo's practice room). Students are marked present, or late after 15 minutes. */
export async function joinLiveClass(groupId: string): Promise<LiveJoin | string> {
  const u = state.user;
  try {
    if (state.mode === "cloud") {
      const r = await cloud.liveJoin(groupId);
      if (r.ok && u?.kind === "student") void reload();
      return r;
    }
    const l = demoLives().find((x) => x.groupId === groupId && demoLiveOn(x));
    if (!l) return { ok: false, reason: "not_live" };
    const url = byId(state.db.groups, groupId)?.meetingUrl ?? "";
    if (u?.kind === "instructor") {
      if (!myGroups().includes(groupId)) return "You don't teach this group.";
      return { ok: true, url, mark: null, live: demoLiveJson(l) };
    }
    if (u?.kind !== "student") return "Sign in as an instructor or student to join online classes.";
    const e = state.db.enrollments.find((x) => x.studentId === u.studentId && x.groupId === groupId && x.status === "active");
    if (!e) return "You aren't in this group.";
    if (!materialAccess(state.db, e).open) return { ok: false, reason: "locked" };
    const cur = byId(state.db.sessions, l.sessionId)?.marks[u.studentId];
    const mark: AttendanceMark = cur === "present" || cur === "late" ? cur : Date.now() > l.startedAt + 15 * 60_000 ? "late" : "present";
    if (cur !== mark) demoSetMarks(l.sessionId, (s) => { s.marks[u.studentId] = mark; });
    return { ok: true, url, mark, live: demoLiveJson(l) };
  } catch (e) {
    return state.mode === "cloud" ? cloud.describeError(e) : OOPS;
  }
}
