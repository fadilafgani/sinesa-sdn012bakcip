import { useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '@/features/auth/stores/auth-store';
import { useSettingsStore } from '@/features/settings';
import { Login } from '@/features/auth/pages/login';
import { ProtectedRoute } from '@/app/router/protected-route';
import { LoadingSkeleton } from '@/shared/components/loading-skeleton';
import { ErrorBoundary } from '@/shared/components/error-boundary';
import { OfflineDetector } from '@/shared/components/offline-detector';

const AdminDashboard = lazy(() => import('@/features/admin/pages/dashboard').then(m => ({ default: m.AdminDashboard })));
const TeacherDashboard = lazy(() => import('@/features/teacher/pages/dashboard').then(m => ({ default: m.TeacherDashboard })));
const QuizEditor = lazy(() => import('@/features/quiz/pages/quiz-editor').then(m => ({ default: m.QuizEditor })));
const HostSession = lazy(() => import('@/features/session/pages/host-session').then(m => ({ default: m.HostSession })));
const Analytics = lazy(() => import('@/features/teacher/pages/analytics').then(m => ({ default: m.Analytics })));
const StudentDashboard = lazy(() => import('@/features/student/pages/dashboard').then(m => ({ default: m.StudentDashboard })));
const StudentProfile = lazy(() => import('@/features/student/pages/profile').then(m => ({ default: m.StudentProfile })));
const PlaySession = lazy(() => import('@/features/session/pages/play-session').then(m => ({ default: m.PlaySession })));

// ponytail: Route redirector resolving /profile and /account based on user role
const ProfileRedirect = () => {
  const profile = useAuthStore(state => state.profile);
  if (profile?.role === 'admin') {
    return <Navigate to="/admin/dashboard" replace />;
  } else if (profile?.role === 'teacher') {
    return <Navigate to="/teacher/dashboard" replace />;
  }
  return <Navigate to="/student/profile" replace />;
};

// ponytail: Route redirector resolving / and * cleanly to active role dashboard or /login
const RootRedirect = () => {
  const profile = useAuthStore(state => state.profile);
  if (profile?.role === 'admin') {
    return <Navigate to="/admin/dashboard" replace />;
  } else if (profile?.role === 'teacher') {
    return <Navigate to="/teacher/dashboard" replace />;
  } else if (profile?.role === 'student') {
    return <Navigate to="/student/dashboard" replace />;
  }
  return <Navigate to="/login" replace />;
};

// ponytail: Route redirector preserving search parameters when accessing /play alias
const PlayRedirect = () => {
  const location = useLocation();
  return <Navigate to={{ pathname: '/student/play-session', search: location.search }} replace />;
};

function App() {
  const { initialize, loading } = useAuthStore();

  useEffect(() => {
    initialize();
    useSettingsStore.getState().fetchSettings();
  }, [initialize]);

  useEffect(() => {
    if (!loading && typeof performance !== 'undefined' && performance.mark) {
      performance.mark('sinesa_initial_render_complete');

      const getMarkTime = (name: string): number => {
        const entries = performance.getEntriesByName(name, 'mark');
        return entries.length > 0 ? entries[entries.length - 1].startTime : 0;
      };

      const navEntry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const navStart = navEntry ? navEntry.startTime : 0;
      const mainStart = getMarkTime('sinesa_main_start') || navStart;
      const recoveryStart = getMarkTime('sinesa_session_recovery_start') || mainStart;
      const refreshStart = getMarkTime('sinesa_refresh_token_start') || recoveryStart;
      const refreshEnd = getMarkTime('sinesa_refresh_token_end') || refreshStart;
      const recoveryEnd = getMarkTime('sinesa_session_recovery_end') || refreshEnd;
      const profileLoaded = getMarkTime('sinesa_profile_loaded') || recoveryEnd;
      const renderComplete = getMarkTime('sinesa_initial_render_complete') || performance.now();

      const metrics = {
        total_first_load_ms: Number((renderComplete - navStart).toFixed(2)),
        stages: {
          app_initialization_ms: Number((recoveryStart - navStart).toFixed(2)),
          session_recovery_ms: Number((recoveryEnd - recoveryStart).toFixed(2)),
          refresh_token_network_ms: Number((refreshEnd - refreshStart).toFixed(2)),
          profile_loaded_ms: Number((profileLoaded - recoveryEnd).toFixed(2)),
          routing_and_first_render_ms: Number((renderComplete - profileLoaded).toFixed(2)),
        },
        navigation: {
          dns_lookup_ms: navEntry ? Number((navEntry.domainLookupEnd - navEntry.domainLookupStart).toFixed(2)) : 0,
          tcp_connect_ms: navEntry ? Number((navEntry.connectEnd - navEntry.connectStart).toFixed(2)) : 0,
          ttfb_ms: navEntry ? Number((navEntry.responseStart - navEntry.requestStart).toFixed(2)) : 0,
          dom_content_loaded_ms: navEntry ? Number((navEntry.domContentLoadedEventEnd - navStart).toFixed(2)) : 0,
        }
      };

      (window as unknown as Record<string, unknown>).__SINESA_PERF_METRICS__ = metrics;
      console.log('[PERF] First Load Timing Report:', metrics);
    }
  }, [loading]);

  if (loading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-mesh">
        <div className="flex flex-col items-center gap-4">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-primary border-t-transparent"></div>
          <p className="text-sm font-medium text-muted-foreground">Memulai SINESA...</p>
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <OfflineDetector />
      <BrowserRouter>
        <Suspense fallback={<LoadingSkeleton />}>
          <Routes>
            {/* Public Auth Route */}
            <Route path="/login" element={<Login />} />

            {/* Admin Protected Routes */}
            <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
            <Route
              path="/admin/dashboard"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminDashboard initialTab="dashboard" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/users"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminDashboard initialTab="users" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/quizzes"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminDashboard initialTab="quizzes" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/logs"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminDashboard initialTab="logs" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/settings"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminDashboard initialTab="settings" />
                </ProtectedRoute>
              }
            />

            {/* Teacher Protected Routes */}
            <Route path="/teacher" element={<Navigate to="/teacher/dashboard" replace />} />
            <Route
              path="/teacher/dashboard"
              element={
                <ProtectedRoute allowedRoles={['teacher', 'admin']}>
                  <TeacherDashboard initialTab="quizzes" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/teacher/history"
              element={
                <ProtectedRoute allowedRoles={['teacher', 'admin']}>
                  <TeacherDashboard initialTab="history" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/teacher/quiz-editor"
              element={
                <ProtectedRoute allowedRoles={['teacher', 'admin']}>
                  <QuizEditor />
                </ProtectedRoute>
              }
            />
            <Route
              path="/teacher/host-session"
              element={
                <ProtectedRoute allowedRoles={['teacher', 'admin']}>
                  <HostSession />
                </ProtectedRoute>
              }
            />
            <Route
              path="/teacher/analytics"
              element={
                <ProtectedRoute allowedRoles={['teacher', 'admin']}>
                  <Analytics />
                </ProtectedRoute>
              }
            />

            {/* Student Protected Routes */}
            <Route path="/student" element={<Navigate to="/student/dashboard" replace />} />
            <Route
              path="/student/dashboard"
              element={
                <ProtectedRoute allowedRoles={['student', 'admin']}>
                  <StudentDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/student/profile"
              element={
                <ProtectedRoute allowedRoles={['student', 'admin']}>
                  <StudentProfile />
                </ProtectedRoute>
              }
            />
            <Route
              path="/student/settings"
              element={<Navigate to="/student/profile" replace />}
            />
            <Route
              path="/student/play-session"
              element={
                <ProtectedRoute allowedRoles={['student', 'admin']} allowGuest>
                  <PlaySession />
                </ProtectedRoute>
              }
            />
            <Route path="/join" element={<Navigate to="/login?tab=guest" replace />} />
            <Route path="/play" element={<PlayRedirect />} />

            {/* Generic Profile & Account Aliases */}
            <Route
              path="/profile"
              element={
                <ProtectedRoute allowedRoles={['student', 'teacher', 'admin']}>
                  <ProfileRedirect />
                </ProtectedRoute>
              }
            />
            <Route
              path="/account"
              element={
                <ProtectedRoute allowedRoles={['student', 'teacher', 'admin']}>
                  <ProfileRedirect />
                </ProtectedRoute>
              }
            />

            {/* Root & Fallbacks */}
            <Route path="/" element={<RootRedirect />} />
            <Route path="*" element={<RootRedirect />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
