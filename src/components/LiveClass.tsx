// Online classes on Zoom: each group has a Zoom meeting link. The instructor
// taps Start, which opens Zoom and shows the class as live in ClassCollect;
// students in the group who have paid see "Join on Zoom" in their portal,
// and joining marks them present. Students only get the link while the class
// is live, so it can't be passed around ahead of time from the portal.

import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Video, Radio, Lock, Link2, ExternalLink, Pencil } from "lucide-react";
import { useDb, useUser, endLiveClass, joinLiveClass, liveClassesNow, setMeetingUrl, startLiveClass } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { today } from "../lib/dates";
import { upcomingClasses } from "../lib/logic";
import { byId } from "../lib/lookup";
import type { Group, LiveClass } from "../lib/types";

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

/** Opens Zoom: the Zoom app if it's installed, otherwise Zoom in the browser. */
const zoomLink = (url: string, children: React.ReactNode, className: string, onClick?: () => void, testid?: string) => (
  <a href={url} target="_blank" rel="noopener noreferrer" className={className} onClick={onClick} data-testid={testid}>{children}</a>
);

// ------------------------------------------------------------------ instructor

export function TeacherLive({ groups }: { groups: Group[] }) {
  const db = useDb();
  const { t, time } = useI18n();
  const T = today();
  const [live, refresh] = useLiveNow();
  const [error, setError] = useState("");
  const [editing, setEditing] = useState("");
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [other, setOther] = useState("");
  const todays = upcomingClasses(db, T, 1, groups.map((g) => g.id), 20).filter((c) => c.date === T);
  const running = groups.filter((g) => g.startDate <= T && g.endDate >= T && !todays.some((c) => c.groupId === g.id));
  const liveFor = (groupId: string) => live.find((l) => l.groupId === groupId && l.on);

  // The Zoom tab opens straight from the tap (so the browser doesn't block it);
  // marking the class live happens alongside.
  const start = (groupId: string) => {
    setError("");
    void startLiveClass(groupId).then((s) => { if (typeof s === "string") setError(t(s)); refresh(); });
  };
  const end = async (l: LiveClass) => {
    if (!window.confirm(t("Mark the online class as finished? Students won't see Join any more. End the meeting in Zoom too."))) return;
    const r = await endLiveClass(l.id);
    if (typeof r === "string") setError(t(r));
    refresh();
  };
  const saveLink = async (groupId: string) => {
    setSaving(true); setError("");
    const r = await setMeetingUrl(groupId, draft);
    setSaving(false);
    if (r) return setError(t(r));
    setEditing("");
  };
  const edit = (g: Group | undefined) => { setEditing(g?.id ?? ""); setDraft(g?.meetingUrl ?? ""); setError(""); };

  const row = (groupId: string, sub: React.ReactNode) => {
    const { course, group } = groupLabel(db, groupId);
    const g = byId(db.groups, groupId);
    const l = liveFor(groupId);
    const url = g?.meetingUrl ?? "";
    return (
      <li key={groupId} className="border-b border-slate-100 px-5 py-3 last:border-0 dark:border-slate-800" data-testid="live-row">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-[min(100%,16rem)] flex-1">
            <div className="font-medium [overflow-wrap:anywhere]" dir="auto">{course} · {group}</div>
            <div className="text-sm text-slate-500" dir="auto">
              {l ? <span className="font-medium text-red-600"><Radio size={13} className="me-1 inline" />{t("Live")} · {t("started {when}", { when: sinceText(l.startedAt, t) })} · {t("{n} joined", { n: l.joined })}</span> : sub}
            </div>
          </div>
          {editing !== groupId && (
            <div className="flex flex-wrap gap-2 max-sm:w-full">
              {url ? (
                zoomLink(url, <><Video size={15} />{l ? t("Open Zoom") : t("Start on Zoom")}</>, "btn-primary btn-sm max-sm:flex-1", l ? undefined : () => start(groupId), "live-start")
              ) : (
                <button className="btn-primary btn-sm max-sm:flex-1" onClick={() => edit(g)} data-testid="live-add-link"><Link2 size={15} />{t("Add Zoom link")}</button>
              )}
              {l && <button className="btn-secondary btn-sm max-sm:flex-1" onClick={() => end(l)} data-testid="live-end">{t("End class")}</button>}
              {url && !l && <button className="icon-btn" onClick={() => edit(g)} aria-label={t("Change Zoom link")} title={t("Change Zoom link")} data-testid="live-edit-link"><Pencil size={15} /></button>}
            </div>
          )}
        </div>
        {editing === groupId && (
          <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void saveLink(groupId); }}>
            <input className="input min-w-[min(100%,18rem)] flex-1" type="url" inputMode="url" dir="ltr" autoFocus maxLength={500}
              placeholder="https://zoom.us/j/…" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={t("Zoom meeting link")} data-testid="live-link-input" />
            <div className="flex gap-2 max-sm:w-full">
              <button className="btn-primary btn-sm max-sm:flex-1" disabled={saving} data-testid="live-link-save">{t("Save")}</button>
              <button type="button" className="btn-secondary btn-sm max-sm:flex-1" onClick={() => setEditing("")}>{t("Cancel")}</button>
            </div>
            <p className="w-full text-xs text-slate-500">{t("In Zoom, copy the invite link of your recurring meeting for this group (Meetings → Copy invitation). Students only see it while the class is live.")}</p>
          </form>
        )}
      </li>
    );
  };

  const pick = running.filter((g) => !liveFor(g.id));
  const pickGroup = byId(db.groups, other);
  return (
    <div className="card mt-6" data-testid="teacher-live">
      <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
        <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10"><Video size={18} /></div>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{t("Online classes on Zoom")}</h2>
          <p className="text-sm text-slate-500">{t("Start opens your group's Zoom meeting. Students who have paid see Join on Zoom in their portal and are marked present when they join.")}</p>
        </div>
      </div>
      <ul>
        {todays.map((c) => row(c.groupId, <>{t("Today")} · {time(c.start)} – {time(c.end)}</>))}
        {live.filter((l) => l.on && !todays.some((c) => c.groupId === l.groupId)).map((l) => row(l.groupId, null))}
        {pickGroup && !todays.some((c) => c.groupId === pickGroup.id) && !liveFor(pickGroup.id) && row(pickGroup.id, t("Not on today's timetable"))}
      </ul>
      {todays.length === 0 && !live.some((l) => l.on) && !pickGroup && <p className="px-5 pt-4 text-sm text-slate-500">{t("You have no classes on the timetable today.")}</p>}
      {pick.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-5 py-4">
          <select className="input min-w-[min(100%,14rem)] flex-1 sm:max-w-sm" value={other} onChange={(e) => setOther(e.target.value)} aria-label={t("Another group")} data-testid="live-other">
            <option value="">{t("Another group…")}</option>
            {pick.map((g) => <option key={g.id} value={g.id}>{groupLabel(db, g.id).course} · {g.name}</option>)}
          </select>
        </div>
      )}
      {error && <p role="alert" className="px-5 pb-4 text-sm text-red-600">{error}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ student

export function StudentLiveBanner() {
  const db = useDb();
  const { t } = useI18n();
  const [live, refresh] = useLiveNow();
  const [note, setNote] = useState("");
  const on = live.filter((l) => l.on);
  if (!on.length) return null;

  // Zoom opens from the tap itself; marking attendance happens alongside.
  const joined = (groupId: string) => {
    setNote("");
    void joinLiveClass(groupId).then((j) => {
      refresh();
      if (typeof j === "string") return setNote(t(j));
      if (!j.ok) return setNote(t(j.reason === "locked" ? "Pay your course fees to join the online class." : "This class has ended."));
      if (j.mark) setNote(t(j.mark === "late" ? "You're marked late" : "You're marked present"));
    });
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
            {l.open === false || !l.url ? (
              <Link to="/payments" className="btn-secondary btn-sm max-sm:w-full"><Lock size={15} />{t("Pay to join")}</Link>
            ) : (
              zoomLink(l.url, <><ExternalLink size={15} />{t("Join on Zoom")}</>, "btn-primary btn-sm max-sm:w-full", () => joined(l.groupId), "live-join")
            )}
          </div>
        );
      })}
      {note && <p role="status" className="text-sm text-slate-600 dark:text-slate-300" data-testid="live-note">{note}</p>}
    </div>
  );
}
