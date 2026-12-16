// Online classes: instructors start a live video class for a group, students
// in the group join from their portal (and are marked present), and the video
// runs on Jitsi inside ClassCollect. In the demo there's no video service, so
// joining opens a practice room with your own camera.

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { Video, VideoOff, Mic, MicOff, PhoneOff, Radio, Lock, X, MonitorUp, MonitorX } from "lucide-react";
import { useDb, useUser, endLiveClass, joinLiveClass, liveClassesNow, startLiveClass } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { today } from "../lib/dates";
import { upcomingClasses } from "../lib/logic";
import { byId } from "../lib/lookup";
import type { Group, LiveClass, LiveJoin } from "../lib/types";

type Joined = Extract<LiveJoin, { ok: true }>;

/** Live classes for the signed-in instructor or student, checked every 20 seconds. */
export function useLiveNow(): [LiveClass[], () => void] {
  const user = useUser();
  const [list, setList] = useState<LiveClass[]>([]);
  const refresh = useCallback(() => {
    void liveClassesNow().then((r) => { if (typeof r !== "string") setList(r); });
  }, []);
  useEffect(() => {
    if (user?.kind !== "instructor" && user?.kind !== "student") return;
    refresh();
    const id = window.setInterval(refresh, 20_000);
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    return () => { window.clearInterval(id); window.removeEventListener("focus", onFocus); };
  }, [user, refresh]);
  return [list, refresh];
}

function sinceText(iso: string, t: (s: string, v?: Record<string, string | number>) => string) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return min < 1 ? t("just now") : t("{n} min ago", { n: min });
}

const groupLabel = (db: ReturnType<typeof useDb>, groupId: string) => {
  const g = byId(db.groups, groupId);
  return { course: byId(db.courses, g?.courseId)?.name ?? "", group: g?.name ?? "" };
};

function reasonText(r: "not_live" | "locked" | "not_configured", t: (s: string) => string) {
  if (r === "not_live") return t("This class has ended.");
  if (r === "locked") return t("Pay your course fees to join the online class.");
  return t("Online classes aren't switched on for ClassCollect yet. The ClassCollect admin connects the video service first.");
}

// ------------------------------------------------------------------ instructor

