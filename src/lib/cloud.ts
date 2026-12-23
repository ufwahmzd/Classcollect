// Supabase backend. The database schema and access rules are in
// supabase/schema.sql. The project URL and public key come from the build
// environment (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY, see .env.production);
// without them the app runs as a demo only.

import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import type { WaCheck, WaMessage, WaState, WaInfo, Billing, Center, Db, FileRef, InstaPaySettings, Material, PlanId, Platform, User, QrState, CheckInResult, Spot, ReportSummary, LiveClass, LiveJoin } from "./types";
import { emptyDb } from "./seed";
import { identify } from "./analytics";

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? "";
const KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? "";

export const enabled = Boolean(URL_ && KEY);

let sb: SupabaseClient | null = null;
function client(): SupabaseClient {
  if (!sb) {
    sb = createClient(URL_, KEY, {
      // Implicit flow: email links carry the session themselves, so a
      // confirmation or reset link works on any device, not only the one
      // that asked for it. The app reads the link before the router starts.
      auth: { flowType: "implicit", detectSessionInUrl: true, persistSession: true, storageKey: "classcollect.auth" },
    });
  }
  return sb;
}

/** The address of this app, used in confirmation and password-reset emails. */
function appUrl() {
  return `${location.origin}${location.pathname}`;
}

// Every collection is a list of records with string ids. Order matters when
// saving: installments and payments look up their enrollment's student.
// paymentRequests comes after payments: approving one needs its payment saved first.
// submissions come after materials (each answer belongs to a post).
const COLLECTIONS = ["staff", "instructors", "courses", "groups", "students", "enrollments", "installments", "payments", "sessions", "expenses", "paymentRequests", "materials", "submissions", "shifts", "reports", "reminders"] as const;
type Collection = (typeof COLLECTIONS)[number];
type Row = { id: string };

// ---------------------------------------------------------------- start-up

export interface InitResult {
  session: Session | null;
  /** Opened from a password-reset email. */
  recovery: boolean;
  /** The page was opened from an email link. */
  fromLink: boolean;
  /** Something to tell the user about the email link they opened. */
  notice: { tone: "ok" | "error"; text: string } | null;
}

/**
 * Restore a saved session, finishing any email link that brought the user
 * here (#access_token=…&type=signup|recovery, or #error=… when it failed).
 */
export async function init(onSignedOut: () => void): Promise<InitResult> {
  const hash = new URLSearchParams(location.hash.replace(/^#\/?/, ""));
  const fromLink = hash.has("access_token") || hash.has("error");
  const type = hash.get("type");
  const c = client();
  c.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") { identify(null); setTimeout(onSignedOut, 0); }
    else if (session?.user) identify(session.user.id);
  });
  const { data } = await c.auth.getSession();
  let notice: InitResult["notice"] = null;
  if (fromLink) {
    // Tidy the address bar so a refresh doesn't replay the link.
    history.replaceState(null, "", location.pathname + location.search);
    if (hash.has("error")) {
      notice = /expired|invalid/i.test(hash.get("error_code") + " " + hash.get("error_description"))
        ? { tone: "error", text: "This email link has expired or was already used. Sign in, or ask for a new link." }
        : { tone: "error", text: "This email link didn't work. Sign in, or ask for a new link." };
    } else if (!data.session && type === "signup") {
      notice = { tone: "ok", text: "Your email is confirmed. Sign in to continue." };
    }
  }
  return { session: data.session, recovery: type === "recovery" && !!data.session, notice, fromLink };
}

// ---------------------------------------------------------------- auth

