import { useCallback, useDeferredValue, useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertTriangle, ArrowLeft, Bot, CalendarCheck, Check, CheckCheck, Clock, FileText, Hand, Image as ImageIcon, Loader2, MapPin,
  MessagesSquare, Mic, Phone, RotateCcw, Send, Trash2, UserRound, Wand2,
} from "lucide-react";
import { useDb, useUser } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { byId } from "../lib/lookup";
import { toISO, today } from "../lib/dates";
import type { WaChat, WaKind, WaLead, WaMessage, WaState } from "../lib/types";
import {
  canReply, coursesText, deleteChat, loadChat, needsPerson, openMedia, refreshWhatsApp, saveAssistant, sendReply, setLeadDone, setMode, useWhatsApp, waWaiting,
} from "../lib/whatsapp";
import { Badge, Empty, Field, PageHeader, SearchInput, StatCard, Tabs, confirmDialog } from "../components/ui";

type Tab = "chats" | "todo" | "assistant";

/** What a message that isn't text is called. */
const KIND: Record<WaKind, { label: string; icon: typeof Mic }> = {
  text: { label: "Message", icon: MessagesSquare }, image: { label: "Photo", icon: ImageIcon }, audio: { label: "Voice note", icon: Mic },
  video: { label: "Video", icon: ImageIcon }, document: { label: "File", icon: FileText }, sticker: { label: "Sticker", icon: ImageIcon },
  location: { label: "Location", icon: MapPin }, contacts: { label: "Contact card", icon: UserRound }, other: { label: "Message this page can't show", icon: MessagesSquare },
};

/** 201001234567 the way people in Egypt write it; other countries with a +. */
const showPhone = (p: string) => /^201\d{9}$/.test(p) ? "0" + p.slice(2) : /^\d/.test(p) && !p.startsWith("0") ? "+" + p : p;

/** Today: the time. Before: the date. */
function useWhen() {
  const { time, date } = useI18n();
  return (iso: string, full = false) => {
    const d = new Date(iso), day = toISO(d), clock = time(`${d.getHours()}:${d.getMinutes()}`);
    const short = date(day, { day: "numeric", month: "short" });
    return day === today() ? clock : full ? `${short} · ${clock}` : short;
  };
}