export function TeacherLive({ groups }: { groups: Group[] }) {
  const db = useDb();
  const { t, time } = useI18n();
  const T = today();
  const [live, refresh] = useLiveNow();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [room, setRoom] = useState<Joined | null>(null);
  const [other, setOther] = useState("");
  const todays = upcomingClasses(db, T, 1, groups.map((g) => g.id), 20).filter((c) => c.date === T);
  const running = groups.filter((g) => g.startDate <= T && g.endDate >= T && !todays.some((c) => c.groupId === g.id));

  const enter = async (groupId: string) => {
    setBusy(groupId); setError("");
    const s = await startLiveClass(groupId);
    if (typeof s === "string") { setBusy(""); return setError(t(s)); }
    const j = await joinLiveClass(groupId);
    setBusy("");
    refresh();
    if (typeof j === "string") return setError(t(j));
    if (!j.ok) return setError(reasonText(j.reason, t));
    setRoom(j);
  };
  const end = async (l: LiveClass) => {
    if (!window.confirm(t("End the online class for everyone? Students can't join after this."))) return;
    const r = await endLiveClass(l.id);
    if (typeof r === "string") setError(t(r));
    setRoom(null);
    refresh();
  };
  const liveFor = (groupId: string) => live.find((l) => l.groupId === groupId && l.on);

  const row = (groupId: string, sub: React.ReactNode) => {
    const { course, group } = groupLabel(db, groupId);
    const l = liveFor(groupId);
    return (
      <li key={groupId} className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3 last:border-0 dark:border-slate-800" data-testid="live-row">
        <div className="min-w-[min(100%,16rem)] flex-1">
          <div className="font-medium [overflow-wrap:anywhere]" dir="auto">{course} · {group}</div>
          <div className="text-sm text-slate-500" dir="auto">
            {l ? <span className="font-medium text-red-600"><Radio size={13} className="me-1 inline" />{t("Live")} · {t("started {when}", { when: sinceText(l.startedAt, t) })} · {t("{n} joined", { n: l.joined })}</span> : sub}
          </div>
        </div>
        <div className="flex gap-2 max-sm:w-full">
          <button className="btn-primary btn-sm max-sm:flex-1" disabled={!!busy} onClick={() => enter(groupId)} data-testid="live-start">
            <Video size={15} />{busy === groupId ? t("Starting…") : l ? t("Rejoin") : t("Start online class")}
          </button>
          {l && <button className="btn-secondary btn-sm max-sm:flex-1" onClick={() => end(l)} data-testid="live-end">{t("End class")}</button>}
        </div>
      </li>
    );
  };

  return (
    <div className="card mt-6" data-testid="teacher-live">
      <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
        <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10"><Video size={18} /></div>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{t("Online classes")}</h2>
          <p className="text-sm text-slate-500">{t("Teach a group by video inside ClassCollect. Students who have paid see Join in their portal and are marked present when they come in.")}</p>
        </div>
      </div>
      <ul>
        {todays.map((c) => row(c.groupId, <>{t("Today")} · {time(c.start)} – {time(c.end)}</>))}
        {live.filter((l) => l.on && !todays.some((c) => c.groupId === l.groupId)).map((l) => row(l.groupId, null))}
      </ul>
      {todays.length === 0 && !live.some((l) => l.on) && <p className="px-5 pt-4 text-sm text-slate-500">{t("You have no classes on the timetable today.")}</p>}
      {running.filter((g) => !liveFor(g.id)).length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-5 py-4">
          <select className="input min-w-[min(100%,14rem)] flex-1 sm:max-w-sm" value={other} onChange={(e) => setOther(e.target.value)} aria-label={t("Another group")} data-testid="live-other">
            <option value="">{t("Another group…")}</option>
            {running.filter((g) => !liveFor(g.id)).map((g) => <option key={g.id} value={g.id}>{groupLabel(db, g.id).course} · {g.name}</option>)}
          </select>
          <button className="btn-secondary btn-sm" disabled={!other || !!busy} onClick={() => enter(other)}><Video size={15} />{t("Start online class")}</button>
        </div>
      )}
      {error && <p role="alert" className="px-5 pb-4 text-sm text-red-600">{error}</p>}
      {room && <LiveRoom join={room} onLeave={() => { setRoom(null); refresh(); }} onEnd={() => { const l = liveFor(room.live.groupId) ?? room.live; void end(l); }} />}
    </div>
  );
}

// ------------------------------------------------------------------ student

export function StudentLiveBanner() {
  const db = useDb();
  const { t } = useI18n();
  const [live, refresh] = useLiveNow();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [room, setRoom] = useState<Joined | null>(null);
  const on = live.filter((l) => l.on);
  if (!on.length && !room) return null;

  const join = async (groupId: string) => {
    setBusy(groupId); setError("");
    const j = await joinLiveClass(groupId);
    setBusy("");
    refresh();
    if (typeof j === "string") return setError(t(j));
    if (!j.ok) return setError(reasonText(j.reason, t));
    setRoom(j);
  };

  return (
    <div className="mb-6 space-y-3" data-testid="student-live">
      {on.map((l) => {
        const { course, group } = groupLabel(db, l.groupId);
        return (
          <div key={l.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 dark:border-red-500/30 dark:bg-red-500/10">
            <span className="relative flex size-3 shrink-0"><span className="absolute inline-flex size-full animate-ping rounded-full bg-red-400 opacity-75 motion-reduce:hidden" /><span className="relative inline-flex size-3 rounded-full bg-red-600" /></span>
            <div className="min-w-[min(100%,14rem)] flex-1">
              <div className="font-semibold [overflow-wrap:anywhere]" dir="auto">{t("{c} is live now", { c: course })}</div>
              <div className="text-sm text-slate-600 dark:text-slate-300" dir="auto">{group} · {t("started {when}", { when: sinceText(l.startedAt, t) })}</div>
            </div>
            {l.open === false ? (
              <Link to="/payments" className="btn-secondary btn-sm max-sm:w-full"><Lock size={15} />{t("Pay to join")}</Link>
            ) : (
              <button className="btn-primary btn-sm max-sm:w-full" disabled={!!busy} onClick={() => join(l.groupId)} data-testid="live-join">
                <Video size={15} />{busy === l.groupId ? t("Joining…") : t("Join class")}
              </button>
            )}
          </div>
        );
      })}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {room && <LiveRoom join={room} onLeave={() => { setRoom(null); refresh(); }} />}
    </div>
  );
}

// ------------------------------------------------------------------ the room

declare global {
  interface Window {
    JitsiMeetExternalAPI?: new (domain: string, options: Record<string, unknown>) => JitsiApi;
  }
}
interface JitsiApi {
  addListener(event: string, fn: (e: { on?: boolean }) => void): void;
  executeCommand(cmd: string, ...args: unknown[]): void;
  dispose(): void;
}

const STUDENT_TOOLS = ["microphone", "camera", "chat", "raisehand", "tileview", "participants-pane", "fullscreen", "settings", "select-background", "toggle-camera", "hangup"];

const scripts = new Map<string, Promise<void>>();
function loadScript(src: string) {
  if (!scripts.has(src)) {
    scripts.set(src, new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src; s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { scripts.delete(src); reject(new Error("load")); };
      document.head.appendChild(s);
    }));
  }
  return scripts.get(src)!;
}

