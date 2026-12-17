import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import QRCode from "qrcode";
import { Camera, CheckCircle2, MapPin, Maximize2, QrCode, ScanLine, XCircle } from "lucide-react";
import { checkInWithCode, closeQrAttendance, openQrAttendance, qrAttendanceState, useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { upcomingClasses } from "../lib/logic";
import { today } from "../lib/dates";
import type { AttendanceMark, CheckInResult, Group, QrState, Spot } from "../lib/types";
import { Badge, Modal } from "./ui";
import { byId } from "../lib/lookup";

/** The link a QR holds: it opens the student portal and checks the student in. */
export function checkInLink(code: string) {
  return `${location.origin}${location.pathname}#/checkin?code=${code}`;
}

/** Find the 6-digit code in what a QR scan or a person typed. */
export function codeFrom(text: string): string | null {
  const fromLink = text.match(/[?&]code=(\d{6})\b/);
  if (fromLink) return fromLink[1];
  const digits = text.replace(/\s/g, "");
  return /^\d{6}$/.test(digits) ? digits : null;
}

const LATE_CHOICES = [5, 10, 15, 30, 0];
const RADIUS_CHOICES = [50, 100, 200];
const PLACE_KEY = "classcollect.qr.place";

/** Where this phone or computer is now. Rejects with a message to show. */
export function currentSpot(): Promise<Spot> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject("This device can't share its location.");
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
      (e) => reject(e.code === e.PERMISSION_DENIED
        ? "Location access is blocked. Allow it for this site in your browser settings, then try again."
        : "Couldn't find your location. Turn on location (GPS) and try again."),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  });
}

// ---------------------------------------------------------------- instructor

