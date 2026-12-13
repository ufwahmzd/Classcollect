// Dates are stored as local "YYYY-MM-DD" strings to avoid time-zone drift.

export function toISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function fromISO(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function today(): string {
  return toISO(new Date());
}

export function addDays(iso: string, n: number): string {
  const d = fromISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

export function addMonths(iso: string, n: number): string {
  const d = fromISO(iso);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return toISO(d);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((fromISO(b).getTime() - fromISO(a).getTime()) / 86400000);
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

/** All dates in [start, end] falling on one of the given weekdays. */
export function classDates(start: string, end: string, days: number[]): string[] {
  const out: string[] = [];
  if (!days.length) return out;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (days.includes(fromISO(d).getDay())) out.push(d);
  }
  return out;
}