/** Lets the room's header button start and stop screen sharing in the video below it. */
interface ShareCtl { register: (toggle: () => void) => void; setOn: (on: boolean) => void; setError: (e: boolean) => void }

/** Browsers on phones and tablets can't share their screen; desktop Chrome, Edge, Firefox and Safari can. */
export const canShareScreen = () =>
  typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function" && !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

/** Full-screen video room. Instructors (moderators) can share their screen and end the class for everyone. */
export function LiveRoom({ join, onLeave, onEnd }: { join: Joined; onLeave: () => void; onEnd?: () => void }) {
  const { t, lang } = useI18n();
  const db = useDb();
  const { course, group } = groupLabel(db, join.live.groupId);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState(false);
  const toggleShare = useRef<() => void>(() => undefined);
  const share: ShareCtl = { register: (fn) => { toggleShare.current = fn; }, setOn: setSharing, setError: setShareError };
  const canShare = !!join.moderator && canShareScreen();
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);
  // Rendered on <body>: inside the page it would sit under the app's top and
  // bottom bars, because the page's slide-in animation traps fixed elements.
  return createPortal(
    <div className="fixed inset-0 z-[100] flex h-[100dvh] flex-col bg-brand-900 text-cloud" role="dialog" aria-modal="true" aria-label={t("Online class")} data-testid="live-room">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-white/10 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex min-w-0 basis-full items-center gap-3 sm:flex-1 sm:basis-0">
          <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-semibold text-white"><Radio size={12} />{t("Live")}</span>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold" dir="auto">{course}</div>
            <div className="truncate text-xs text-slate-300" dir="auto">{group}{join.mark && <> · {t(join.mark === "late" ? "You're marked late" : "You're marked present")}</>}</div>
          </div>
        </div>
        <div className="flex flex-1 flex-wrap justify-end gap-2 sm:flex-none">
          {canShare && (
            <button className={`flex-1 rounded-xl px-3 py-1.5 text-sm font-semibold sm:flex-none ${sharing ? "bg-amber-400 text-brand-900 hover:bg-amber-300" : "bg-cloud text-brand-900 hover:bg-white"}`}
              onClick={() => { setShareError(false); toggleShare.current(); }} aria-pressed={sharing} data-testid="live-share">
              {sharing ? <MonitorX size={15} className="me-1 inline" /> : <MonitorUp size={15} className="me-1 inline" />}{t(sharing ? "Stop sharing" : "Share screen")}
            </button>
          )}
          {join.moderator && onEnd && (
            <button className="flex-1 rounded-xl bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 sm:flex-none" onClick={onEnd} data-testid="live-end-all">
              <PhoneOff size={15} className="me-1 inline" />{t("End for everyone")}
            </button>
          )}
          <button className="flex-1 rounded-xl border border-white/20 px-3 py-1.5 text-sm hover:bg-white/10 sm:flex-none" onClick={onLeave} data-testid="live-leave">
            <X size={15} className="me-1 inline" />{t("Leave")}
          </button>
        </div>
      </div>
      {join.moderator && !canShareScreen() && (
        <p className="bg-white/5 px-4 py-1.5 text-center text-xs text-slate-300" data-testid="share-hint">{t("To share your screen, start the class from a computer (Chrome, Edge, Firefox or Safari).")}</p>
      )}
      {shareError && <p className="bg-red-600/20 px-4 py-1.5 text-center text-sm text-red-200" role="alert" data-testid="share-error">{t("Couldn't share your screen. Allow screen sharing in your browser and try again.")}</p>}
      <div className="relative min-h-0 flex-1">
        {join.kind === "jitsi" ? <JitsiFrame join={join} lang={lang} onLeave={onLeave} share={share} /> : <PracticeRoom join={join} share={share} />}
      </div>
    </div>,
    document.body,
  );
}

