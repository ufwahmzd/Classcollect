import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { useAppState } from "./lib/store";
import { Layout } from "./components/Layout";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Students from "./pages/Students";
import StudentProfile from "./pages/StudentProfile";
import Courses from "./pages/Courses";
import CourseDetail from "./pages/CourseDetail";
import Attendance from "./pages/Attendance";
import Payments from "./pages/Payments";
import Installments from "./pages/Installments";
import Expenses from "./pages/Expenses";
import Reports from "./pages/Reports";
import Instructors from "./pages/Instructors";
import SettingsPage from "./pages/Settings";
import ReceiptPage from "./pages/Receipt";
import Portal from "./pages/portal/Portal";
import InvitedSignup from "./pages/portal/Signup";
import CreateCenter from "./pages/CreateCenter";
import NewPassword from "./pages/NewPassword";
import { LogoMark } from "./components/Logo";

// Hash-based URLs (#/students) so the app works on GitHub Pages without server rewrites.
export default function App() {
  const { user, loading, recovery } = useAppState();
  if (loading) {
    return <div className="grid min-h-screen place-items-center"><div className="animate-pulse"><LogoMark /></div></div>;
  }
  if (recovery && user) return <NewPassword />;
  return (
    <HashRouter>
      <Routes>
        {!user && <Route path="/portal/signup" element={<InvitedSignup />} />}
        {!user && <Route path="/join" element={<InvitedSignup staff />} />}
        {!user && <Route path="/signup" element={<CreateCenter />} />}
        {!user && <Route path="*" element={<Login />} />}
        {user && <Route path="/receipt/:id" element={<ReceiptPage />} />}
        {user?.kind === "student" && <Route path="*" element={<Portal />} />}
        {user?.kind === "staff" && (
          <Route element={<Layout />}>
            <Route index element={<Dashboard />} />
            <Route path="students" element={<Students />} />
            <Route path="students/:id" element={<StudentProfile />} />
            <Route path="courses" element={<Courses />} />
            <Route path="courses/:id" element={<CourseDetail />} />
            <Route path="attendance" element={<Attendance />} />
            <Route path="payments" element={<Payments />} />
            <Route path="installments" element={<Installments />} />
            <Route path="expenses" element={<Expenses />} />
            <Route path="reports" element={<Reports />} />
            <Route path="instructors" element={<Instructors />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        )}
      </Routes>
    </HashRouter>
  );
}
