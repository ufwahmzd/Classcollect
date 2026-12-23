import { useEffect } from "react";
import { HashRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { pageView } from "./lib/analytics";
import { useAppState, useDb, usePlatform } from "./lib/store";
import { canSee, roleOf } from "./lib/roles";
import type { ReactNode } from "react";
import { Layout } from "./components/Layout";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Students from "./pages/Students";
import StudentProfile from "./pages/StudentProfile";
import Courses from "./pages/Courses";
import CourseDetail from "./pages/CourseDetail";
import MaterialPage from "./pages/Material";
import Attendance from "./pages/Attendance";
import Payments from "./pages/Payments";
import Installments from "./pages/Installments";
import Expenses from "./pages/Expenses";
import Reports from "./pages/Reports";
import Instructors from "./pages/Instructors";
import SettingsPage from "./pages/Settings";
import ReceiptPage from "./pages/Receipt";
import { PortalLayout, PortalHome, PortalMaterial, PortalTimetable, PortalCourses, PortalAttendance, PortalReports, PortalPayments, PortalInstallments } from "./pages/portal/Portal";
import InvitedSignup from "./pages/portal/Signup";
import { TeacherCourses, TeacherLayout, TeacherTime, TeacherTimetable, TeacherToday } from "./pages/teacher/Teacher";
import TimetablePage from "./pages/Timetable";
import { TeacherReports, TeacherStudent, TeacherStudents } from "./pages/teacher/Students";
import { ReportPage } from "./components/Reports";
import CreateCenter from "./pages/CreateCenter";
import NewPassword from "./pages/NewPassword";
import PlatformAdmin, { PlatformStandalone } from "./pages/platform/Platform";
import { LogoMark } from "./components/Logo";
import Reminders from "./pages/Reminders";
import Legal from "./pages/Legal";
import WhatsAppPage from "./pages/WhatsApp";

/** How long the loading screen stays at least, from page start (its bar fills in this time). */
const SPLASH_MS = 2500;

/** Fade out the loading screen from index.html, once it has been shown for SPLASH_MS. */
function hideSplash() {
  const el = document.getElementById("splash");
  if (!el || el.dataset.hiding) return;
  el.dataset.hiding = "1";
  const wait = Math.max(0, SPLASH_MS - performance.now());
  window.setTimeout(() => {
    el.classList.add("splash-hide");
    window.setTimeout(() => el.remove(), 400);
  }, wait);
}

/** Sends an analytics page view whenever the route changes. */
function PageViews() {
  const { pathname } = useLocation();
  useEffect(() => { pageView(); }, [pathname]);
  return null;
}

// Hash-based URLs (#/students) so the app works on GitHub Pages without server rewrites.
export default function App() {
  const { user, loading, recovery } = useAppState();
  useEffect(() => { if (!loading) hideSplash(); }, [loading]);
  if (loading) {
    // Fallback if the splash in index.html is already gone.
    return <div className="grid min-h-svh place-items-center"><div className="animate-pulse"><LogoMark /></div></div>;
  }
  if (recovery && user) return <NewPassword />;
  return (
    <HashRouter>
      <PageViews />
      <Routes>
        <Route path="/privacy" element={<Legal page="privacy" />} />
        <Route path="/terms" element={<Legal page="terms" />} />
        <Route path="/refunds" element={<Legal page="refunds" />} />
        <Route path="/cookies" element={<Legal page="cookies" />} />
        {!user && <Route path="/portal/signup" element={<InvitedSignup />} />}
        {!user && <Route path="/join" element={<InvitedSignup staff />} />}
        {!user && <Route path="/teach/signup" element={<InvitedSignup instructor />} />}
        {!user && <Route path="/signup" element={<CreateCenter />} />}
        {!user && <Route path="*" element={<Login />} />}
        {user && <Route path="/receipt/:id" element={<ReceiptPage />} />}
        {user && <Route path="/report/:id" element={<ReportPage />} />}
        {user?.kind === "student" && (
          <Route element={<PortalLayout />}>
            <Route index element={<PortalHome />} />
            <Route path="material" element={<PortalMaterial />} />
            <Route path="timetable" element={<PortalTimetable />} />
            <Route path="courses" element={<PortalCourses />} />
            <Route path="attendance" element={<PortalAttendance />} />
            <Route path="reports" element={<PortalReports />} />
            <Route path="payments" element={<PortalPayments />} />
            <Route path="installments" element={<PortalInstallments />} />
            <Route path="checkin" element={null} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        )}
        {user?.kind === "instructor" && (
          <Route element={<TeacherLayout />}>
            <Route index element={<TeacherToday />} />
            <Route path="timetable" element={<TeacherTimetable />} />
            <Route path="courses" element={<TeacherCourses />} />
            <Route path="students" element={<TeacherStudents />} />
            <Route path="students/:id" element={<TeacherStudent />} />
            <Route path="reports" element={<TeacherReports />} />
            <Route path="time" element={<TeacherTime />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        )}
        {user?.kind === "platform" && <Route path="*" element={<PlatformStandalone />} />}
        {user?.kind === "staff" && (
          <Route element={<Layout />}>
            <Route index element={<Dashboard />} />
            <Route path="students" element={<Students />} />
            <Route path="students/:id" element={<StudentProfile />} />
            <Route path="courses" element={<Courses />} />
            <Route path="courses/:id" element={<CourseDetail />} />
            <Route path="material" element={<MaterialPage />} />
            <Route path="attendance" element={<Attendance />} />
            <Route path="timetable" element={<TimetablePage />} />
            <Route path="payments" element={<Payments />} />
            <Route path="installments" element={<Installments />} />
            <Route path="reminders" element={<Reminders />} />
            <Route path="whatsapp" element={<Allowed path="/whatsapp"><WhatsAppPage /></Allowed>} />
            <Route path="expenses" element={<Allowed path="/expenses"><Expenses /></Allowed>} />
            <Route path="reports" element={<Allowed path="/reports"><Reports /></Allowed>} />
            <Route path="instructors" element={<Allowed path="/instructors"><Instructors /></Allowed>} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="platform" element={<AdminOnly><PlatformAdmin /></AdminOnly>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        )}
      </Routes>
    </HashRouter>
  );
}

/** The ClassCollect admin page, for staff accounts that also run ClassCollect. */
function AdminOnly({ children }: { children: ReactNode }) {
  return usePlatform() ? <>{children}</> : <Navigate to="/" replace />;
}

/** Pages a staff role can't use send it back to the dashboard. */
function Allowed({ path, children }: { path: string; children: ReactNode }) {
  const db = useDb();
  const { user } = useAppState();
  return canSee(roleOf(db, user), path) ? <>{children}</> : <Navigate to="/" replace />;
}