function JitsiFrame({ join, lang, onLeave, share }: { join: Extract<Joined, { kind: "jitsi" }>; lang: string; onLeave: () => void; share: ShareCtl }) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const leave = useRef(onLeave);
  leave.current = onLeave;
  const ctl = useRef(share);
  ctl.current = share;
  useEffect(() => {
    let api: JitsiApi | null = null;
    let gone = false;
    const appId = join.room.split("/")[0];
    loadScript(`https://${join.domain}/${appId}/external_api.js`).then(() => {
      if (gone || !box.current || !window.JitsiMeetExternalAPI) return;
      api = new window.JitsiMeetExternalAPI(join.domain, {
        roomName: join.room, jwt: join.jwt, parentNode: box.current, width: "100%", height: "100%", lang,
        configOverwrite: {
          disableDeepLinking: true, prejoinConfig: { enabled: true }, subject: join.subject, startWithAudioMuted: !join.moderator,
          // Only the instructor gets the screen-share button; students watch.
          toolbarButtons: join.moderator ? [...STUDENT_TOOLS, "desktop", "mute-everyone"] : STUDENT_TOOLS,
        },
      });
      api.addListener("readyToClose", () => leave.current());
      api.addListener("screenSharingStatusChanged", (e) => ctl.current.setOn(!!e.on));
      const a = api;
      ctl.current.register(() => a.executeCommand("toggleShareScreen"));
    }).catch(() => setFailed(true));
    return () => { gone = true; api?.dispose(); };
  }, [join, lang]);
  return failed
    ? <div className="grid h-full place-items-center p-6 text-center text-sm text-slate-300">{t("Couldn't load the video. Check your internet connection and try again.")}</div>
    : <div ref={box} className="absolute inset-0" data-testid="jitsi-frame" />;
}

