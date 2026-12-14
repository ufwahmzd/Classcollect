import { useState } from "react";
import { useDb } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { instructorGroups } from "../lib/logic";
import { PageHeader } from "../components/ui";
import { Timetable, timetableFor } from "../components/Timetable";

/** The center's week: every running group, or one instructor's or room's classes. */
export default function TimetablePage() {
  const db = useDb();
  const { t } = useI18n();
  const [filter, setFilter] = useState("all");
  const rooms = [...new Set(db.groups.map((g) => g.room).filter(Boolean))].sort();
  const groups = filter === "all" ? db.groups
    : filter.startsWith("ins:") ? instructorGroups(db, filter.slice(4))
    : db.groups.filter((g) => g.room === filter.slice(5));
  return (
    <>
      <PageHeader title={t("Timetable")} subtitle={t("Every group's classes this week.")}
        actions={
          <select className="input w-auto min-w-[14rem]" aria-label={t("Show")} value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">{t("All classes")}</option>
            <optgroup label={t("Instructors")}>{db.instructors.map((i) => <option key={i.id} value={`ins:${i.id}`}>{i.name}</option>)}</optgroup>
            {rooms.length > 0 && <optgroup label={t("Rooms")}>{rooms.map((r) => <option key={r} value={`room:${r}`}>{r}</option>)}</optgroup>}
          </select>
        } />
      <div className="card"><Timetable items={timetableFor(db, groups)} /></div>
    </>
  );
}