/** The instructor's card: pick today's class and start a QR check-in. */
export function TeacherAttendance({ groups }: { groups: Group[] }) {
  const db = useDb();
  const { t, time } = useI18n();
  const T = today();
  const todays = upcomingClasses(db, T, 1, groups.map((g) => g.id), 20).filter((c) => c.date === T);
  const running = groups.filter((g) => g.startDate <= T && g.endDate >= T);
  const [other, setOther] = useState("");
  const [lateAfter, setLateAfter] = useState(15);
  const [radius, setRadius] = useState(() => Number(localStorage.getItem(PLACE_KEY)) || 0); // 0 = no location check
  const [busy, setBusy] = useState("");
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");
  const [qr, setQr] = useState<QrState | null>(null);

  const chooseRadius = (n: number) => { setRadius(n); localStorage.setItem(PLACE_KEY, String(n)); };
  const start = async (groupId: string) => {
    setBusy(groupId);
    setError("");
    let place: { lat: number; lng: number; radius: number } | undefined;
    if (radius) {
      setLocating(true);
      try {
        const spot = await currentSpot();
        place = { lat: spot.lat, lng: spot.lng, radius };
      } catch (e) {
        setLocating(false);
        setBusy("");
        return setError(`${t(String(e))} ${t("Or turn off the location check.")}`);
      }
      setLocating(false);
    }
    const r = await openQrAttendance(groupId, lateAfter, place);
    setBusy("");
    if (typeof r === "string") setError(r);
    else setQr(r);
  };
  const courseOf = (g: Group) => byId(db.courses, g.courseId)?.name ?? "";
  const others = running.filter((g) => !todays.some((c) => c.groupId === g.id));

  return (
    <div className="card mt-6" data-testid="qr-attendance">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
        {/* The heading keeps a readable width; the settings wrap below it on phones. */}
        <div className="flex min-w-[min(100%,16rem)] flex-1 items-start gap-3">
          <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10"><QrCode size={18} /></div>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">{t("Take attendance with a QR code")}</h2>
            <p className="text-sm text-slate-500">{t("Show the QR in class. Students scan it from their portal and are marked present.")}</p>
          </div>
        </div>
        <label className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <MapPin size={15} />{t("Location check")}
          <select className="input w-auto max-w-full py-1.5" value={radius} onChange={(e) => chooseRadius(Number(e.target.value))} aria-label={t("Location check")} data-testid="radius">
            <option value={0}>{t("Off")}</option>
            {RADIUS_CHOICES.map((m) => <option key={m} value={m}>{t("Within {n} m", { n: m })}</option>)}
          </select>
        </label>
        <label className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          {t("Late after")}
          <select className="input w-auto py-1.5" value={lateAfter} onChange={(e) => setLateAfter(Number(e.target.value))} aria-label={t("Late after")}>
            {LATE_CHOICES.map((m) => <option key={m} value={m}>{m ? t("{n} minutes", { n: m }) : t("Never late")}</option>)}
          </select>
        </label>
      </div>
      {todays.length > 0 ? (
        <ul>
          {todays.map((c) => (
            <li key={c.groupId + c.start} className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3 last:border-0 dark:border-slate-800">
              <div className="min-w-[min(100%,16rem)] flex-1">
                <div className="font-medium [overflow-wrap:anywhere]" dir="auto">{c.course} · {c.group}</div>
                <div className="text-sm text-slate-500" dir="auto">{t("Today")} · {time(c.start)} – {time(c.end)}{c.room && <> · {c.room}</>}</div>
              </div>
              <button className="btn-primary btn-sm max-sm:w-full" disabled={!!busy} onClick={() => start(c.groupId)}>
                <QrCode size={15} />{busy === c.groupId ? (locating ? t("Finding your location…") : t("Starting…")) : t("Start QR attendance")}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-5 pt-4 text-sm text-slate-500">{t("You have no classes on the timetable today.")}</p>
      )}
      {others.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-5 py-4">
          <select className="input min-w-[min(100%,14rem)] flex-1 sm:max-w-sm" value={other} onChange={(e) => setOther(e.target.value)} aria-label={t("Another group")}>
            <option value="">{t("Another group…")}</option>
            {others.map((g) => <option key={g.id} value={g.id}>{courseOf(g)} · {g.name}</option>)}
          </select>
          <button className="btn-secondary btn-sm max-sm:w-full" disabled={!other || !!busy} onClick={() => start(other)}><QrCode size={15} />{t("Start QR attendance")}</button>
        </div>
      )}
      {radius > 0 && <p className="px-5 pb-4 text-xs text-slate-500">{t("Start the QR from the classroom: students must be within {n} m of where you are. Their location is only checked, never saved.", { n: radius })}</p>}
      {error && <p className="px-5 pb-4 text-sm text-red-600" role="alert">{t(error)}</p>}
      {qr && <QrScreen initial={qr} onClose={() => setQr(null)} />}
    </div>
  );
}

/** The QR shown in class: a code that changes every 20 seconds, and who has checked in. */
function QrScreen({ initial, onClose }: { initial: QrState; onClose: () => void }) {
  const db = useDb();
  const { t, num } = useI18n();
  const [qr, setQr] = useState(initial);
  const [img, setImg] = useState("");
  const [skew, setSkew] = useState(initial.now - Date.now()); // server clock minus ours
  const [left, setLeft] = useState(20);
  const [markAbsent, setMarkAbsent] = useState(true);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    const r = await qrAttendanceState(qr.id);
    if (typeof r === "string") return setError(r);
    setError("");
    setSkew(r.now - Date.now());
    setQr(r);
  }, [qr.id]);

  // Check who has arrived every few seconds, and fetch the new code as soon as it changes.
  useEffect(() => {
    if (qr.closed) return;
    const poll = window.setInterval(refresh, 4000);
    const wait = Math.max(200, qr.changesAt - (Date.now() + skew) + 150);
    const next = window.setTimeout(refresh, wait);
    return () => { window.clearInterval(poll); window.clearTimeout(next); };
  }, [qr.closed, qr.changesAt, skew, refresh]);

  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.ceil((qr.changesAt - (Date.now() + skew)) / 1000)));
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [qr.changesAt, skew]);

  useEffect(() => {
    if (!qr.code) return setImg("");
    QRCode.toDataURL(checkInLink(qr.code), { margin: 1, width: 640, errorCorrectionLevel: "M" }).then(setImg, () => setImg(""));
  }, [qr.code]);

  const group = byId(db.groups, qr.groupId);
  const course = byId(db.courses, group?.courseId);
  const students = db.enrollments
    .filter((e) => e.groupId === qr.groupId && e.status === "active")
    .map((e) => ({ id: e.studentId, name: byId(db.students, e.studentId)?.name ?? "" }))
    .sort((a, b) => {
      const rank = (id: string) => (qr.marks[id] === "present" || qr.marks[id] === "late" ? 0 : 1);
      return rank(a.id) - rank(b.id) || a.name.localeCompare(b.name);
    });
  const arrived = students.filter((s) => qr.marks[s.id] === "present" || qr.marks[s.id] === "late").length;

  const finish = async () => {
    setFinishing(true);
    const r = await closeQrAttendance(qr.id, markAbsent);
    setFinishing(false);
    if (typeof r === "string") setError(r);
    else setQr(r);
  };
  const fullScreen = () => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen())?.catch(() => undefined);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={t("QR attendance")}>
      <div ref={box} className="page-enter mx-auto flex min-h-full max-w-5xl flex-col bg-white p-5 sm:my-6 sm:min-h-0 sm:rounded-2xl sm:p-8 dark:bg-slate-900">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold sm:text-2xl" dir="auto">{course?.name} · {group?.name}</h2>
            <p className="text-sm text-slate-500">
              {qr.closed ? t("Attendance finished") : qr.lateAfter ? t("Scan to check in. After {n} minutes you're marked late.", { n: qr.lateAfter }) : t("Scan to check in.")}
            </p>
            {qr.radius != null && (
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="qr-place">
                <span className="inline-flex items-center gap-1 text-brand-600"><MapPin size={14} />{t("Location check: within {n} m", { n: qr.radius })}</span>
                {qr.farTries > 0 && <span className="text-amber-700 dark:text-amber-400">{t("{n} refused for being too far away", { n: num(qr.farTries) })}</span>}
              </p>
            )}
          </div>
          {!qr.closed && <button className="btn-ghost btn-sm" onClick={fullScreen}><Maximize2 size={15} />{t("Full screen")}</button>}
          <button className="btn-secondary btn-sm" onClick={onClose}>{qr.closed ? t("Close") : t("Hide")}</button>
        </div>

        <div className="mt-6 grid flex-1 gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <div className="flex flex-col items-center justify-center">
            {qr.closed ? (
              <div className="grid place-items-center gap-3 py-10 text-center">
                <CheckCircle2 size={56} className="text-emerald-700 dark:text-emerald-400" />
                <div className="text-lg font-semibold">{t("{a} of {b} checked in", { a: num(arrived), b: num(students.length) })}</div>
                <p className="max-w-sm text-sm text-slate-500">{t("Saved to the group's attendance. Your center sees it on the Attendance page.")}</p>
              </div>
            ) : (
              <>
                <div className="rounded-2xl border-8 border-white bg-white shadow-lg" data-testid="qr-image">
                  {img ? <img src={img} alt={t("Attendance QR code")} className="aspect-square w-[min(70vw,24rem)]" /> : <div className="aspect-square w-[min(70vw,24rem)] animate-pulse bg-slate-100" />}
                </div>
                <div className="mt-5 font-mono text-4xl font-bold tracking-[0.25em] tabular-nums sm:text-5xl" data-testid="qr-code" dir="ltr">
                  {qr.code?.slice(0, 3)} {qr.code?.slice(3)}
                </div>
                <div className="mt-3 h-1.5 w-56 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div className="h-full w-full origin-left rounded-full bg-brand-600 transition-transform duration-300 ease-out rtl:origin-right" style={{ transform: `scaleX(${left / 20})` }} />
                </div>
                <p className="mt-2 text-sm text-slate-500">{t("New code in {n}s", { n: num(left) })}</p>
              </>
            )}
          </div>

          <div className="flex min-w-0 flex-col">
            <div className="mb-2 flex items-baseline justify-between">
              <h3 className="font-semibold">{t("Checked in")}</h3>
              <span className="text-2xl font-bold tabular-nums" data-testid="qr-count">{num(arrived)}<span className="text-base font-medium text-slate-400"> / {num(students.length)}</span></span>
            </div>
            <ul className="max-h-[50svh] flex-1 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800" data-testid="qr-list">
              {students.map((s) => (
                <li key={s.id} className="flex items-center gap-2 border-b border-slate-100 px-3 py-2 text-sm last:border-0 dark:border-slate-800">
                  <span className="min-w-0 flex-1 truncate" dir="auto">{s.name}</span>
                  <MarkBadge mark={qr.marks[s.id]} />
                </li>
              ))}
              {!students.length && <li className="px-3 py-4 text-sm text-slate-500">{t("No students in this group yet.")}</li>}
            </ul>
            {!qr.closed && (
              <div className="mt-4 space-y-3">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={markAbsent} onChange={(e) => setMarkAbsent(e.target.checked)} />
                  {t("Mark students who didn't check in as absent")}
                </label>
                <button className="btn-primary w-full" disabled={finishing} onClick={finish}>{finishing ? t("Saving…") : t("Finish attendance")}</button>
              </div>
            )}
            {error && <p className="mt-3 text-sm text-red-600" role="alert">{t(error)}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

function MarkBadge({ mark }: { mark?: AttendanceMark }) {
  const { t } = useI18n();
  if (mark === "present") return <Badge tone="green">{t("Present")}</Badge>;
  if (mark === "late") return <Badge tone="amber">{t("Late")}</Badge>;
  if (mark === "absent") return <Badge tone="red">{t("Absent")}</Badge>;
  return <Badge tone="gray">{t("Not yet")}</Badge>;
}

// ---------------------------------------------------------------- student

/** The student's button: opens the camera to scan the class QR. */
export function CheckInButton({ className = "", variant = "btn-primary" }: { className?: string; variant?: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={`${variant} ${className}`} onClick={() => setOpen(true)} data-testid="scan-qr"><ScanLine size={17} />{t("Scan attendance QR")}</button>
      {open && <CheckInDialog onClose={() => setOpen(false)} />}
    </>
  );
}

/** When the phone's own camera opened a QR link (#/checkin?code=…), check in straight away. */
export function useCheckInFromLink() {
  const loc = useLocation();
  const nav = useNavigate();
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    if (loc.pathname !== "/checkin") return;
    const c = codeFrom(loc.search);
    nav("/", { replace: true });
    if (c) setCode(c);
  }, [loc.pathname, loc.search, nav]);
  return code ? <CheckInDialog code={code} onClose={() => setCode(null)} /> : null;
}

