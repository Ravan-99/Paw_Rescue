import { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { Layout } from './components/Layout';
import {
  EntryGate,
  PendingVerificationScreen,
  RequireAuth,
  RequireRole,
} from './components/RouteGuards';
import { ToastViewport } from './components/ui/Toast';
import { applyThemeToDom, useUiStore } from './stores/uiStore';
import { HomePage } from './pages/HomePage';
import { WelcomePage } from './pages/WelcomePage';
import { ReportPage } from './pages/ReportPage';
import { TrackReportPage } from './pages/TrackReportPage';
import { MyReportsPage } from './pages/MyReportsPage';
import { MapPage } from './pages/MapPage';
import { VolunteerDashboardPage } from './pages/VolunteerDashboardPage';
import { CaseDetailPage } from './pages/CaseDetailPage';
import { MyCasesPage } from './pages/MyCasesPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AuthPage } from './pages/AuthPage';
import { DesignSystemPage } from './pages/DesignSystemPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

export function App() {
  const theme = useUiStore((s) => s.theme);

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Layout>
          <Routes>
            <Route path="/" element={<EntryGate />} />
            <Route path="/welcome" element={<WelcomePage />} />
            <Route path="/home" element={<HomePage />} />
            <Route path="/report" element={<ReportPage />} />
            <Route path="/track/:id" element={<TrackReportPage />} />
            <Route
              path="/my-reports"
              element={
                <RequireAuth>
                  <MyReportsPage />
                </RequireAuth>
              }
            />
            <Route path="/map" element={<MapPage />} />
            <Route
              path="/volunteer/pending"
              element={
                <RequireAuth>
                  <PendingVerificationScreen />
                </RequireAuth>
              }
            />
            <Route
              path="/volunteer"
              element={
                <RequireRole roles={['volunteer', 'organization', 'admin']}>
                  <VolunteerDashboardPage />
                </RequireRole>
              }
            />
            <Route
              path="/cases/:id"
              element={
                <RequireRole roles={['volunteer', 'organization', 'admin']}>
                  <CaseDetailPage />
                </RequireRole>
              }
            />
            <Route
              path="/my-cases"
              element={
                <RequireRole roles={['volunteer', 'organization', 'admin']}>
                  <MyCasesPage />
                </RequireRole>
              }
            />
            <Route
              path="/admin"
              element={
                <RequireRole roles={['admin']}>
                  <AdminDashboardPage />
                </RequireRole>
              }
            />
            <Route path="/auth" element={<AuthPage />} />
            {import.meta.env.DEV && (
              <Route path="/design" element={<DesignSystemPage />} />
            )}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Layout>
        <ToastViewport />
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