const AUTH_ERRORS: [RegExp, string][] = [
  [/invalid login credentials/i, "Wrong email or password."],
  [/email not confirmed/i, "Please confirm your email first: open the link we sent you when you signed up."],
  [/already registered|already been registered|already exists/i, "This email already has an account. Sign in instead."],
  [/CC_NO_INVITATION|database error saving new user/i, "There is no invitation for this email. Ask your training center to invite you."],
  [/password should be at least|password is too short/i, "Use at least 8 characters for your password."],
  [/weak password|password is known to be weak|pwned/i, "This password is too easy to guess. Choose a different one."],
  [/rate limit|too many requests|security purposes/i, "Too many attempts. Please wait a minute and try again."],
  [/invalid email|unable to validate email/i, "Enter a valid email address."],
  [/same.*password|different from the old/i, "Choose a password different from your old one."],
  [/failed to fetch|network|load failed/i, "Can't reach the server. Check your internet connection and try again."],
  [/duplicate key.*receipt/i, "Another user recorded a payment at the same moment. Your screen has been refreshed; please try again."],
  [/should contain at least one character/i, "Use both letters and numbers in your password."],
  [/captcha/i, "Please complete the security check and try again."],
  [/more than the remaining balance/i, "The amount is more than the remaining balance."],
  [/reference already used|records_instapay_ref_idx/i, "This transaction reference was already submitted."],
  [/too many payments waiting/i, "You already have 5 payments waiting for confirmation. Please wait for the center to check them."],
  [/InstaPay is not available/i, "Your center doesn't accept InstaPay payments right now."],
  [/CC_INVALID: reference/i, "Enter the transaction reference from your InstaPay receipt (letters and numbers only)."],
  [/CC_INVALID: date/i, "Enter the date you sent the money (within the last 60 days)."],
  [/already reviewed/i, "This payment was already reviewed. Your screen has been refreshed."],
  [/course material is locked/i, "This course's material opens once it's paid."],
  [/already graded/i, "This answer was already graded, so it can't be changed."],
  [/empty answer/i, "Add a file or a note before handing in."],
  [/CC_INVALID: files|mime type|payload too large|exceeded the maximum/i, "A file couldn't be saved. Check its type and size (up to 50 MB) and try again."],
  [/you can only (edit|delete) your own posts/i, "You can only change your own posts."],
  [/don't teach this group|whole course/i, "You can only post for the courses and groups you teach."],
  [/CC_LIMIT|active student limit/i, "You've reached your plan's limit of active students. Upgrade your plan in Settings → Subscription to add more."],
  [/subscription payment is already waiting/i, "A subscription payment is already waiting for ClassCollect to confirm it."],
  [/subscription payments are not available/i, "Paying for a plan online isn't available yet. Please contact ClassCollect."],
  [/too many active students for this plan/i, "You have more active students than this plan allows."],
  [/subscription_requests_ref_idx/i, "This transaction reference was already submitted."],
  [/only an owner can pay/i, "Only an owner can pay for the subscription."],
  [/ClassCollect admins only/i, "Only ClassCollect admins can do this."],
  [/at least one owner/i, "A center needs at least one owner."],
  [/already clocked in/i, "You're already clocked in. Your screen has been refreshed."],
  [/not clocked in/i, "You aren't clocked in. Your screen has been refreshed."],
  [/shift is too long/i, "This shift is longer than 24 hours. Ask your center to correct it."],
  [/is not in this class/i, "One of these students isn't in this class any more. Your screen has been refreshed."],
  [/not your student/i, "This student isn't in any of your groups."],
  [/CC_INVALID: score/i, "Enter a score between 0 and the maximum."],
  [/CC_NO_MEETING/i, "Add the group's Zoom link first."],
  [/CC_INVALID: zoom link/i, "Paste a Zoom meeting link (it starts with https:// and is on zoom.us)."],
  [/CC_INVALID: assistant courses/i, "Write your courses and prices first, so the assistant has something to answer from."],
  [/CC_INVALID: phone number id/i, "Enter the phone number ID from Meta (digits only)."],
  [/number already connected/i, "This number is already connected to another center."],
  [/CC_FORBIDDEN|row-level security|permission denied/i, "Your role doesn't allow this change. Your screen has been refreshed."],
  [/CC_INVALID/i, "The server refused this change because some details aren't valid. Your screen has been refreshed."],
];

export function describeError(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  for (const [re, key] of AUTH_ERRORS) if (re.test(msg)) return key;
  return "Something went wrong. Please try again.";
}

export async function signIn(email: string, password: string, captchaToken?: string): Promise<string | null> {
  const { error } = await client().auth.signInWithPassword({ email, password, options: { captchaToken } });
  return error ? describeError(error) : null;
}

export type SignUpOutcome = { error: string } | { done: "signed-in" | "check-email" };

export async function signUp(email: string, password: string, data: Record<string, string>, captchaToken?: string): Promise<SignUpOutcome> {
  const { data: res, error } = await client().auth.signUp({ email, password, options: { data, emailRedirectTo: appUrl(), captchaToken } });
  if (error) return { error: describeError(error) };
  // With email confirmation on, Supabase hides whether the email was taken:
  // a taken email comes back as a user without identities.
  if (res.user && res.user.identities?.length === 0) return { error: "This email already has an account. Sign in instead." };
  return { done: res.session ? "signed-in" : "check-email" };
}

export async function requestPasswordReset(email: string, captchaToken?: string): Promise<string | null> {
  const { error } = await client().auth.resetPasswordForEmail(email, { redirectTo: appUrl(), captchaToken });
  return error ? describeError(error) : null;
}

export async function updatePassword(password: string): Promise<string | null> {
  const { error } = await client().auth.updateUser({ password });
  return error ? describeError(error) : null;
}

export async function signOut() {
  if (sb) await sb.auth.signOut({ scope: "local" });
}

// ---------------------------------------------------------------- loading

export interface Access {
  centerId: string;
  user: User;
}

/** Who the signed-in account is in its center (links an invitation the first time). */
export async function claim(): Promise<Access | null> {
  const { data, error } = await client().rpc("cc_claim");
  if (error) throw error;
  const row = (data as { center_id: string; kind: "staff" | "student" | "instructor"; record_id: string }[] | null)?.[0];
  if (!row) return null;
  centerId = row.center_id;
  return {
    centerId: row.center_id,
    user: row.kind === "staff" ? { kind: "staff", staffId: row.record_id }
      : row.kind === "instructor" ? { kind: "instructor", instructorId: row.record_id }
      : { kind: "student", studentId: row.record_id },
  };
}

let centerId = "";

/**
 * How far a staff screen's copy of the center has caught up: the newest change
 * (server time) it has seen. Later refreshes download only what changed after
 * it, instead of the whole center (tens of thousands of records in a big one).
 */
export interface SyncMark {
  centerId: string;
  at: string;
}

export async function loadDb(access: Access): Promise<Db> {
  return (await loadAll(access)).db;
}

export async function loadAll(access: Access): Promise<{ db: Db; mark: SyncMark | null }> {
  const c = client();
  const db = emptyDb();

  if (access.user.kind === "instructor") {
    // Instructors can't read the tables either: their courses, groups,
    // students' names, posts and answers come from cc_teacher().
    const { data, error } = await c.rpc("cc_teacher");
    if (error) throw error;
    if (!data) throw new Error("no instructor data");
    const p = data as Partial<Record<Collection, Row[]>> & { center: Partial<Center> };
    db.center = { ...db.center, ...p.center };
    for (const col of COLLECTIONS) if (p[col]) (db[col] as Row[]) = p[col]!;
    db.instructors = db.instructors.map((i) => ({ id: i.id, name: i.name, email: i.email ?? "", portal: i.portal, phone: "", commissionType: "fixed", commissionValue: 0, paidOut: 0 }));
    return { db, mark: null };
  }

  if (access.user.kind === "student") {
    // Students can't read the tables; the server sends a trimmed copy of
    // their own data (see cc_portal in supabase/schema.sql).
    const { data, error } = await c.rpc("cc_portal");
    if (error) throw error;
    if (!data) throw new Error("no portal data");
    const p = data as Partial<Record<Collection, Row[]>> & { center: Partial<Center>; instapay: Center["instapay"] | null };
    db.center = { ...db.center, ...p.center, instapay: p.instapay ?? undefined };
    for (const col of COLLECTIONS) if (p[col]) (db[col] as Row[]) = p[col]!;
    db.instructors = db.instructors.map((i) => ({
      id: i.id, name: i.name, phone: "", email: "", commissionType: "fixed", commissionValue: 0, paidOut: 0,
    }));
    return { db, mark: null };
  }

  const center = await c.from("centers").select("data").eq("id", access.centerId).single();
  if (center.error) throw center.error;
  db.center = { ...db.center, ...(center.data.data as Center) };

  // The time before reading, so nothing that changes while the pages
  // download is missed by the next refresh.
  const at = await serverTime();
  const PAGE = 1000;
  // Page by key, not by offset: each page costs the same however far in.
  let after: { collection: string; id: string } | null = null;
  for (;;) {
    let q = c.from("records").select("collection,id,data").eq("center_id", access.centerId);
    if (after) q = q.or(`collection.gt.${after.collection},and(collection.eq.${after.collection},id.gt.${pgQuote(after.id)})`);
    const { data, error } = await q.order("collection").order("id").limit(PAGE);
    if (error) throw error;
    const rows = data as { collection: Collection; id: string; data: Row }[];
    for (const r of rows) (db[r.collection] as Row[]).push({ ...r.data, id: r.id });
    if (rows.length < PAGE) break;
    const last = rows[rows.length - 1];
    if (after && last.collection === after.collection && last.id === after.id) break;
    after = last;
  }
  return { db, mark: { centerId: access.centerId, at } };
}

/** Quote a value for a PostgREST filter (ids are letters, digits, _ and -). */
const pgQuote = (v: string) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** The database's clock, so sync marks never depend on the device's clock. */
async function serverTime(): Promise<string> {
  const { data, error } = await client().rpc("cc_now");
  if (error) throw error;
  return data as string;
}

/**
 * Bring a staff screen's copy up to date by downloading only the records
 * changed or deleted since `mark`. Records that didn't change keep their
 * objects, so screens only redo work for what changed. Returns null when
 * everything must be downloaded again (the mark is too old).
 */
export async function loadChanges(prev: Db, mark: SyncMark): Promise<{ db: Db; mark: SyncMark } | null> {
  const c = client();
  const now = await serverTime();
  // Deletions are kept for 30 days on the server.
  if (Date.parse(now) - Date.parse(mark.at) > 25 * 86400_000) return null;
  // A little overlap covers changes saved in the same moment as the mark.
  const since = new Date(Date.parse(mark.at) - 120_000).toISOString();
  const center = await c.from("centers").select("data").eq("id", mark.centerId).single();
  if (center.error) throw center.error;

  const changed: { collection: Collection; id: string; data: Row; updated_at: string }[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await c.from("records").select("collection,id,data,updated_at")
      .eq("center_id", mark.centerId).gte("updated_at", since)
      .order("updated_at").order("collection").order("id").range(from, from + PAGE - 1);
    if (error) throw error;
    changed.push(...(data as typeof changed));
    if (data.length < PAGE) break;
    // Thousands of changes at once: cheaper to download everything.
    if (changed.length >= 10 * PAGE) return null;
  }
  const gone = await c.from("record_deletions").select("collection,id,deleted_at")
    .eq("center_id", mark.centerId).gte("deleted_at", since).limit(10_000);
  if (gone.error) throw gone.error;

  const db: Db = { ...prev };
  const nextCenter = { ...emptyDb().center, ...(center.data.data as Center) };
  if (JSON.stringify(nextCenter) !== JSON.stringify(prev.center)) db.center = nextCenter;
  const byCol = new Map<Collection, { up: Map<string, Row>; del: Set<string> }>();
  const updatedAt = new Map<string, number>();
  const slot = (col: Collection) => {
    let x = byCol.get(col);
    if (!x) byCol.set(col, (x = { up: new Map(), del: new Set() }));
    return x;
  };
  for (const r of changed) {
    if (!COLLECTIONS.includes(r.collection)) continue;
    slot(r.collection).up.set(r.id, { ...r.data, id: r.id });
    updatedAt.set(r.collection + "/" + r.id, Date.parse(r.updated_at));
  }
  for (const d of gone.data as { collection: Collection; id: string; deleted_at: string }[]) {
    if (!COLLECTIONS.includes(d.collection)) continue;
    const x = slot(d.collection);
    // Deleted after its last change (or never re-added): it's gone.
    if ((updatedAt.get(d.collection + "/" + d.id) ?? 0) <= Date.parse(d.deleted_at)) {
      x.up.delete(d.id);
      x.del.add(d.id);
    }
  }
  for (const [col, { up, del }] of byCol) {
    const list = prev[col] as Row[];
    let touched = false;
    const out: Row[] = [];
    for (const r of list) {
      if (del.has(r.id)) { touched = true; continue; }
      const u = up.get(r.id);
      if (u) {
        up.delete(r.id);
        if (JSON.stringify(u) !== JSON.stringify(r)) { out.push(u); touched = true; continue; }
      }
      out.push(r);
    }
    for (const u of up.values()) { out.push(u); touched = true; }
    if (touched) (db as unknown as Record<Collection, Row[]>)[col] = out;
  }
  // `now` was read before the changes, so the next refresh starts there.
  return { db, mark: { centerId: mark.centerId, at: now } };
}

// ---------------------------------------------------------------- course material

const BUCKET = "course-files";

/** Where an instructor's file for a post goes. */
export const materialFolder = (materialId: string) => `${centerId}/m/${materialId}/`;
/** Where a student's file for an assignment goes. */
export const answerFolder = (materialId: string, studentId: string) => `${centerId}/s/${materialId}/${studentId}/`;

export async function uploadFile(path: string, file: File, type: string): Promise<void> {
  const { error } = await client().storage.from(BUCKET).upload(path, file, { contentType: type, upsert: false });
  if (error) throw error;
}

export async function removeFiles(paths: string[]): Promise<void> {
  if (!paths.length) return;
  const { error } = await client().storage.from(BUCKET).remove(paths);
  if (error) throw error;
}

/** A link that downloads the file, valid for 5 minutes. */
export async function fileLink(ref: FileRef): Promise<string> {
  const { data, error } = await client().storage.from(BUCKET).createSignedUrl(ref.path, 300, { download: ref.name });
  if (error || !data) throw error ?? new Error("no link");
  return data.signedUrl;
}

export async function saveMaterial(m: Material): Promise<void> {
  const { error } = await client().rpc("cc_save_material", { p: m });
  if (error) throw error;
}

export async function deleteMaterial(id: string): Promise<void> {
  const { error } = await client().rpc("cc_delete_material", { p_id: id });
  if (error) throw error;
}

export async function gradeSubmission(id: string, score: number | null, feedback: string): Promise<void> {
  const { error } = await client().rpc("cc_grade_submission", { p_id: id, p_score: score, p_feedback: feedback });
  if (error) throw error;
}

export async function submitAssignment(materialId: string, files: FileRef[], note: string): Promise<void> {
  const { error } = await client().rpc("cc_submit_assignment", { p_material: materialId, p_files: files, p_note: note });
  if (error) throw error;
}

export async function clock(pIn: boolean): Promise<void> {
  const { error } = await client().rpc("cc_clock", { p_in: pIn });
  if (error) throw error;
}

export async function saveScores(materialId: string, scores: Record<string, number | null>): Promise<void> {
  const { error } = await client().rpc("cc_save_scores", { p_material: materialId, p_scores: scores });
  if (error) throw error;
}

export async function saveReport(p: { studentId: string; month: string; comment: string; published: boolean; summary: ReportSummary }): Promise<void> {
  const { error } = await client().rpc("cc_save_report", { p });
  if (error) throw error;
}

/** A student reports an InstaPay transfer (checked by cc_submit_payment). */
// ---------------------------------------------------------------- QR attendance

export async function qrOpen(groupId: string, date: string, lateAfter: number, place?: { lat: number; lng: number; radius: number }): Promise<QrState> {
  const { data, error } = await client().rpc("cc_qr_open", {
    p_group: groupId, p_date: date, p_late_after: lateAfter,
    p_lat: place?.lat ?? null, p_lng: place?.lng ?? null, p_radius: place?.radius ?? null,
  });
  if (error) throw error;
  return data as QrState;
}
export async function qrState(id: string): Promise<QrState> {
  const { data, error } = await client().rpc("cc_qr_state", { p_id: id });
  if (error) throw error;
  return data as QrState;
}
export async function qrClose(id: string, markAbsent: boolean): Promise<QrState> {
  const { data, error } = await client().rpc("cc_qr_close", { p_id: id, p_mark_absent: markAbsent });
  if (error) throw error;
  return data as QrState;
}
export async function qrCheckIn(code: string, spot?: Spot): Promise<CheckInResult> {
  const { data, error } = await client().rpc("cc_qr_checkin", { p_code: code, p_lat: spot?.lat ?? null, p_lng: spot?.lng ?? null, p_acc: spot?.acc ?? null });
  if (error) throw error;
  return data as CheckInResult;
}

// ---------------------------------------------------------------- online classes

export async function liveStart(groupId: string, date: string): Promise<LiveClass> {
  const { data, error } = await client().rpc("cc_live_start", { p_group: groupId, p_date: date });
  if (error) throw error;
  return data as LiveClass;
}
export async function liveEnd(id: string): Promise<LiveClass> {
  const { data, error } = await client().rpc("cc_live_end", { p_id: id });
  if (error) throw error;
  return data as LiveClass;
}
export async function liveNow(): Promise<LiveClass[]> {
  const { data, error } = await client().rpc("cc_live_now");
  if (error) throw error;
  return (data ?? []) as LiveClass[];
}
/** Joining marks a student present and gives back the group's Zoom link. */
export async function liveJoin(groupId: string): Promise<LiveJoin> {
  const { data, error } = await client().rpc("cc_live_join", { p_group: groupId });
  if (error) throw error;
  return data as LiveJoin;
}
export async function setMeetingUrl(groupId: string, url: string): Promise<void> {
  const { error } = await client().rpc("cc_set_meeting_url", { p_group: groupId, p_url: url });
  if (error) throw error;
}

export async function updateMe(name: string, phone: string): Promise<void> {
  const { error } = await client().rpc("cc_update_me", { p_name: name, p_phone: phone });
  if (error) throw error;
}

export async function submitPayment(r: { enrollmentId: string; amount: number; reference: string; senderName: string; paidAt: string }): Promise<string | null> {
  const { error } = await client().rpc("cc_submit_payment", {
    p_enrollment: r.enrollmentId, p_amount: r.amount, p_reference: r.reference, p_sender: r.senderName, p_paid_at: r.paidAt,
  });
  return error ? describeError(error) : null;
}

// ---------------------------------------------------------------- subscriptions

/** Whether the signed-in account runs ClassCollect (see platform_admins). */
export async function isAdmin(): Promise<boolean> {
  const { data, error } = await client().rpc("cc_is_admin");
  if (error) throw error;
  return data === true;
}

/** For owners and admins: where to pay ClassCollect, and the payments so far. */
export async function billing(): Promise<Billing | null> {
  const { data, error } = await client().rpc("cc_billing");
  if (error) throw error;
  if (!data) return null;
  const b = data as { instapay: InstaPaySettings | null; requests: Billing["requests"] };
  return { instapay: b.instapay ?? undefined, requests: b.requests };
}

/** An owner reports an InstaPay transfer for a plan (checked by cc_request_subscription). */
export async function requestSubscription(r: { plan: PlanId; months: number; reference: string; senderName: string; paidAt: string }): Promise<string | null> {
  const { error } = await client().rpc("cc_request_subscription", {
    p_plan: r.plan, p_months: r.months, p_reference: r.reference, p_sender: r.senderName, p_paid_at: r.paidAt,
  });
  return error ? describeError(error) : null;
}

export async function platform(): Promise<Platform> {
  const { data, error } = await client().rpc("cc_platform");
  if (error) throw error;
  return data as Platform;
}

export async function savePlatform(instapay: InstaPaySettings): Promise<string | null> {
  const { error } = await client().rpc("cc_platform_save", { p_instapay: instapay });
  return error ? describeError(error) : null;
}

export async function reviewSubscription(id: string, approve: boolean, note: string): Promise<string | null> {
  const { error } = await client().rpc("cc_review_subscription", { p_id: id, p_approve: approve, p_note: note });
  return error ? describeError(error) : null;
}

export async function setPlan(centerId: string, plan: PlanId, paidUntil: string | null): Promise<string | null> {
  const { error } = await client().rpc("cc_set_plan", { p_center: centerId, p_plan: plan, p_paid_until: paidUntil });
  return error ? describeError(error) : null;
}

// ---------------------------------------------------------------- WhatsApp assistant

/** Chats, bookings and settings; null when this center has no assistant (or this role doesn't see it). */
export async function waState(): Promise<WaState | null> {
  const { data, error } = await client().rpc("cc_wa_state");
  if (error) throw error;
  return data as WaState | null;
}

export async function waChat(id: string): Promise<WaMessage[]> {
  const { data, error } = await client().rpc("cc_wa_chat", { p_chat: id });
  if (error) throw error;
  return data as WaMessage[];
}

/** Run one of the cc_wa_* changes; returns an error key or null. */
export async function waDo(fn: "cc_wa_set_mode" | "cc_wa_lead_done" | "cc_wa_save" | "cc_wa_delete_chat" | "cc_wa_connect", args: Record<string, unknown>): Promise<string | null> {
  const { error } = await client().rpc(fn, args);
  return error ? describeError(error) : null;
}
export const waSave = (p: { info: WaInfo; enabled: boolean; alertPhone: string }) => waDo("cc_wa_save", { p });

/** Call the whatsapp function: sending and files need the center's WhatsApp key, which only it has. */
async function waCall(action: "send" | "media" | "check", body: unknown): Promise<Response> {
  const { data } = await client().auth.getSession();
  return fetch(`${URL_}/functions/v1/whatsapp/${action}`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: KEY, authorization: `Bearer ${data.session?.access_token ?? ""}` },
    body: JSON.stringify(body),
  });
}
async function waError(r: Response): Promise<string> {
  const j = await r.json().catch(() => null) as { error?: string } | null;
  return j?.error ?? "Something went wrong. Please try again.";
}