function CheckInDialog({ code, onClose }: { code?: string; onClose: () => void }) {
  const db = useDb();
  const { t, date } = useI18n();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CheckInResult | null>(null);
  const [error, setError] = useState("");
  const [locating, setLocating] = useState(false);
  const [placeError, setPlaceError] = useState("");
  const sent = useRef(false);
  const spot = useRef<Promise<Spot> | null>(null);
  const found = useRef<Spot | undefined>(undefined);
  const locate = () => {
    const p = currentSpot();
    p.then((x) => { found.current = x; }, () => undefined);
    return (spot.current = p);
  };

  // If this site may already use the location, start finding it now, so a
  // class that checks it doesn't have to wait. Nothing waits for it otherwise.
  useEffect(() => {
    navigator.permissions?.query({ name: "geolocation" }).then((p) => {
      if (p.state === "granted" && !spot.current) locate();
    }, () => undefined);
  }, []);

  const send = useCallback(async (c: string) => {
    setBusy(true);
    setError("");
    setPlaceError("");
    let r = await checkInWithCode(c, found.current);
    if (typeof r !== "string" && !r.ok && r.reason === "need_location") {
      // This class checks that students are in the room: get the location, then try again.
      setLocating(true);
      try {
        r = await checkInWithCode(c, await (spot.current ?? locate()));
      } catch (e) {
        spot.current = null;
        setLocating(false);
        setBusy(false);
        return setPlaceError(String(e));
      }
      setLocating(false);
    }
    setBusy(false);
    if (typeof r === "string") setError(r);
    else setResult(r);
  }, []);

  useEffect(() => {
    if (code && !sent.current) { sent.current = true; void send(code); }
  }, [code, send]);

  const scanned = useCallback((text: string) => {
    const c = codeFrom(text);
    if (c) void send(c);
    else setError(t("That isn't a ClassCollect attendance QR."));
  }, [send, t]);

  const again = () => {
    setResult(null); setError(""); setPlaceError(""); setTyped("");
    found.current = undefined; spot.current = null; // the student may have moved: find them again
  };
  const ok = result?.ok ? result : null;
  const g = ok ? byId(db.groups, ok.groupId) : undefined;
  const courseName = g ? byId(db.courses, g.courseId)?.name : "";
  const reason = result && !result.ok ? result.reason : null;

  return (
    <Modal open onClose={onClose} title={t("Check in to class")}>
      {ok ? (
        <div className="grid place-items-center gap-2 py-4 text-center" data-testid="checkin-result">
          <CheckCircle2 size={56} className={ok.mark === "late" ? "text-amber-500" : "text-emerald-700 dark:text-emerald-400"} />
          <div className="text-xl font-bold">{ok.already ? t("You're already checked in") : ok.mark === "late" ? t("Checked in: late") : t("Checked in: present")}</div>
          <p className="text-slate-500" dir="auto">{courseName}{g && <> · {g.name}</>} · {date(ok.date)}</p>
          <button className="btn-primary mt-3" onClick={onClose}>{t("Done")}</button>
        </div>
      ) : placeError ? (
        <div className="grid place-items-center gap-2 py-4 text-center" data-testid="checkin-result">
          <MapPin size={56} className="text-red-500" />
          <div className="text-lg font-semibold">{t("This class checks that you're in the room")}</div>
          <p className="max-w-sm text-sm text-slate-500">{t(placeError)}</p>
          <div className="mt-3 flex gap-2">
            <button className="btn-primary" onClick={again}>{t("Try again")}</button>
            <button className="btn-secondary" onClick={onClose}>{t("Close")}</button>
          </div>
        </div>
      ) : reason ? (
        <div className="grid place-items-center gap-2 py-4 text-center" data-testid="checkin-result">
          {reason === "too_far" || reason === "rough_location" ? <MapPin size={56} className="text-red-500" /> : <XCircle size={56} className="text-red-500" />}
          <div className="text-lg font-semibold">
            {reason === "wrong" ? t("That code didn't work") : reason === "slow_down" ? t("Too many wrong codes")
              : reason === "too_far" ? t("You're too far from the class")
              : reason === "rough_location" ? t("Your location isn't precise enough")
              : t("No check-in is open for your classes")}
          </div>
          <p className="max-w-sm text-sm text-slate-500">
            {reason === "wrong" ? t("Codes change every 20 seconds. Scan the QR on the screen again.")
              : reason === "slow_down" ? t("Wait a few minutes, then scan again.")
              : reason === "too_far" && result && !result.ok && "distance" in result ? t("Your phone says you're about {n} m away. Check in from the classroom.", { n: result.distance })
              : reason === "rough_location" ? t("Turn on precise location (GPS) for your browser, then try again.")
              : t("Your instructor opens the check-in in class. Scan once the QR is on the screen.")}
          </p>
          <div className="mt-3 flex gap-2">
            {reason !== "slow_down" && <button className="btn-primary" onClick={again}>{t("Try again")}</button>}
            <button className="btn-secondary" onClick={onClose}>{t("Close")}</button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {code ? (
            <p className="py-6 text-center text-slate-500">{busy ? (locating ? t("Checking your location…") : t("Checking you in…")) : ""}</p>
          ) : (
            <>
              <Scanner onScan={scanned} paused={busy} />
              {locating && <p className="flex items-center justify-center gap-1 text-sm text-brand-600"><MapPin size={14} />{t("Checking your location…")}</p>}
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (codeFrom(typed)) void send(typed); else setError(t("Enter the 6-digit code shown under the QR.")); }}>
                <input className="input min-w-0 flex-1 text-center font-mono text-lg tracking-[0.3em]" inputMode="numeric" autoComplete="one-time-code" maxLength={7}
                  placeholder="123 456" value={typed} onChange={(e) => setTyped(e.target.value.replace(/[^\d ]/g, ""))} aria-label={t("Or type the code")} dir="ltr" />
                <button className="btn-secondary" disabled={busy}>{busy ? t("Checking…") : t("Check in")}</button>
              </form>
              <p className="text-center text-xs text-slate-500">{t("Can't scan? Type the 6-digit code shown under the QR.")}</p>
            </>
          )}
          {error && <p className="text-center text-sm text-red-600" role="alert">{t(error)}</p>}
        </div>
      )}
    </Modal>
  );
}