export default function WhatsAppPage() {
  const { t, num } = useI18n();
  const db = useDb();
  const user = useUser();
  const wa = useWhatsApp(true, 10);
  const role = user?.kind === "staff" ? byId(db.staff, user.staffId)?.role : undefined;
  const manager = role === "owner" || role === "admin";
  const [params, setParams] = useSearchParams();

  if (!wa) {
    return (
      <>
        <PageHeader title={t("WhatsApp assistant")} />
        <div className="card"><Empty>{t("This center has no WhatsApp assistant yet. Contact ClassCollect to connect your number.")}</Empty></div>
      </>
    );
  }
  const open = wa.leads.filter((l) => !l.done);
  const asked = params.get("tab") as Tab;
  const tab: Tab = asked === "todo" || (asked === "assistant" && manager) ? asked : "chats";
  const s = wa.settings, full = wa.month.conversations >= s.limit;
  // On a phone an open chat gets the whole screen.
  const reading = tab === "chats" && wa.chats.some((c) => c.id === params.get("chat")) ? "max-lg:hidden" : "";

  return (
    <>
      <div className={reading}>
      <PageHeader title={t("WhatsApp assistant")} subtitle={<span className="flex flex-wrap items-center gap-2">
        <span dir="ltr">{s.phone}</span>
        {!s.connected ? <Badge tone="red">{t("Not connected")}</Badge> : s.enabled ? <Badge tone="green">{t("Answering")}</Badge> : <Badge tone="amber">{t("Not answering")}</Badge>}
      </span>} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label={t("Waiting for your team")} value={num(waWaiting(wa))} icon={<Hand size={20} />} tone={waWaiting(wa) ? "amber" : "green"} hint={t("Chats to look at")} />
        <StatCard label={t("Bookings")} value={num(wa.month.bookings)} icon={<CalendarCheck size={20} />} tone="green" hint={t("This month")} />
        <StatCard label={t("Conversations")} value={num(wa.month.conversations)} icon={<MessagesSquare size={20} />} tone="sky" hint={t("of {n} this month", { n: num(s.limit) })} />
        <StatCard label={t("Passed to your team")} value={num(wa.month.handed)} icon={<UserRound size={20} />} tone="indigo" hint={t("This month")} />
      </div>
      {s.connected && !s.enabled && <Notice>{t("The assistant is off. New messages are kept here, but nobody answers them automatically.")}</Notice>}
      {!s.connected && <Notice>{t("Your number is disconnected, so no new messages arrive. Contact ClassCollect.")}</Notice>}
      {s.enabled && full && <Notice>{t("You've used this month's conversations. New people are told that your team will reply. Contact ClassCollect to add more.")}</Notice>}
      </div>
      <div className={`card ${reading ? "lg:mt-6" : "mt-6"}`}>
        <div className={reading}><Tabs value={tab} onChange={(k) => setParams({ tab: k })} tabs={[
          { key: "chats", label: t("Chats"), count: wa.chats.length },
          { key: "todo", label: t("To do"), count: open.length },
          ...(manager ? [{ key: "assistant" as const, label: t("What it says") }] : []),
        ]} /></div>
        {tab === "chats" && <Chats wa={wa} manager={manager} selected={params.get("chat")} select={(id) => setParams(id ? { tab: "chats", chat: id } : { tab: "chats" })} />}
        {tab === "todo" && <Todo wa={wa} openChat={(id) => setParams({ tab: "chats", chat: id })} />}
        {tab === "assistant" && <Assistant wa={wa} />}
      </div>
    </>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="mt-4 flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100" role="status">
      <AlertTriangle size={18} className="shrink-0" /><span>{children}</span>
    </div>
  );
}

const chatName = (c: WaChat, t: (s: string) => string) => c.name || (c.phone ? showPhone(c.phone) : t("Hidden number"));

// ---------------------------------------------------------------- chats

function Chats({ wa, manager, selected, select }: { wa: WaState; manager: boolean; selected: string | null; select: (id: string | null) => void }) {
  const { t, num } = useI18n();
  const when = useWhen();
  const [q, setQ] = useState("");
  const needle = useDeferredValue(q).trim().toLowerCase();
  const list = wa.chats.filter((c) => !needle || `${c.name} ${c.phone ?? ""} ${c.phone ? showPhone(c.phone) : ""}`.toLowerCase().includes(needle));
  const chat = wa.chats.find((c) => c.id === selected);
  if (!wa.chats.length) return <Empty>{t("No messages yet. When someone writes to your number, the chat shows up here.")}</Empty>;
  return (
    <div className="lg:grid lg:h-[38rem] lg:grid-cols-[20rem_minmax(0,1fr)]">
      <div className={`flex min-h-0 flex-col lg:border-e lg:border-slate-100 lg:dark:border-slate-800 ${chat ? "max-lg:hidden" : ""}`}>
        <div className="border-b border-slate-100 p-3 dark:border-slate-800"><SearchInput value={q} onChange={setQ} placeholder={t("Search name or number…")} /></div>
        <ul className="min-h-0 flex-1 overflow-y-auto" data-testid="wa-chats">
          {list.map((c) => (
            <li key={c.id} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
              <button onClick={() => select(c.id)} aria-current={c.id === selected || undefined}
                className={`flex w-full items-start gap-3 px-4 py-3 text-start hover:bg-slate-50 dark:hover:bg-slate-800/40 ${c.id === selected ? "bg-brand-50 dark:bg-brand-500/10" : ""}`}>
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-slate-900 font-semibold text-white dark:bg-cloud dark:text-brand-900" aria-hidden>{(c.name || "?").charAt(0)}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <bdi className={`truncate ${c.unread ? "font-semibold" : "font-medium"}`}>{chatName(c, t)}</bdi>
                    <span className="shrink-0 text-xs text-slate-500">{when(c.at)}</span>
                  </span>
                  <span className="mt-0.5 flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm text-slate-500" dir="auto">
                      {c.last && (c.last.body || t(KIND[c.last.kind]?.label ?? KIND.other.label))}
                    </span>
                    {c.unread > 0 && <span className="shrink-0 rounded-full bg-slate-900 px-2 py-0.5 text-xs font-semibold text-white dark:bg-cloud dark:text-brand-900" title={t("New messages")}>{num(c.unread)}</span>}
                  </span>
                  {needsPerson(wa, c) && <span className="mt-1.5 block"><Badge tone="amber">{t("Waiting for your team")}</Badge></span>}
                </span>
              </button>
            </li>
          ))}
          {!list.length && <Empty>{t("No chat matches your search.")}</Empty>}
        </ul>
      </div>
      {chat
        ? <Thread key={chat.id} chat={chat} leads={wa.leads.filter((l) => l.chatId === chat.id && !l.done)} connected={wa.settings.connected} manager={manager} back={() => select(null)} />
        : <div className="hidden place-items-center p-8 text-sm text-slate-500 lg:grid">{t("Choose a chat to read it.")}</div>}
    </div>
  );
}

