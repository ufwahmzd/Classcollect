import { useDeferredValue, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CalendarClock, CalendarDays, Check, Copy, MessageCircle } from "lucide-react";
import { getDb, mutate, useDb, useUser } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { newId } from "../lib/logic";
import { byId } from "../lib/lookup";
import { classReminders, fillTemplate, paymentReminders, templateFor, whatsappLink, type ReminderItem } from "../lib/reminders";
import type { ReminderKind } from "../lib/types";
import { Empty, PageHeader, SearchInput, StatCard, Tabs, useShowMore } from "../components/ui";

const DAYS = [1, 3, 7, 14];

/** Note that a reminder was sent, so colleagues see it. */
function noteSent(item: ReminderItem, by: string) {
  mutate((d) => {
    d.reminders.push({ id: newId("rem"), studentId: item.studentId, kind: item.kind, refId: item.refId, at: new Date().toISOString(), by });
  });
}

export default function Reminders() {
  const db = useDb();
  const user = useUser();
  const { t, lang, money, date, time, num } = useI18n();
  const [tab, setTab] = useState<ReminderKind>("overdue");
  const [days, setDays] = useState(3);
  const [hideSent, setHideSent] = useState(true);
  const [q, setQ] = useState("");
  const query = useDeferredValue(q);
  const me = user?.kind === "staff" ? byId(db.staff, user.staffId)?.name ?? "" : "";
  const f = useMemo(() => ({ money, date: (iso: string) => date(iso), time, t }), [money, date, time, t]);

  const { due, overdue } = useMemo(() => paymentReminders(db, days, f), [db, days, f]);
  const classes = useMemo(() => classReminders(db, f), [db, f]);
  const lists = { overdue, due, class: classes };
  const todayStr = new Date().toISOString().slice(0, 10);
  const sentToday = (i: ReminderItem) => !!i.last && i.last.at.slice(0, 10) === todayStr;
  const waiting = (l: ReminderItem[]) => l.filter((i) => !sentToday(i)).length;

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return lists[tab].filter((i) => (!hideSent || !sentToday(i)) && (!needle || `${i.name} ${i.phone}`.toLowerCase().includes(needle)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, hideSent, query, overdue, due, classes]);
  const [shown, more] = useShowMore(rows, [tab, hideSent, query, days]);
  const message = (i: ReminderItem) => fillTemplate(templateFor(getDb(), i.kind, lang), i.vars);

  const send = (i: ReminderItem) => {
    const link = whatsappLink(i.phone, message(i));
    if (!link) return;
    window.open(link, "_blank", "noopener");
    noteSent(i, me);
  };
  const [copied, setCopied] = useState("");
  const copy = async (i: ReminderItem) => {
    await navigator.clipboard?.writeText(message(i)).catch(() => undefined);
    setCopied(i.key);
    window.setTimeout(() => setCopied((c) => (c === i.key ? "" : c)), 1500);
  };

  return (
    <>
      <PageHeader title={t("Reminders")} subtitle={t("Remind students about payments and tomorrow's classes on WhatsApp")} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <StatCard label={t("Overdue to remind")} value={num(waiting(overdue))} icon={<AlertTriangle size={20} />} tone="amber" hint={t("Late installments")} />
        <StatCard label={t("Due soon to remind")} value={num(waiting(due))} icon={<CalendarClock size={20} />} tone="sky" hint={t("Due in the next {n} days", { n: num(days) })} />
        <StatCard label={t("Classes tomorrow")} value={num(waiting(classes))} icon={<CalendarDays size={20} />} tone="indigo" hint={t("Students to remind")} />
      </div>
      <div className="card mt-6">
        <Tabs value={tab} onChange={setTab} tabs={[
          { key: "overdue", label: t("Overdue"), count: waiting(overdue) },
          { key: "due", label: t("Due soon"), count: waiting(due) },
          { key: "class", label: t("Classes tomorrow"), count: waiting(classes) },
        ]} />
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
          <SearchInput value={q} onChange={setQ} placeholder={t("Search student…")} className="min-w-[min(100%,14rem)] flex-1" />
          {tab === "due" && (
            <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">{t("Due within")}
              <select className="input w-auto py-1.5" value={days} onChange={(e) => setDays(Number(e.target.value))} data-testid="due-days">
                {DAYS.map((d) => <option key={d} value={d}>{t("{n} days", { n: num(d) })}</option>)}
              </select>
            </label>
          )}
          <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
            <input type="checkbox" checked={hideSent} onChange={(e) => setHideSent(e.target.checked)} data-testid="hide-sent" />{t("Hide ones sent today")}
          </label>
        </div>
        <ul data-testid="reminder-list">
          {shown.map((i) => {
            const link = whatsappLink(i.phone, "");
            return (
              <li key={i.key} className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3 last:border-0 dark:border-slate-800" data-testid="reminder">
                <div className="min-w-[min(100%,16rem)] flex-1">
                  <Link to={`/students/${i.studentId}`} className="font-medium hover:text-brand-600" dir="auto">{i.name}</Link>
                  <div className="text-sm text-slate-500" dir="auto">
                    {i.kind === "class" ? <>{i.vars.course} · {i.vars.group} · {i.vars.time}</>
                      : <>{i.vars.course} · {i.vars.amount} · {i.kind === "overdue" ? t("{n} days late", { n: num(Number(i.vars.days)) }) : t("Due {d}", { d: String(i.vars.due) })}</>}
                  </div>
                  {i.last && (
                    <div className={`mt-0.5 flex items-center gap-1 text-xs ${sentToday(i) ? "text-emerald-700 dark:text-emerald-400" : "text-slate-500"}`} data-testid="last-sent">
                      <Check size={13} />{t("Reminded {when} by {who}", { when: date(i.last.at.slice(0, 10)), who: i.last.by || "—" })}
                    </div>
                  )}
                  {!link && <div className="mt-0.5 text-xs text-red-600">{t("No valid phone number")}</div>}
                </div>
                <div className="flex gap-2 max-sm:w-full">
                  <button className="btn-secondary btn-sm max-sm:flex-1" onClick={() => copy(i)} title={t("Copy message")}>
                    {copied === i.key ? <Check size={15} /> : <Copy size={15} />}{copied === i.key ? t("Copied") : t("Copy")}
                  </button>
                  <button className="btn-primary btn-sm max-sm:flex-[2]" disabled={!link} onClick={() => send(i)} data-testid="send-whatsapp">
                    <MessageCircle size={15} />{t("Send on WhatsApp")}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        {!rows.length && <Empty>{hideSent && lists[tab].length ? t("Everyone here has been reminded today.") : t("Nobody to remind.")}</Empty>}
        {more}
      </div>
      <p className="mt-4 text-sm text-slate-500">
        {t("Each button opens WhatsApp with the message ready to send. Change the messages in Settings → Reminders.")}
      </p>
    </>
  );
}