export async function waSend(chat: string, text: string): Promise<string | null> {
  try {
    const r = await waCall("send", { chat, text });
    return r.ok ? null : await waError(r);
  } catch (e) { return describeError(e); }
}

/** A photo, voice note or file, as a data: address the page may show. */
export async function waMedia(message: number): Promise<{ url: string } | { error: string }> {
  try {
    const r = await waCall("media", { message });
    if (!r.ok) return { error: await waError(r) };
    const blob = await r.blob();
    return await new Promise((ok, no) => {
      const f = new FileReader();
      f.onload = () => ok({ url: String(f.result) });
      f.onerror = () => no(f.error);
      f.readAsDataURL(blob);
    });
  } catch (e) { return { error: describeError(e) }; }
}

export async function waCheck(phoneId: string, accountId: string, pin: string): Promise<WaCheck[] | string> {
  try {
    const r = await waCall("check", { phoneId, accountId, pin });
    return r.ok ? ((await r.json()) as { checks: WaCheck[] }).checks : await waError(r);
  } catch (e) { return describeError(e); }
}

// ---------------------------------------------------------------- saving

export interface Changes {
  center: Center | null;
  upserts: { collection: Collection; rows: Row[] }[];
  deletes: { collection: Collection; ids: string[] }[];
}

/** What changed between two versions of the database. */
export function diff(prev: Db, next: Db): Changes {
  const out: Changes = { center: null, upserts: [], deletes: [] };
  if (prev.center !== next.center && JSON.stringify(prev.center) !== JSON.stringify(next.center)) out.center = next.center;
  for (const col of COLLECTIONS) {
    const a = prev[col] as Row[], b = next[col] as Row[];
    // mutate() keeps unchanged lists and records as the same objects, so
    // only lists and records that are new objects need comparing.
    if (a === b) continue;
    const before = new Map(a.map((r) => [r.id, r]));
    const changed = b.filter((r) => {
      const old = before.get(r.id);
      return old !== r && (!old || JSON.stringify(old) !== JSON.stringify(r));
    });
    if (changed.length) out.upserts.push({ collection: col, rows: changed });
    const keep = new Set(b.map((r) => r.id));
    const gone = a.filter((r) => !keep.has(r.id)).map((r) => r.id);
    if (gone.length) out.deletes.push({ collection: col, ids: gone });
  }
  return out;
}

export function isEmpty(c: Changes) {
  return !c.center && c.upserts.length === 0 && c.deletes.length === 0;
}

export async function save(ch: Changes) {
  const c = client();
  // Big changes (an import, a restore) go in parts, so each request stays
  // well inside the database's time limit for one statement.
  const PART = 500;
  for (const u of ch.upserts) {
    for (let i = 0; i < u.rows.length; i += PART) {
      const { error } = await c.from("records").upsert(
        u.rows.slice(i, i + PART).map((r) => ({ center_id: centerId, collection: u.collection, id: r.id, data: r })),
      );
      if (error) throw error;
    }
  }
  // Children before parents (payments before enrollments, and so on).
  for (const d of [...ch.deletes].reverse()) {
    for (let i = 0; i < d.ids.length; i += 200) {
      const { error } = await c.from("records").delete().eq("center_id", centerId).eq("collection", d.collection).in("id", d.ids.slice(i, i + 200));
      if (error) throw error;
    }
  }
  // The center last, so a refused payment doesn't advance the receipt number.
  if (ch.center) {
    const { error } = await c.from("centers").update({ data: ch.center }).eq("id", centerId);
    if (error) throw error;
  }
}
