// What each staff role may change. This mirrors cc_can_write() and the center
// rules in supabase/schema.sql: the database is what actually enforces it,
// this copy only lets the app hide what a role can't use and stop a change
// before it is sent.

import type { Db, Role, User } from "./types";
import { byId } from "./lookup";

export type Collection = Exclude<keyof Db, "version" | "center">;
export type Op = "insert" | "update" | "delete";

export function canWrite(role: Role | undefined, col: Collection, op: Op): boolean {
  switch (role) {
    case "owner":
    case "admin":
      // Course material is posted by instructors; owners and admins can take it down.
      if (col === "materials" || col === "submissions") return op === "delete";
      // Monthly reports are written by instructors; owners and admins can take them down.
      if (col === "reports") return op === "delete";
      return true;
    case "accountant":
      return ["payments", "installments", "expenses", "instructors"].includes(col) || (col === "paymentRequests" && op === "update")
        || (col === "reminders" && op === "insert");
    case "receptionist":
      return ["students", "enrollments", "sessions"].includes(col) || (["payments", "installments"].includes(col) && op === "insert")
        || (col === "paymentRequests" && op === "update") || (col === "reminders" && op === "insert");
    default:
      return false;
  }
}

/** Pages a role sees in the menu (everyone can open the dashboard). */
export function canSee(role: Role | undefined, path: string): boolean {
  if (role === "owner" || role === "admin") return true;
  // Everyone opens Settings for "My account"; only owners and admins see the center tabs.
  if (path === "/settings") return true;
  if (role === "receptionist") return !["/expenses", "/reports", "/instructors"].includes(path);
  // Students' chats are for the people who answer them (cc_wa_center in schema.sql).
  if (role === "accountant") return path !== "/whatsapp";
  return true;
}

export function roleOf(db: Db, user: User | null): Role | undefined {
  return user?.kind === "staff" ? byId(db.staff, user.staffId)?.role : undefined;
}