/** The demo's practice room: your own camera, no real call. */
function PracticeRoom({ join, share }: { join: Joined; share: ShareCtl }) {
  const { t } = useI18n();
  const db = useDb();
  const user = useUser();
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [camOn, setCamOn] = useState(true);
  const [micOn, setMicOn] = useState(!!join.moderator);
  const [noCam, setNoCam] = useState(false);
  const [screen, setScreen] = useState<MediaStream | null>(null);
  const screenVideo = useRef<HTMLVideoElement>(null);
  const screenRef = useRef<MediaStream | null>(null);
  screenRef.current = screen;
  const ctl = useRef(share);
  ctl.current = share;
  useEffect(() => {
    const stop = () => { screenRef.current?.getTracks().forEach((x) => x.stop()); setScreen(null); ctl.current.setOn(false); };
    ctl.current.register(() => {
      if (screenRef.current) return stop();
      navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
        .then((m) => { m.getVideoTracks()[0]?.addEventListener("ended", stop); setScreen(m); ctl.current.setOn(true); })
        .catch(() => ctl.current.setError(true));
    });
    return () => { screenRef.current?.getTracks().forEach((x) => x.stop()); };
  }, []);
  useEffect(() => { if (screenVideo.current) screenVideo.current.srcObject = screen; }, [screen]);
  useEffect(() => {
    let s: MediaStream | null = null;
    let gone = false;
    navigator.mediaDevices?.getUserMedia({ video: true, audio: true })
      .then((m) => { if (gone) m.getTracks().forEach((x) => x.stop()); else { s = m; setStream(m); } })
      .catch(() => setNoCam(true));
    return () => { gone = true; s?.getTracks().forEach((x) => x.stop()); };
  }, []);
  const tile = screen ? "aspect-video w-36 shrink-0 sm:w-44" : "aspect-[3/4] sm:aspect-video";
  // The camera's <video> is recreated when the camera is turned back on or the
  // layout changes for screen sharing, so give it the stream again each time.
  useEffect(() => { if (video.current && stream) video.current.srcObject = stream; }, [stream, camOn, screen]);
  useEffect(() => { stream?.getVideoTracks().forEach((x) => { x.enabled = camOn; }); }, [stream, camOn]);
  useEffect(() => { stream?.getAudioTracks().forEach((x) => { x.enabled = micOn; }); }, [stream, micOn]);
  const me = user?.kind === "student" ? byId(db.students, user.studentId)?.name : user?.kind === "instructor" ? byId(db.instructors, user.instructorId)?.name : "";
  const others = db.enrollments.filter((e) => e.groupId === join.live.groupId && e.status === "active")
    .map((e) => byId(db.students, e.studentId)?.name ?? "").filter((n) => n && n !== me).slice(0, 5);
  const initials = (n = "") => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join("");
  return (
    <div className="flex h-full flex-col">
      <p className="bg-amber-400/15 px-4 py-2 text-center text-sm text-amber-200" data-testid="practice-note">{t("Demo practice room: this shows your own camera only. With real accounts, everyone in the class sees and hears each other.")}</p>
      {/* While the screen is shared it fills the room and everyone's video
          moves to a strip underneath, like in a real class. */}
      <div className={screen ? "flex min-h-0 flex-1 flex-col gap-2 p-3" : "grid min-h-0 flex-1 content-start grid-cols-2 gap-2 overflow-auto p-3 sm:grid-cols-3"}>
        {screen && (
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-2xl bg-black ring-2 ring-amber-400" data-testid="screen-stage">
            <video ref={screenVideo} autoPlay muted playsInline className="absolute inset-0 size-full object-contain" />
            <span className="absolute start-2 top-2 flex items-center gap-1.5 rounded-md bg-amber-400 px-2 py-0.5 text-xs font-semibold text-brand-900"><MonitorUp size={13} />{t("You're sharing your screen")}</span>
          </div>
        )}
        <div className={screen ? "flex shrink-0 gap-2 overflow-x-auto" : "contents"} data-testid={screen ? "tile-strip" : undefined}>
          <div className={`relative overflow-hidden rounded-2xl bg-brand-800 ring-2 ring-cloud/60 ${tile}`}>
            {stream && camOn ? <video ref={video} autoPlay muted playsInline className="size-full -scale-x-100 object-cover" />
              : <div className="grid size-full place-items-center text-3xl font-semibold text-slate-300">{initials(me)}</div>}
            <span className="absolute bottom-2 start-2 rounded-md bg-black/50 px-2 py-0.5 text-xs" dir="auto">{me} ({t("you")})</span>
          </div>
          {others.map((n) => (
            <div key={n} className={`relative grid place-items-center rounded-2xl bg-brand-800/70 font-semibold text-slate-400 ${tile} ${screen ? "text-lg" : "text-2xl"}`}>
              {initials(n)}
              <span className="absolute bottom-2 start-2 max-w-[90%] truncate rounded-md bg-black/40 px-2 py-0.5 text-xs font-normal text-slate-200" dir="auto">{n}</span>
            </div>
          ))}
        </div>
      </div>
      {noCam && <p className="px-4 pb-2 text-center text-sm text-slate-300">{t("Camera not available. Allow camera access in your browser to see yourself.")}</p>}
      <div className="flex justify-center gap-3 border-t border-white/10 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button className={`grid size-12 place-items-center rounded-full ${micOn ? "bg-white/15" : "bg-red-600"}`} onClick={() => setMicOn(!micOn)} aria-label={micOn ? t("Mute") : t("Unmute")} data-testid="practice-mic">
          {micOn ? <Mic size={20} /> : <MicOff size={20} />}
        </button>
        <button className={`grid size-12 place-items-center rounded-full ${camOn ? "bg-white/15" : "bg-red-600"}`} onClick={() => setCamOn(!camOn)} aria-label={camOn ? t("Turn camera off") : t("Turn camera on")}>
          {camOn ? <Video size={20} /> : <VideoOff size={20} />}
        </button>
      </div>
    </div>
  );
}
