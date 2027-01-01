import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell.tsx';
import { AppProvider, useApp } from './context/AppContext.tsx';
import { ThemeProvider } from './context/ThemeContext.tsx';
import { ToastProvider } from './context/ToastContext.tsx';
import { AccountPage } from './pages/AccountPage.tsx';
import { AdminOverviewPage } from './pages/AdminOverviewPage.tsx';
import { AttendanceConfigPage } from './pages/AttendanceConfigPage.tsx';
import { AttendanceExportPage } from './pages/AttendanceExportPage.tsx';
import { AuthPages } from './pages/AuthPages.tsx';
import { ClubPeoplePage } from './pages/ClubPeoplePage.tsx';
import { ManualAttendancePage } from './pages/ManualAttendancePage.tsx';
import { MarkAttendancePage } from './pages/MarkAttendancePage.tsx';
import { MemberOverviewPage } from './pages/MemberOverviewPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';

const RequireAdmin: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser } = useApp();
  if (!currentUser || currentUser.role !== 'admin') {
    return <Navigate to="/overview" replace />;
  }
  return <>{children}</>;
};

const RequireMember: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser } = useApp();
  if (!currentUser || currentUser.role !== 'member') {
    return <Navigate to="/overview" replace />;
  }
  return <>{children}</>;
};

const AppRoutes: React.FC = () => {
  const { currentUser, authLoading } = useApp();

  if (authLoading) {
    return (
      <div className="auth-shell">
        <main className="auth-center">
          <div className="card" style={{ padding: '24px 32px', textAlign: 'center' }}>
            <p className="page-description">Checking session...</p>
          </div>
        </main>
      </div>
    );
  }

  if (!currentUser) {
    return <AuthPages />;
  }

  return (
    <AppShell>
      <Routes>
        <Route
          path="/overview"
          element={
            currentUser.role === 'admin' ? (
              <AdminOverviewPage />
            ) : (
              <MemberOverviewPage />
            )
          }
        />
        <Route
          path="/export"
          element={
            <RequireAdmin>
              <AttendanceExportPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/manual"
          element={
            <RequireAdmin>
              <ManualAttendancePage />
            </RequireAdmin>
          }
        />
        <Route
          path="/configuration"
          element={
            <RequireAdmin>
              <AttendanceConfigPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/mark"
          element={
            <RequireMember>
              <MarkAttendancePage />
            </RequireMember>
          }
        />
        <Route path="/people" element={<ClubPeoplePage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/overview" replace />} />
      </Routes>
    </AppShell>
  );
};

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AppProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AppProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