function Thread({ chat, leads, connected, manager, back }: { chat: WaChat; leads: WaLead[]; connected: boolean; manager: boolean; back: () => void }) {
  const { t } = useI18n();
  const [messages, setMessages] = useState<WaMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const r = await loadChat(chat.id);
    if (typeof r === "string") setError(r);
    else setMessages(r);
  }, [chat.id]);
  // Again whenever the list shows something new in this chat.
  useEffect(() => { void load(); }, [load, chat.at, chat.last?.status]);
  // Opening a chat marks it as read; the menu's count follows.
  useEffect(() => { if (messages && chat.unread) void refreshWhatsApp(); }, [messages, chat.unread]);
  const count = messages?.length ?? 0;
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [count]);

  const act = async (fn: () => Promise<string | null>) => {
    setBusy(true); setError(null);
    const err = await fn();
    setBusy(false);
    if (err) setError(err);
    await load();
    return !err;
  };
  const send = async () => {
    const msg = text.trim();
    if (msg && await act(() => sendReply(chat.id, msg))) setText("");
  };
  const bot = chat.mode === "bot", reply = connected && canReply(chat);

  return (
    <div className="flex min-h-0 min-w-0 flex-col" data-testid="wa-thread">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
        <button className="icon-btn size-9 lg:hidden" onClick={back} aria-label={t("Back to chats")}><ArrowLeft size={18} className="rtl:rotate-180" /></button>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold"><bdi>{chatName(chat, t)}</bdi></div>
          {chat.phone ? <a className="inline-flex items-center text-sm text-slate-500 hover:text-brand-600 pointer-coarse:min-h-11" href={`tel:+${chat.phone}`}><bdi dir="ltr">{showPhone(chat.phone)}</bdi></a>
            : <span className="text-sm text-slate-500">{t("Their number is hidden")}</span>}
        </div>
        <div className="flex gap-2 max-sm:w-full">
          <button className="btn-secondary btn-sm max-sm:flex-1" disabled={busy} onClick={() => act(() => setMode(chat.id, bot ? "staff" : "bot"))} data-testid="wa-mode">
            {bot ? <><Hand size={15} />{t("Take over")}</> : <><Bot size={15} />{t("Let the assistant answer")}</>}
          </button>
          {manager && <button className="icon-btn size-9" disabled={busy} aria-label={t("Delete chat")} title={t("Delete chat")}
            onClick={() => confirmDialog(t("Delete this chat, its messages and its bookings? This can't be undone.")) && void act(() => deleteChat(chat.id)).then((ok) => ok && back())}><Trash2 size={17} /></button>}
        </div>
      </div>
      {leads.map((l) => <div key={l.id} className="border-b border-slate-100 bg-amber-50/60 px-4 py-3 dark:border-slate-800 dark:bg-amber-500/5"><Lead l={l} /></div>)}
      <div ref={box} className="max-h-[60svh] min-h-64 flex-1 space-y-3 overflow-y-auto bg-slate-50/70 px-4 py-4 lg:max-h-none dark:bg-slate-950/30" tabIndex={0} aria-label={t("Messages")}>
        {!messages && !error && <div className="grid h-full place-items-center text-slate-500"><Loader2 className="animate-spin" size={20} /></div>}
        {messages?.map((m) => <Bubble key={m.id} m={m} />)}
      </div>
      <div className="border-t border-slate-100 p-3 dark:border-slate-800">
        {error && <p role="alert" className="mb-2 text-sm text-red-600 dark:text-red-400">{t(error)}</p>}
        {reply ? (
          <>
            <div className="flex items-end gap-2">
              <textarea className="input min-h-11 flex-1 resize-none" rows={text.length > 60 || text.includes("\n") ? 3 : 1} dir="auto" maxLength={4000} value={text} placeholder={t("Write a reply…")} aria-label={t("Write a reply…")}
                onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void send(); }} />
              <button className="btn-primary" disabled={busy || !text.trim()} onClick={send} data-testid="wa-send">{busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} className="rtl:-scale-x-100" />}{t("Send")}</button>
            </div>
            <p className="mt-2 text-xs text-slate-500">{bot ? t("The assistant is answering. Sending a reply takes the chat over.") : t("Your team is answering. The assistant comes back after 24 hours without a reply from you, or when you press the button above.")}</p>
          </>
        ) : (
          <p className="flex gap-2 text-sm text-slate-600 dark:text-slate-300"><Clock size={16} className="mt-0.5 shrink-0" />{connected
            ? t("WhatsApp only allows replies within 24 hours of their last message. Call them, or wait until they write again.")
            : t("Your number is disconnected, so no new messages arrive. Contact ClassCollect.")}</p>
        )}
      </div>
    </div>
  );
}