/** Camera view that reads QR codes (with jsQR, loaded only when needed). */
function Scanner({ onScan, paused }: { onScan: (text: string) => void; paused: boolean }) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"starting" | "on" | "blocked" | "none">("starting");
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const last = useRef("");

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) return setState("none");
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      } catch (e) {
        return setState((e as Error).name === "NotAllowedError" ? "blocked" : "none");
      }
      if (stopped) return stream.getTracks().forEach((tr) => tr.stop());
      const v = video.current!;
      v.srcObject = stream;
      await v.play().catch(() => undefined);
      setState("on");
      const jsQR = (await import("jsqr")).default;
      const loop = () => {
        if (stopped) return;
        if (!pausedRef.current && v.readyState >= 2 && ctx && v.videoWidth) {
          const w = 480, h = Math.round((v.videoHeight / v.videoWidth) * w);
          canvas.width = w;
          canvas.height = h;
          ctx.drawImage(v, 0, 0, w, h);
          const hit = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
          if (hit?.data && hit.data !== last.current) {
            last.current = hit.data;
            window.setTimeout(() => { if (last.current === hit.data) last.current = ""; }, 3000);
            onScan(hit.data);
          }
        }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [onScan]);

  return (
    <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-slate-900" data-testid="scanner">
      <video ref={video} className="size-full object-cover" playsInline muted />
      {state === "on" && <div className="pointer-events-none absolute inset-[15%] rounded-2xl border-4 border-white/80 shadow-[0_0_0_999px_rgba(15,23,42,.35)]" />}
      {state !== "on" && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-slate-200">
          <div className="grid place-items-center gap-2">
            <Camera size={32} />
            {state === "starting" && t("Starting the camera…")}
            {state === "blocked" && t("Camera access was blocked. Allow it in your browser settings, or type the code below.")}
            {state === "none" && t("No camera available. Type the code below instead.")}
          </div>
        </div>
      )}
    </div>
  );
}