function Bubble({ m }: { m: WaMessage }) {
  const { t } = useI18n();
  const when = useWhen();
  const mine = m.author !== "student";
  const kind = KIND[m.kind] ?? KIND.other;
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[15px] shadow-sm sm:max-w-[75%] ${m.author === "student" ? "rounded-ss-md bg-white dark:bg-slate-800"
        : m.author === "bot" ? "rounded-se-md bg-brand-50 text-slate-900 dark:bg-brand-500/20 dark:text-slate-100" : "rounded-se-md bg-slate-900 text-white dark:bg-cloud dark:text-brand-900"}`}>
        {mine && <div className="mb-0.5 text-xs font-medium opacity-75">{m.author === "bot" ? t("Assistant") : m.by || t("Your team")}</div>}
        {m.kind !== "text" && (m.media ? <MediaButton m={m} /> : <div className="flex items-center gap-1.5 text-sm opacity-80"><kind.icon size={15} />{t(kind.label)}</div>)}
        {m.body && <div className="whitespace-pre-wrap [overflow-wrap:anywhere]" dir="auto">{m.body}</div>}
        <div className="mt-1 flex items-center justify-end gap-1 text-[11px] opacity-70">
          {when(m.at, true)}
          {mine && m.status === "read" && <CheckCheck size={13} aria-label={t("Read")} />}
          {mine && m.status === "delivered" && <CheckCheck size={13} aria-label={t("Delivered")} className="opacity-60" />}
          {mine && m.status === "sent" && <Check size={13} aria-label={t("Sent")} />}
        </div>
        {m.status === "failed" && <div className="mt-1 flex items-start gap-1.5 rounded-lg bg-red-50 px-2 py-1 text-xs text-red-700 dark:bg-red-950 dark:text-red-200"><AlertTriangle size={13} className="mt-0.5 shrink-0" /><span>{t("Not delivered.")} {m.error && t(m.error)}</span></div>}
      </div>
    </div>
  );
}

/** Photos and voice notes are fetched only when someone asks to see them, and kept out of the analytics recordings (ph-no-capture). */
function MediaButton({ m }: { m: WaMessage }) {
  const { t } = useI18n();
  const [state, setState] = useState<{ url?: string; error?: string; busy?: boolean }>({});
  const kind = KIND[m.kind] ?? KIND.other;
  const open = async () => { setState({ busy: true }); setState(await openMedia(m.id)); };
  if (state.url) {
    if (m.kind === "image" || m.kind === "sticker") return <img src={state.url} alt={m.body || t(kind.label)} className="ph-no-capture my-1 max-h-80 rounded-lg" />;
    if (m.kind === "audio") return <audio src={state.url} controls className="ph-no-capture my-1 h-11 w-64 max-w-full" />;
    if (m.kind === "video") return <video src={state.url} controls className="ph-no-capture my-1 max-h-80 rounded-lg" />;
    return <a href={state.url} download className="btn-secondary btn-sm my-1"><FileText size={15} />{t("Save file")}</a>;
  }
  return (
    <div className="my-1">
      <button className="btn-secondary btn-sm" onClick={open} disabled={state.busy}>{state.busy ? <Loader2 size={15} className="animate-spin" /> : <kind.icon size={15} />}{t(kind.label)}: {t("open")}</button>
      {state.error && <div className="mt-1 text-xs">{t(state.error)}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- bookings and requests

function Lead({ l, openChat }: { l: WaLead; openChat?: (id: string) => void }) {
  const { t } = useI18n();
  const when = useWhen();
  const [error, setError] = useState<string | null>(null);
  const booking = l.kind === "booking";
  return (
    <div className="flex flex-wrap items-start gap-3" data-testid="wa-lead">
      <div className="min-w-[min(100%,16rem)] flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={l.done ? "gray" : booking ? "green" : "amber"}>{t(booking ? "Booking to confirm" : "Needs a person")}</Badge>
          <bdi className="font-medium">{l.name || t("No name yet")}</bdi>
          {l.phone && <a className="inline-flex items-center text-sm text-brand-600 hover:underline pointer-coarse:min-h-11 dark:text-brand-300" href={`tel:${showPhone(l.phone)}`}><bdi dir="ltr">{showPhone(l.phone)}</bdi></a>}
        </div>
        {(l.course || l.slot) && <div className="mt-1 text-sm"><bdi>{l.course}</bdi>{l.course && l.slot && " · "}<bdi>{l.slot}</bdi></div>}
        {l.note && <div className="mt-0.5 text-sm text-slate-600 dark:text-slate-300"><bdi>{l.note}</bdi></div>}
        <div className="mt-1 text-xs text-slate-500">
          {when(l.at, true)}
          {l.done && l.doneBy && <> · {t("Done by {who}", { who: l.doneBy })}</>}
          {!l.done && l.notice === "failed" && <> · <span className="text-red-600 dark:text-red-400">{t("The WhatsApp notice to reception didn't arrive")}</span></>}
        </div>
        {error && <p className="mt-1 text-sm text-red-600">{t(error)}</p>}
      </div>
      <div className="flex gap-2 max-sm:w-full">
        {openChat && <button className="btn-secondary btn-sm max-sm:flex-1" onClick={() => openChat(l.chatId)}><MessagesSquare size={15} />{t("Open chat")}</button>}
        <button className={`${l.done ? "btn-ghost" : "btn-primary"} btn-sm max-sm:flex-1`} onClick={async () => setError(await setLeadDone(l.id, !l.done))} data-testid="wa-done">
          {l.done ? <><RotateCcw size={15} />{t("Reopen")}</> : <><Check size={15} />{t("Mark as done")}</>}
        </button>
      </div>
    </div>
  );
}

function Todo({ wa, openChat }: { wa: WaState; openChat: (id: string) => void }) {
  const { t } = useI18n();
  const open = wa.leads.filter((l) => !l.done), done = wa.leads.filter((l) => l.done);
  const rows = (list: WaLead[]) => list.map((l) => <li key={l.id} className="border-b border-slate-100 px-5 py-4 last:border-0 dark:border-slate-800"><Lead l={l} openChat={openChat} /></li>);
  return (
    <>
      {open.length ? <ul data-testid="wa-open">{rows(open)}</ul> : <Empty>{t("Nothing waiting. New bookings and requests show up here.")}</Empty>}
      {done.length > 0 && <>
        <h2 className="border-y border-slate-100 bg-slate-50/70 px-5 py-2 text-sm font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/30">{t("Done")}</h2>
        <ul>{rows(done)}</ul>
      </>}
    </>
  );
}

// ---------------------------------------------------------------- what the assistant says

function Assistant({ wa }: { wa: WaState }) {
  const { t, lang, money, num, weekday, time, date } = useI18n();
  const db = useDb();
  const s = wa.settings;
  const [f, setF] = useState({ ...s.info, enabled: s.enabled, alertPhone: s.alertPhone });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const change = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setMsg(null); };
  const save = async () => {
    setBusy(true);
    const err = await saveAssistant({ info: { courses: f.courses.trim(), place: f.place.trim(), rules: f.rules.trim() }, enabled: f.enabled, alertPhone: f.alertPhone.trim() });
    setBusy(false);
    setMsg(err ? { ok: false, text: t(err) } : { ok: true, text: t("Saved. The next reply uses it.") });
  };
  const fill = () => {
    if (f.courses.trim() && !confirmDialog(t("Replace what's written with the courses and groups in ClassCollect?"))) return;
    const comma = lang === "ar" ? "، " : ", ";
    change({
      courses: coursesText(db, today(), {
        course: (c) => `${c.name}: ${money(c.price).replace("\u00a0", " ")}${comma}${t("{n} weeks", { n: num(c.durationWeeks) })}`,
        group: (g) => [g.name, ...g.schedule.map((x) => `${weekday(x.day, "long")} ${time(x.start)}–${time(x.end)}`),
          g.startDate > today() ? t("starts {d}", { d: date(g.startDate) }) : t("already started")].join(comma),
      }).slice(0, 8000),
    });
  };
  return (
    <div className="max-w-2xl space-y-5 p-5">
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 size-4 accent-brand-600" checked={f.enabled} onChange={(e) => change({ enabled: e.target.checked })} data-testid="wa-enabled" />
        <span>
          <span className="font-medium">{t("Let the assistant answer new messages")}</span>
          <span className="mt-0.5 block text-sm text-slate-500">{t("It answers only from what you write below. Anything else goes to your team, and every booking waits for them to confirm it.")}</span>
        </span>
      </label>
      <Field label={t("Courses, prices and times")} required hint={t("Write it the way you'd tell a student. Delete groups that are full.")}>
        <textarea className="input" rows={12} dir="auto" maxLength={8000} value={f.courses} onChange={(e) => change({ courses: e.target.value })} data-testid="wa-courses" />
      </Field>
      <button className="btn-secondary" onClick={fill}><Wand2 size={16} />{t("Fill in from my courses")}</button>
      <Field label={t("Address and opening hours")}>
        <textarea className="input" rows={2} dir="auto" maxLength={1000} value={f.place} onChange={(e) => change({ place: e.target.value })} />
      </Field>
      <Field label={t("Payment and rules")} hint={t("Installments, discounts anyone can get, placement tests, refunds. Discounts you don't write here are never offered.")}>
        <textarea className="input" rows={4} dir="auto" maxLength={3000} value={f.rules} onChange={(e) => change({ rules: e.target.value })} />
      </Field>
      <Field label={t("Reception's WhatsApp number")} hint={t("Gets a notice for each booking or request. Leave empty for none.")}>
        <span className="relative block"><Phone size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input ps-9" dir="ltr" type="tel" maxLength={40} value={f.alertPhone} onChange={(e) => change({ alertPhone: e.target.value.replace(/[^0-9+() -]/g, "") })} /></span>
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={busy} onClick={save} data-testid="wa-save">{t("Save changes")}</button>
        {msg && <span role="status" className={`flex items-center gap-1 text-sm ${msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600"}`}>{msg.ok && <Check size={16} />}{msg.text}</span>}
      </div>
    </div>
  );
}
