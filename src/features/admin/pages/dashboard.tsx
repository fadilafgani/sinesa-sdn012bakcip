import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/features/auth/stores/auth-store';
import { AdminService, type PasswordResetRequest, type ApprovedResetCodeResponse } from '@/features/admin/services/admin.service';
import { QuizService } from '@/features/quiz/services/quiz.service';
import { SessionService } from '@/features/session/services/session.service';
import type { Profile, UserRole, Quiz, QuizSession, ActivityLog, UserSession, Notification } from '@/types';
import { 
  LayoutDashboard, 
  Users, 
  BookOpen, 
  FileText, 
  Settings, 
  LogOut, 
  Search, 
  Plus, 
  Edit, 
  Trash2, 
  Key, 
  Download, 
  Activity, 
  X, 
  AlertTriangle, 
  Globe,
  Eye,
  EyeOff,
  ChevronLeft,
  ChevronRight,
  UploadCloud,
  Menu,
  RefreshCw,
  ShieldAlert,
  CheckCircle2,
  Clock,
  FileSpreadsheet
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { ThemeToggle } from '@/shared/components/theme-toggle';
import { showConfirm, showError, showSuccess } from '@/shared/utils/swal';
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, Cell } from 'recharts';
import { LazyImage } from '@/shared/components/lazy-image';
import { mediaStorageService } from '@/shared/services/media-storage';
import { useAdminStore } from '@/features/admin/stores/admin-store';
import { useSettingsStore } from '@/features/settings';
import { UserImportModal } from '@/features/admin/components/user-import-modal';

export const AdminDashboard: React.FC = () => {
  const { signOut, isMock, profile: adminProfile } = useAuthStore();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'dashboard' | 'users' | 'quizzes' | 'logs' | 'settings'>('dashboard');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const handleSelectTab = (tab: 'dashboard' | 'users' | 'quizzes' | 'logs' | 'settings') => {
    setActiveTab(tab);
    setIsMobileSidebarOpen(false);
  };

  const handleToggleSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setIsMobileSidebarOpen((prev) => !prev);
    } else {
      setIsSidebarCollapsed((prev) => !prev);
    }
  };

  // Zustand Admin Store selectors (RT-04, RT-06, RT-07)
  const stats = useAdminStore((s) => s.stats);
  const loadingStats = useAdminStore((s) => s.loadingStats);
  const statsError = useAdminStore((s) => s.statsError);
  const fetchStats = useAdminStore((s) => s.fetchStats);

  // Unified Loading States
  const [loading, setLoading] = useState(true);

  // Database Data States
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [sessions, setSessions] = useState<QuizSession[]>([]);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const globalSettings = useSettingsStore(s => s.settings);
  const [settings, setSettings] = useState<Record<string, string>>(() => useSettingsStore.getState().settings);

  useEffect(() => {
    setSettings(globalSettings);
  }, [globalSettings]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [userSessions, setUserSessions] = useState<UserSession[]>([]);

  // User CRUD states
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [showEditUserModal, setShowEditUserModal] = useState(false);
  const [showResetPasswordModal, setShowResetPasswordModal] = useState(false);
  
  const [selectedUser, setSelectedUser] = useState<Profile | null>(null);
  const [userForm, setUserForm] = useState({
    fullName: '',
    email: '',
    username: '',
    password: '',
    role: 'student' as UserRole,
    status: 'active' as 'active' | 'inactive',
    avatarUrl: ''
  });
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarProgress, setAvatarProgress] = useState<number | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [showPasswordText, setShowPasswordText] = useState(false);

  // Session Monitoring Modal states
  const [monitoringSessionId, setMonitoringSessionId] = useState<string | null>(null);
  const [monitoringSession, setMonitoringSession] = useState<QuizSession | null>(null);
  const [monitoringLoading, setMonitoringLoading] = useState(false);
  const [monitoringError, setMonitoringError] = useState<string | null>(null);

  const fetchSessionMonitoring = async (sessionId: string, isSilent = false) => {
    if (!isSilent) setMonitoringLoading(true);
    setMonitoringError(null);
    try {
      if (isMock) {
        const sess = sessions.find(s => s.id === sessionId);
        if (sess) {
          setMonitoringSession(sess);
        } else {
          setMonitoringError('Sesi kuis tidak ditemukan.');
        }
        return;
      }

      const res = await SessionService.getSessionWithParticipants(sessionId);
      if (res.success && res.data) {
        setMonitoringSession(res.data);
        // Synchronize with session listing so card counts match immediately
        setSessions(prev => prev.map(s => s.id === sessionId ? { ...s, ...res.data } : s));
      } else {
        setMonitoringError(res.error || 'Gagal memuat data monitoring sesi.');
      }
    } catch (err: any) {
      setMonitoringError(err?.message || 'Terjadi kesalahan saat memuat data sesi.');
    } finally {
      if (!isSilent) setMonitoringLoading(false);
    }
  };

  const handleOpenMonitoringModal = (session: QuizSession) => {
    setMonitoringSessionId(session.id);
    setMonitoringSession(session);
    fetchSessionMonitoring(session.id, false);
  };

  const handleCloseMonitoringModal = () => {
    setMonitoringSessionId(null);
    setMonitoringSession(null);
    setMonitoringError(null);
  };

  // Live polling for monitoring modal while open (every 2.5s)
  useEffect(() => {
    if (!monitoringSessionId) return;

    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchSessionMonitoring(monitoringSessionId, true);
    }, 2500);

    return () => clearInterval(interval);
  }, [monitoringSessionId]);

  // Filters & Searching & Pagination
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | UserRole>('all');
  const [userPage, setUserPage] = useState(1);
  const usersPerPage = 5;

  const [quizSearch, setQuizSearch] = useState('');
  const [quizPage, setQuizPage] = useState(1);
  const quizzesPerPage = 5;

  const [logSearch, setLogSearch] = useState('');
  const [logFilter, setLogFilter] = useState('all'); // all, login, logout, quiz, admin, cheat
  const [logPage, setLogPage] = useState(1);
  const logsPerPage = 10;
  const [showImportUsersModal, setShowImportUsersModal] = useState(false);

  // Password Recovery Requests Modal states (Opsi 1)
  const [passwordResetRequests, setPasswordResetRequests] = useState<PasswordResetRequest[]>([]);
  const [showPasswordResetsModal, setShowPasswordResetsModal] = useState(false);
  const [resetActionLoadingId, setResetActionLoadingId] = useState<string | null>(null);
  const [lastApprovedCode, setLastApprovedCode] = useState<ApprovedResetCodeResponse | null>(null);

  const loadPasswordResetRequests = async () => {
    if (isMock) return;
    const res = await AdminService.getPasswordResetRequests();
    if (res.success && res.data) {
      setPasswordResetRequests(res.data);
    }
  };

  const handleApproveResetRequest = async (reqId: string) => {
    setResetActionLoadingId(reqId);
    try {
      const res = await AdminService.approvePasswordReset({ id: reqId });
      if (!res.success || !res.data) {
        showError('Gagal', res.error?.message || 'Gagal menyetujui permintaan pemulihan.');
        return;
      }
      setLastApprovedCode(res.data);
      await loadPasswordResetRequests();
    } finally {
      setResetActionLoadingId(null);
    }
  };

  const handleRejectResetRequest = async (reqId: string) => {
    setResetActionLoadingId(reqId);
    try {
      const res = await AdminService.rejectPasswordReset(reqId);
      if (!res.success) {
        showError('Gagal', res.error?.message || 'Gagal menolak permintaan pemulihan.');
        return;
      }
      await loadPasswordResetRequests();
    } finally {
      setResetActionLoadingId(null);
    }
  };

  // Initialize and load data
  const loadAdminData = async () => {
    setLoading(true);
    if (isMock) {
      // 1. Load profiles
      const savedProfiles = JSON.parse(localStorage.getItem('mock_profiles') || '[]');
      const defaultProfiles: Profile[] = [
        { id: 'mock-uuid-admin', role: 'admin', full_name: 'Administrator Sinesa', username: 'admin', email: 'admin@sinesa.com', status: 'active', avatar_url: null, created_at: new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString() },
        { id: 'mock-uuid-teacher', role: 'teacher', full_name: 'Ibu Guru Pertiwi', username: 'pertiwi', email: 'guru@sinesa.com', status: 'active', avatar_url: null, created_at: new Date(Date.now() - 25 * 24 * 3600 * 1000).toISOString() },
        { id: 'mock-uuid-student', role: 'student', full_name: 'Budi Santoso', username: 'budi', email: 'murid@sinesa.com', status: 'active', avatar_url: null, created_at: new Date(Date.now() - 20 * 24 * 3600 * 1000).toISOString() },
        { id: 'mock-uuid-student2', role: 'student', full_name: 'Ani Lestari', username: 'ani_lestari', email: 'ani_lestari@sinesa.com', status: 'inactive', avatar_url: null, created_at: new Date(Date.now() - 15 * 24 * 3600 * 1000).toISOString() },
        { id: 'mock-uuid-student3', role: 'student', full_name: 'Doni Setiawan', username: 'doni', email: 'doni@sinesa.com', status: 'active', avatar_url: null, created_at: new Date(Date.now() - 10 * 24 * 3600 * 1000).toISOString() }
      ];
      const customProfiles: Profile[] = savedProfiles.map((p: any, idx: number) => ({
        id: `mock-custom-${idx}`,
        role: p.role,
        full_name: p.fullName,
        username: p.username || p.fullName.toLowerCase().replace(/\s+/g, '_'),
        email: p.email || (p.username ? p.username + '@sinesa.com' : 'user@sinesa.com'),
        status: p.status || 'active',
        avatar_url: `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(p.fullName)}`,
        created_at: new Date().toISOString()
      }));
      const allProfiles = [...defaultProfiles, ...customProfiles];
      setProfiles(allProfiles);

      // 2. Load quizzes
      const allQuizzes: Quiz[] = JSON.parse(localStorage.getItem('quizzes') || '[]');
      const defaultQuizzes: Quiz[] = [
        {
          id: 'quiz-1',
          teacher_id: 'mock-uuid-teacher',
          title: 'Ulangan Harian Matematika Aljabar',
          description: 'Soal latihan persamaan linier',
          opening_text: 'Kerjakan jujur',
          closing_text: 'Kuis selesai',
          pin_code: '482019',
          duration_per_question: 30,
          random_questions: false,
          random_options: false,
          thumbnail_url: null,
          quiz_mode: 'serius',
          lives_count: 3,
          show_final_result: true,
          show_leaderboard: true,
          show_correct_answer: true,
          show_answer_review: true,
          show_question_result: true,
          show_explanation: true,
          show_score_per_question: true,
          show_question_statistics: true,
          anti_cheat_enabled: false,
          fullscreen_required: false,
          auto_submit_on_violation: 3,
          status: 'active',
          created_at: new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString(),
          updated_at: new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString()
        },
        {
          id: 'quiz-2',
          teacher_id: 'mock-uuid-teacher',
          title: 'Kuis IPA Sistem Pencernaan',
          description: 'Organ-organ pencernaan manusia',
          opening_text: 'Ayo mulai',
          closing_text: 'Selesai',
          pin_code: '190284',
          duration_per_question: 20,
          random_questions: true,
          random_options: true,
          thumbnail_url: null,
          quiz_mode: 'santai',
          lives_count: 5,
          show_final_result: true,
          show_leaderboard: true,
          show_correct_answer: true,
          show_answer_review: true,
          show_question_result: true,
          show_explanation: true,
          show_score_per_question: true,
          show_question_statistics: true,
          anti_cheat_enabled: true,
          fullscreen_required: true,
          auto_submit_on_violation: 3,
          status: 'inactive',
          created_at: new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString(),
          updated_at: new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString()
        }
      ];
      setQuizzes(allQuizzes.length > 0 ? allQuizzes.map(q => ({ ...q, status: q.status || 'active' })) : defaultQuizzes);

      // 3. Load active sessions
      const activeSessions: QuizSession[] = [];
      // Look in localStorage keys
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith('session_')) {
          try {
            const s = JSON.parse(localStorage.getItem(key)!) as QuizSession;
            activeSessions.push(s);
          } catch(e){}
        }
      }
      const defaultSessions: QuizSession[] = [
        {
          id: 'sess-active-1',
          quiz_id: 'quiz-1',
          host_id: 'mock-uuid-teacher',
          status: 'lobby',
          current_stage: 'waiting',
          current_question_index: -1,
          question_started_at: null,
          question_expires_at: null,
          quiz_mode: 'serius',
          lives_count: 3,
          show_final_result: true,
          show_leaderboard: true,
          show_correct_answer: true,
          show_answer_review: true,
          show_question_result: true,
          show_explanation: true,
          show_score_per_question: true,
          show_question_statistics: true,
          anti_cheat_enabled: false,
          fullscreen_required: false,
          auto_submit_on_violation: 3,
          created_at: new Date().toISOString(),
          completed_at: null
        }
      ];
      setSessions(activeSessions.length > 0 ? activeSessions : defaultSessions);

      // 4. Load Activity Logs
      const defaultLogs: ActivityLog[] = [
        { id: 'log-1', user_id: 'mock-uuid-admin', action: 'LOGIN', details: 'Administrator login ke panel admin.', created_at: new Date(Date.now() - 1 * 3600 * 1000).toISOString() },
        { id: 'log-2', user_id: 'mock-uuid-teacher', action: 'CREATE_QUIZ', details: 'Membuat kuis baru: Ulangan Harian Matematika Aljabar.', created_at: new Date(Date.now() - 2 * 3600 * 1000).toISOString() },
        { id: 'log-3', user_id: 'mock-uuid-student', action: 'LOGIN', details: 'Murid masuk ke sistem.', created_at: new Date(Date.now() - 3 * 3600 * 1000).toISOString() },
        { id: 'log-4', user_id: 'mock-uuid-student2', action: 'CHEAT_VIOLATION', details: 'Pelanggaran Fullscreen keluar terdeteksi.', created_at: new Date(Date.now() - 4 * 3600 * 1000).toISOString() }
      ];
      const savedLogs = JSON.parse(localStorage.getItem('mock_activity_logs') || '[]');
      setLogs(savedLogs.length > 0 ? savedLogs : defaultLogs);

      // 5. Load settings
      const savedSettings = JSON.parse(localStorage.getItem('mock_system_settings') || '{}');
      if (Object.keys(savedSettings).length > 0) {
        setSettings(savedSettings);
      }

      // 6. Notifications
      const defaultNotifs: Notification[] = [
        { id: 'notif-1', title: 'Upaya Kecurangan', message: 'Siswa Ani Lestari keluar dari mode fullscreen selama Kuis IPA.', type: 'warning', is_read: false, created_at: new Date(Date.now() - 10 * 60000).toISOString() },
        { id: 'notif-2', title: 'Kuis Baru Dibuat', message: 'Ibu Guru Pertiwi merilis kuis baru: Kuis IPA Sistem Pencernaan.', type: 'success', is_read: true, created_at: new Date(Date.now() - 2 * 3600 * 1000).toISOString() }
      ];
      const savedNotifs = JSON.parse(localStorage.getItem('mock_notifications') || '[]');
      setNotifications(savedNotifs.length > 0 ? savedNotifs : defaultNotifs);

      // 7. Active sessions online (user_sessions)
      const defaultUserSessions: UserSession[] = [
        { id: 'us-1', user_id: 'mock-uuid-admin', login_at: new Date(Date.now() - 2 * 3600 * 1000).toISOString(), last_activity_at: new Date().toISOString(), is_online: true, ip_address: '192.168.1.1', user_agent: 'Chrome/Windows' },
        { id: 'us-2', user_id: 'mock-uuid-teacher', login_at: new Date(Date.now() - 4 * 3600 * 1000).toISOString(), last_activity_at: new Date(Date.now() - 15 * 60 * 1000).toISOString(), is_online: true, ip_address: '192.168.1.20', user_agent: 'Safari/MacOS' },
        { id: 'us-3', user_id: 'mock-uuid-student', login_at: new Date(Date.now() - 1 * 24 * 3600 * 1000).toISOString(), last_activity_at: new Date(Date.now() - 1 * 24 * 3600 * 1000).toISOString(), is_online: false, ip_address: '192.168.1.5', user_agent: 'Chrome/Android' }
      ];
      setUserSessions(defaultUserSessions);

      // Populate mock stats into Zustand store
      useAdminStore.getState().setStats({
        users: {
          total: allProfiles.length,
          teachers: allProfiles.filter(p => p.role === 'teacher').length,
          students: allProfiles.filter(p => p.role === 'student').length,
          admins: allProfiles.filter(p => p.role === 'admin').length,
          active: allProfiles.filter(p => p.status === 'active').length,
          inactive: allProfiles.filter(p => p.status === 'inactive').length,
        },
        quizzes: {
          total: allQuizzes.length || 2,
          active: Math.max(1, (allQuizzes.length || 2) - 1),
          inactive: 1,
        },
        sessions: {
          total: activeSessions.length || 1,
          lobby: 1,
          active: 0,
          completed: 0,
        },
        gameplay: {
          total_participants: 28,
          total_answers: 142,
          correct_answers: 118,
          average_score: 83.1,
        },
        storage: {
          total_files: 12,
          total_bytes: 48920,
        },
        recent_logs: savedLogs.length > 0 ? savedLogs : defaultLogs,
        recent_sessions: [],
        server: {
          php_version: '8.1.10 (Mock)',
          server_time: new Date().toISOString(),
        }
      });

      setLoading(false);
    } else {
      // PHP REST API flow
      try {
        // Fetch stats & telemetry via Zustand store (RT-04, RT-06)
        const statsData = await useAdminStore.getState().fetchStats(true);
        if (statsData?.recent_logs) {
          setLogs(statsData.recent_logs);
          const cheatLogs = statsData.recent_logs.filter((l: any) => l.action === 'CHEAT_VIOLATION');
          if (cheatLogs.length > 0) {
            setNotifications(cheatLogs.map((l: any) => ({
              id: `cheat-notif-${l.id}`,
              title: 'Peringatan Kecurangan Siswa',
              message: l.details || `Pelanggaran anti-cheat terkonfirmasi: ${l.user_name || 'Peserta'}`,
              type: 'warning',
              is_read: false,
              created_at: l.created_at
            })));
          }
        }

        // Fetch profiles
        const profRes = await AdminService.getUsers();
        if (profRes.success && profRes.data) setProfiles(profRes.data);

        // Fetch quizzes
        const quizRes = await QuizService.getAllQuizzes();
        if (quizRes.success && quizRes.data) setQuizzes(quizRes.data);

        // Fetch sessions
        const sessRes = await SessionService.getAllSessions();
        if (sessRes.success && sessRes.data) setSessions(sessRes.data);

        // Fetch system settings via unified store
        const freshSettings = await useSettingsStore.getState().fetchSettings(true);
        setSettings(freshSettings);

        // Fetch password recovery requests
        await loadPasswordResetRequests();

        // User sessions fallback
        setUserSessions([]);

      } catch (err) {
        console.error('Failed to load PHP admin data:', err);
      } finally {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    loadAdminData();
  }, [isMock]);

  // Realtime Simulation (Interval mock logs and joins)
  useEffect(() => {
    if (!isMock || loading) return;

    const names = ['Andi', 'Siti', 'Rian', 'Dewi', 'Putra', 'Eka', 'Lina', 'Yoga'];
    const interval = setInterval(() => {
      // Simulate random activity
      const r = Math.random();
      if (r < 0.25) {
        // Add random log
        const randomName = names[Math.floor(Math.random() * names.length)];
        const actions = [
          { action: 'LOGIN', details: `Murid ${randomName} login ke aplikasi.` },
          { action: 'SUBMIT_ANSWER', details: `Murid ${randomName} mengirimkan jawaban Soal.` },
          { action: 'JOIN_LOBBY', details: `Murid ${randomName} bergabung ke kuis PIN 482019.` }
        ];
        const chosen = actions[Math.floor(Math.random() * actions.length)];
        const newLog: ActivityLog = {
          id: `log-sim-${Date.now()}`,
          user_id: `mock-uuid-student-${Math.floor(Math.random() * 100)}`,
          action: chosen.action,
          details: chosen.details,
          created_at: new Date().toISOString()
        };
        setLogs(prev => [newLog, ...prev]);

        // Save simulated log to localStorage
        const savedLogs = JSON.parse(localStorage.getItem('mock_activity_logs') || '[]');
        localStorage.setItem('mock_activity_logs', JSON.stringify([newLog, ...savedLogs].slice(0, 100)));
      } else if (r < 0.45) {
        // Add warning notification
        const randomName = names[Math.floor(Math.random() * names.length)];
        const newNotif: Notification = {
          id: `notif-sim-${Date.now()}`,
          title: 'Deteksi Pelanggaran',
          message: `Siswa ${randomName} dideteksi meminimalkan jendela kuis!`,
          type: 'warning',
          is_read: false,
          created_at: new Date().toISOString()
        };
        setNotifications(prev => [newNotif, ...prev]);

        const savedNotifs = JSON.parse(localStorage.getItem('mock_notifications') || '[]');
        localStorage.setItem('mock_notifications', JSON.stringify([newNotif, ...savedNotifs].slice(0, 50)));
      } else if (r < 0.65) {
        // Toggle user online status
        setUserSessions(prev => {
          return prev.map(s => {
            if (s.id === 'us-3') {
              return { ...s, is_online: !s.is_online, last_activity_at: new Date().toISOString() };
            }
            return s;
          });
        });
      }
    }, 9000);

    return () => clearInterval(interval);
  }, [isMock, loading]);

  // Periodic polling for online dashboard stats, logs & sessions (every 5s - RT-04, AC-05)
  useEffect(() => {
    if (isMock || loading) return;

    const interval = setInterval(async () => {
      // Pause polling when browser tab is inactive to prevent excessive background requests (AC-08)
      if (typeof document !== 'undefined' && document.hidden) return;

      try {
        const statsData = await useAdminStore.getState().fetchStats(false);
        if (statsData?.recent_logs) {
          setLogs(statsData.recent_logs);
          const cheatLogs = statsData.recent_logs.filter((l: any) => l.action === 'CHEAT_VIOLATION');
          if (cheatLogs.length > 0) {
            setNotifications(cheatLogs.map((l: any) => ({
              id: `cheat-notif-${l.id}`,
              title: 'Peringatan Kecurangan Siswa',
              message: l.details || `Pelanggaran anti-cheat terkonfirmasi: ${l.user_name || 'Peserta'}`,
              type: 'warning',
              is_read: false,
              created_at: l.created_at
            })));
          }
        }
        const sessRes = await SessionService.getAllSessions();
        if (sessRes.success && sessRes.data) {
          setSessions(sessRes.data);
        }
      } catch (_) {}
    }, 5000);

    return () => clearInterval(interval);
  }, [isMock, loading]);

  // Log Out admin
  const handleLogout = async () => {
    const confirmRes = await showConfirm('Keluar Sistem', 'Apakah Anda yakin ingin keluar dari Panel Admin?', 'Keluar', 'Batal');
    if (!confirmRes.isConfirmed) return;
    
    // Log logout activity
    if (isMock) {
      const newLog = {
        id: `log-${Date.now()}`,
        user_id: 'mock-uuid-admin',
        action: 'LOGOUT',
        details: 'Administrator logout dari panel.',
        created_at: new Date().toISOString()
      };
      const savedLogs = JSON.parse(localStorage.getItem('mock_activity_logs') || '[]');
      localStorage.setItem('mock_activity_logs', JSON.stringify([newLog, ...savedLogs].slice(0, 100)));
    }

    await signOut();
    navigate('/login');
  };

  // Helper: Trigger and Log Action
  const createLog = async (action: string, details: string) => {
    const newLog: Omit<ActivityLog, 'id' | 'created_at'> = {
      user_id: adminProfile?.id || 'mock-uuid-admin',
      action,
      details
    };
    if (isMock) {
      const mockLog: ActivityLog = {
        ...newLog,
        id: `log-crud-${Date.now()}`,
        created_at: new Date().toISOString()
      };
      setLogs(prev => [mockLog, ...prev]);
      const savedLogs = JSON.parse(localStorage.getItem('mock_activity_logs') || '[]');
      localStorage.setItem('mock_activity_logs', JSON.stringify([mockLog, ...savedLogs].slice(0, 100)));
    }
  };

  // User CRUD Operations
  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      showError('Gagal', 'Format berkas harus berupa gambar (PNG, JPG, JPEG, WEBP).');
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      showError('Gagal', 'Ukuran gambar maksimal adalah 2 MB.');
      return;
    }

    setAvatarUploading(true);
    setAvatarProgress(0);

    try {
      const result = await mediaStorageService.replace(file, userForm.avatarUrl || '', {
        type: 'profiles',
        onProgress: (p) => setAvatarProgress(p)
      });

      if (!result.success) {
        throw new Error(result.message || 'Gagal mengunggah avatar.');
      }

      setUserForm(prev => ({ ...prev, avatarUrl: result.url }));
      // Refresh storage metrics after upload (RT-05)
      useAdminStore.getState().fetchStats(true);
    } catch (err: any) {
      console.error('Avatar upload error:', err);
      showError('Gagal', `Gagal mengunggah foto profil: ${err.message}`);
    } finally {
      setAvatarUploading(false);
      setAvatarProgress(null);
    }
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userForm.fullName || !userForm.email || !userForm.username) {
      showError('Gagal', 'Harap isi semua kolom wajib!');
      return;
    }
    if (!selectedUser && !userForm.password) {
      showError('Gagal', 'Harap masukkan kata sandi untuk pengguna baru!');
      return;
    }

    if (isMock) {
      if (selectedUser) {
        // Edit User
        const updated = profiles.map(p => {
          if (p.id === selectedUser.id) {
            return {
              ...p,
              full_name: userForm.fullName,
              username: userForm.username,
              role: userForm.role,
              status: userForm.status,
              email: userForm.email,
              avatar_url: userForm.avatarUrl || p.avatar_url
            };
          }
          return p;
        });
        setProfiles(updated);
        
        // Update mock_profiles storage
        const customProfs = updated.filter(p => p.id.startsWith('mock-custom-')).map(p => ({
          fullName: p.full_name,
          email: p.email || (p.username ? p.username + '@sinesa.com' : 'user@sinesa.com'),
          username: p.username,
          role: p.role,
          status: p.status,
          avatarUrl: p.avatar_url
        }));
        localStorage.setItem('mock_profiles', JSON.stringify(customProfs));

        createLog('EDIT_USER', `Mengedit profil pengguna: ${userForm.fullName} (${userForm.role})`);
        showSuccess('Berhasil', 'Data pengguna berhasil diperbarui!');
      } else {
        // Add User
        const newProf: Profile = {
          id: `mock-custom-${Date.now()}`,
          full_name: userForm.fullName,
          username: userForm.username,
          role: userForm.role,
          status: userForm.status,
          email: userForm.email,
          avatar_url: userForm.avatarUrl || `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(userForm.fullName)}`,
          created_at: new Date().toISOString()
        };
        setProfiles(prev => [newProf, ...prev]);

        // Save custom profiles
        const customProfs = JSON.parse(localStorage.getItem('mock_profiles') || '[]');
        customProfs.push({
          fullName: userForm.fullName,
          email: userForm.email,
          username: userForm.username,
          role: userForm.role,
          status: userForm.status,
          avatarUrl: userForm.avatarUrl
        });
        localStorage.setItem('mock_profiles', JSON.stringify(customProfs));

        createLog('ADD_USER', `Menambahkan pengguna baru: ${userForm.fullName} (${userForm.role})`);
        showSuccess('Berhasil', 'Pengguna baru berhasil ditambahkan!');
      }
      setShowAddUserModal(false);
      setShowEditUserModal(false);
      return;
    }

    // PHP REST API Online CRUD logic
    try {
      if (selectedUser) {
        // Edit profile details
        const res = await AdminService.updateUser(selectedUser.id, {
          full_name: userForm.fullName,
          username: userForm.username,
          role: userForm.role,
          status: userForm.status,
          email: userForm.email,
          avatar_url: userForm.avatarUrl || undefined
        });

        if (!res.success || !res.data) {
          throw new Error(res.error?.message || 'Gagal memperbarui pengguna');
        }

        setProfiles(profiles.map(p => p.id === selectedUser.id ? res.data! : p));
        createLog('EDIT_USER', `Mengedit profil pengguna online: ${userForm.fullName} (${selectedUser.id})`);
        showSuccess('Berhasil', 'Data pengguna online diperbarui!');
        await useAdminStore.getState().fetchStats(true);
      } else {
        // Create new user directly via PHP REST API
        const res = await AdminService.createUser({
          full_name: userForm.fullName,
          email: userForm.email,
          password: userForm.password,
          username: userForm.username || undefined,
          role: userForm.role,
          status: userForm.status,
          avatar_url: userForm.avatarUrl || undefined
        });

        if (!res.success || !res.data) {
          throw new Error(res.error?.message || 'Gagal menambahkan pengguna');
        }

        setProfiles(prev => [res.data!, ...prev]);
        createLog('ADD_USER', `Menambahkan pengguna online baru: ${userForm.fullName} (${userForm.role})`);
        showSuccess('Berhasil', 'Pengguna online baru berhasil ditambahkan!');
        await useAdminStore.getState().fetchStats(true);
      }
      setShowAddUserModal(false);
      setShowEditUserModal(false);
    } catch(err: any) {
      showError('Gagal', `Gagal menyimpan data online: ${err.message}`);
    }
  };

  const handleDeleteUser = async (userId: string, name: string) => {
    if (userId.startsWith('mock-uuid-admin') || userId === adminProfile?.id) {
      showError('Gagal', 'Akun administrator utama tidak dapat dihapus!');
      return;
    }

    const confirmRes = await showConfirm('Hapus Pengguna', `Apakah Anda yakin ingin menghapus "${name}" secara permanen?`, 'Ya, Hapus', 'Batal');
    if (!confirmRes.isConfirmed) return;

    if (isMock) {
      const updated = profiles.filter(p => p.id !== userId);
      setProfiles(updated);

      // Save custom profiles
      const customProfs = updated.filter(p => p.id.startsWith('mock-custom-')).map(p => ({
        fullName: p.full_name,
        email: p.email || (p.username ? p.username + '@sinesa.com' : 'user@sinesa.com'),
        username: p.username,
        role: p.role,
        status: p.status
      }));
      localStorage.setItem('mock_profiles', JSON.stringify(customProfs));

      createLog('DELETE_USER', `Menghapus pengguna: ${name}`);
      showSuccess('Berhasil', 'Pengguna berhasil dihapus!');
      return;
    }

    try {
      const res = await AdminService.deleteUser(userId);
      if (!res.success) throw new Error(res.error?.message || 'Gagal menghapus pengguna');
      setProfiles(profiles.filter(p => p.id !== userId));
      createLog('DELETE_USER', `Menghapus pengguna online: ${name} (${userId})`);
      showSuccess('Berhasil', 'Pengguna online berhasil dihapus dari database!');
      await useAdminStore.getState().fetchStats(true);
    } catch(err: any) {
      showError('Gagal', `Gagal menghapus online: ${err.message}`);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser || !resetPasswordValue) return;

    if (isMock) {
      createLog('RESET_PASSWORD', `Mereset password pengguna: ${selectedUser.full_name}`);
      showSuccess('Berhasil', `Password "${selectedUser.full_name}" diset ulang menjadi: ${resetPasswordValue} (Mode Mock)`);
      setShowResetPasswordModal(false);
      setResetPasswordValue('');
      return;
    }

    try {
      const res = await AdminService.updateUser(selectedUser.id, {
        password: resetPasswordValue
      });
      if (!res.success) throw new Error(res.error?.message || 'Gagal mereset password');
      showSuccess('Berhasil', `Password "${selectedUser.full_name}" berhasil direset ulang.`);
      createLog('RESET_PASSWORD', `Mereset password online untuk: ${selectedUser.full_name} (${selectedUser.id})`);
      setShowResetPasswordModal(false);
      setResetPasswordValue('');
    } catch(err: any) {
      showError('Gagal', err.message);
    }
  };

  const toggleUserStatus = async (user: Profile) => {
    if (user.id.startsWith('mock-uuid-admin') || user.id === adminProfile?.id) {
      showError('Gagal', 'Status administrator utama tidak dapat diubah!');
      return;
    }
    const newStatus: 'active' | 'inactive' = user.status === 'active' ? 'inactive' : 'active';
    
    if (isMock) {
      const updated = profiles.map(p => p.id === user.id ? { ...p, status: newStatus } : p);
      setProfiles(updated);
      
      const customProfs = updated.filter(p => p.id.startsWith('mock-custom-')).map(p => ({
        fullName: p.full_name,
        email: p.email || (p.username ? p.username + '@sinesa.com' : 'user@sinesa.com'),
        username: p.username,
        role: p.role,
        status: p.status
      }));
      localStorage.setItem('mock_profiles', JSON.stringify(customProfs));

      createLog('TOGGLE_STATUS', `Mengubah status akun "${user.full_name}" menjadi: ${newStatus}`);
      showSuccess('Berhasil', `Status akun diubah menjadi: ${newStatus === 'active' ? 'Aktif' : 'Nonaktif'}`);
      return;
    }

    try {
      const res = await AdminService.updateUser(user.id, { status: newStatus });
      if (!res.success) throw new Error(res.error?.message || 'Gagal mengubah status');
      setProfiles(profiles.map(p => p.id === user.id ? { ...p, status: newStatus } : p));
      createLog('TOGGLE_STATUS', `Mengubah status akun online "${user.full_name}" menjadi: ${newStatus}`);
      showSuccess('Berhasil', `Status akun online diubah menjadi: ${newStatus === 'active' ? 'Aktif' : 'Nonaktif'}`);
      await useAdminStore.getState().fetchStats(true);
    } catch(err: any) {
      showError('Gagal', `Gagal mengubah status: ${err.message}`);
    }
  };

  // Quiz Management Operations
  const toggleQuizStatus = async (quiz: Quiz) => {
    const newStatus: 'active' | 'inactive' = quiz.status === 'active' ? 'inactive' : 'active';

    if (isMock) {
      const updated = quizzes.map(q => q.id === quiz.id ? { ...q, status: newStatus } : q);
      setQuizzes(updated);
      localStorage.setItem('quizzes', JSON.stringify(updated));
      createLog('TOGGLE_QUIZ_STATUS', `Mengubah status kuis "${quiz.title}" menjadi: ${newStatus}`);
      showSuccess('Berhasil', `Kuis diubah menjadi: ${newStatus === 'active' ? 'Aktif' : 'Nonaktif'}`);
      return;
    }

    try {
      const res = await QuizService.updateQuiz(quiz.id, { status: newStatus });
      if (!res.success) throw res.error;
      setQuizzes(quizzes.map(q => q.id === quiz.id ? { ...q, status: newStatus } : q));
      createLog('TOGGLE_QUIZ_STATUS', `Mengubah status kuis online "${quiz.title}" menjadi: ${newStatus}`);
      showSuccess('Berhasil', `Kuis online diubah menjadi: ${newStatus === 'active' ? 'Aktif' : 'Nonaktif'}`);
      await useAdminStore.getState().fetchStats(true);
    } catch(err: any) {
      showError('Gagal', err.message);
    }
  };

  const handleDeleteQuiz = async (quiz: Quiz) => {
    const confirmRes = await showConfirm('Hapus Kuis', `Apakah Anda yakin ingin menghapus kuis "${quiz.title}" beserta seluruh pertanyaan didalamnya?`, 'Ya, Hapus', 'Batal');
    if (!confirmRes.isConfirmed) return;

    if (isMock) {
      const updated = quizzes.filter(q => q.id !== quiz.id);
      setQuizzes(updated);
      localStorage.setItem('quizzes', JSON.stringify(updated));
      createLog('DELETE_QUIZ', `Menghapus kuis: ${quiz.title}`);
      showSuccess('Berhasil', 'Kuis berhasil dihapus dari sistem (Mode Mock).');
      return;
    }

    try {
      const res = await QuizService.deleteQuiz(quiz.id);
      if (!res.success) throw res.error;
      setQuizzes(quizzes.filter(q => q.id !== quiz.id));
      createLog('DELETE_QUIZ', `Menghapus kuis online: ${quiz.title} (${quiz.id})`);
      showSuccess('Berhasil', 'Kuis online berhasil dihapus dari database.');
      await useAdminStore.getState().fetchStats(true);
    } catch(err: any) {
      showError('Gagal', err.message);
    }
  };

  // Settings Save Operation
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await useSettingsStore.getState().updateSettings(settings as any);
      createLog('SAVE_SETTINGS', 'Menyimpan konfigurasi pengaturan sistem & identitas sekolah.');
      showSuccess('Berhasil', 'Pengaturan sistem & identitas sekolah berhasil disimpan!');
      await useAdminStore.getState().fetchStats(true);
    } catch(err: any) {
      showError('Gagal', err.message || 'Gagal menyimpan pengaturan');
    }
  };

  // Activity Log Export to CSV
  const handleExportCSV = () => {
    if (logs.length === 0) {
      showError('Gagal', 'Tidak ada log untuk diekspor!');
      return;
    }

    const headers = ['ID Log', 'ID Pengguna', 'Aksi', 'Keterangan Detail', 'Waktu Dibuat'];
    const csvRows = [headers.join(',')];

    logs.forEach(log => {
      const row = [
        `"${log.id}"`,
        `"${log.user_id || 'SYSTEM'}"`,
        `"${log.action}"`,
        `"${(log.details || '').replace(/"/g, '""')}"`,
        `"${new Date(log.created_at).toLocaleString('id-ID')}"`
      ];
      csvRows.push(row.join(','));
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + csvRows.join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `SINESA_Activity_Logs_${new Date().toISOString().slice(0,10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    createLog('EXPORT_CSV', 'Mengekspor log aktivitas sistem ke format CSV.');
    showSuccess('Berhasil', 'File log CSV berhasil diunduh!');
  };

  // Notifications clear
  const clearNotification = (id: string) => {
    setNotifications(notifications.filter(n => n.id !== id));
    if (isMock) {
      const saved = JSON.parse(localStorage.getItem('mock_notifications') || '[]');
      localStorage.setItem('mock_notifications', JSON.stringify(saved.filter((n: any) => n.id !== id)));
    }
  };

  // Filtered & Paginated Arrays
  const filteredUsers = profiles.filter(p => {
    const q = userSearch.toLowerCase();
    const matchesSearch = p.full_name.toLowerCase().includes(q) || 
                          (p.email && p.email.toLowerCase().includes(q)) ||
                          (p.username && p.username.toLowerCase().includes(q)) ||
                          (p.class_name && p.class_name.toLowerCase().includes(q));
    const matchesRole = userRoleFilter === 'all' || p.role === userRoleFilter;
    return matchesSearch && matchesRole;
  });

  const totalUserPages = Math.ceil(filteredUsers.length / usersPerPage) || 1;
  const paginatedUsers = filteredUsers.slice((userPage - 1) * usersPerPage, userPage * usersPerPage);

  const filteredQuizzes = quizzes.filter(q => {
    const creator = profiles.find(p => p.id === q.teacher_id)?.full_name || 'Guru';
    return q.title.toLowerCase().includes(quizSearch.toLowerCase()) || creator.toLowerCase().includes(quizSearch.toLowerCase());
  });

  const totalQuizPages = Math.ceil(filteredQuizzes.length / quizzesPerPage) || 1;
  const paginatedQuizzes = filteredQuizzes.slice((quizPage - 1) * quizzesPerPage, quizPage * quizzesPerPage);

  const filteredLogs = logs.filter(l => {
    const matchesSearch = l.action.toLowerCase().includes(logSearch.toLowerCase()) || 
                          (l.details && l.details.toLowerCase().includes(logSearch.toLowerCase()));
    
    let matchesType = true;
    if (logFilter === 'login') matchesType = l.action === 'LOGIN';
    else if (logFilter === 'logout') matchesType = l.action === 'LOGOUT';
    else if (logFilter === 'quiz') matchesType = l.action.includes('QUIZ');
    else if (logFilter === 'admin') matchesType = l.action.includes('USER') || l.action.includes('SETTINGS') || l.action.includes('PASSWORD');
    else if (logFilter === 'cheat') matchesType = l.action.includes('CHEAT');

    return matchesSearch && matchesType;
  });

  const totalLogPages = Math.ceil(filteredLogs.length / logsPerPage) || 1;
  const paginatedLogs = filteredLogs.slice((logPage - 1) * logsPerPage, logPage * logsPerPage);

  // Stats computation (derived from Zustand store stats with fallback to local state)
  const totalUsersCount = stats?.users?.total ?? profiles.length;
  const totalTeachersCount = stats?.users?.teachers ?? profiles.filter(p => p.role === 'teacher').length;
  const totalStudentsCount = stats?.users?.students ?? profiles.filter(p => p.role === 'student').length;
  const totalQuizzesCount = stats?.quizzes?.total ?? quizzes.length;
  const totalSessionsCount = stats?.sessions?.total ?? sessions.length;
  const activeParticipantsInSessions = sessions
    .filter(s => s.status !== 'completed')
    .reduce((acc, s) => acc + (s.participant_count ?? 0), 0);
  const totalActiveUsers = (stats?.users?.active && stats.users.active > 0)
    ? Math.max(stats.users.active, activeParticipantsInSessions)
    : Math.max(activeParticipantsInSessions, userSessions.filter(s => s.is_online).length);
  const totalAnswersProcessed = stats?.gameplay?.total_answers ?? 0;
  const totalStorageBytes = stats?.storage?.total_bytes ?? 0;

  // Chart Data preparation
  const userStatsData = [
    { name: 'Admin', total: profiles.filter(p => p.role === 'admin').length, fill: '#ef4444' },
    { name: 'Guru', total: totalTeachersCount, fill: '#3b82f6' },
    { name: 'Murid', total: totalStudentsCount, fill: '#f59e0b' }
  ];

  const quizActivityData = [
    { name: 'Kuis Aktif', total: quizzes.filter(q => q.status === 'active').length },
    { name: 'Kuis Nonaktif', total: quizzes.filter(q => q.status === 'inactive').length },
    { name: 'Sesi Lobby', total: sessions.filter(s => s.status === 'lobby').length },
    { name: 'Sesi Aktif', total: sessions.filter(s => s.status === 'active').length },
    { name: 'Sesi Selesai', total: sessions.filter(s => s.status === 'completed').length }
  ];

  return (
    <div className="flex h-dvh w-full bg-mesh overflow-hidden text-foreground relative">
      {/* Mobile / PWA Backdrop */}
      {isMobileSidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 backdrop-blur-xs lg:hidden"
          onClick={() => setIsMobileSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* 1. SIDEBAR NAVIGATION */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 max-w-[82vw] bg-card/95 backdrop-blur-md border-r border-border flex flex-col justify-between transition-all duration-300 ease-in-out ${
          isMobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        } lg:static lg:z-auto lg:translate-x-0 lg:bg-card/85 lg:shrink-0 ${
          isSidebarCollapsed ? 'lg:w-0 lg:overflow-hidden lg:border-none' : 'lg:w-64'
        }`}
      >
        <div className="flex flex-col flex-1 min-h-0">
          {/* Brand Header */}
          <div className="p-5 sm:p-6 border-b border-border flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 rounded-2xl bg-white border border-border/60 flex items-center justify-center p-1 shadow-md shadow-primary/10 shrink-0 overflow-hidden">
                {settings.app_logo ? (
                  <img 
                    data-testid="admin-brand-logo"
                    src={settings.app_logo} 
                    alt="Logo Aplikasi"
                    className="h-8 w-8 object-contain"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = '/logo-sdn012.png';
                    }}
                  />
                ) : (
                  <span className="font-black text-primary text-xl">
                    {(settings.app_name || 'S').charAt(0)}
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <h1 data-testid="admin-brand-name" className="font-extrabold text-base tracking-tight leading-none text-foreground truncate">
                  {settings.app_name || 'SINESA'} Admin
                </h1>
                <span className="text-[9px] text-muted-foreground font-black uppercase tracking-wider block mt-1 truncate max-w-[140px]">
                  {settings.school_name || 'Control Center'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(false)}
              className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/60 lg:hidden shrink-0"
              aria-label="Tutup Menu"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Menu Items */}
          <nav className="p-4 space-y-1 overflow-y-auto flex-1">
            <button
              data-testid="tab-dashboard"
              onClick={() => handleSelectTab('dashboard')}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-semibold transition active:scale-[0.98] ${
                activeTab === 'dashboard'
                  ? 'bg-amber-500 text-yellow-950 shadow-md shadow-amber-500/15'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
              }`}
            >
              <LayoutDashboard className="h-4.5 w-4.5 shrink-0" />
              Dashboard
            </button>
            
            <button
              data-testid="tab-users"
              onClick={() => handleSelectTab('users')}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-semibold transition active:scale-[0.98] ${
                activeTab === 'users'
                  ? 'bg-amber-500 text-yellow-950 shadow-md shadow-amber-500/15'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
              }`}
            >
              <Users className="h-4.5 w-4.5 shrink-0" />
              Kelola Pengguna
            </button>

            <button
              data-testid="tab-quizzes"
              onClick={() => handleSelectTab('quizzes')}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-semibold transition active:scale-[0.98] ${
                activeTab === 'quizzes'
                  ? 'bg-amber-500 text-yellow-950 shadow-md shadow-amber-500/15'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
              }`}
            >
              <BookOpen className="h-4.5 w-4.5 shrink-0" />
              Kelola Kuis
            </button>

            <button
              data-testid="tab-logs"
              onClick={() => handleSelectTab('logs')}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-semibold transition active:scale-[0.98] ${
                activeTab === 'logs'
                  ? 'bg-amber-500 text-yellow-950 shadow-md shadow-amber-500/15'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
              }`}
            >
              <FileText className="h-4.5 w-4.5 shrink-0" />
              Log Aktivitas
            </button>

            <button
              data-testid="tab-settings"
              onClick={() => handleSelectTab('settings')}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-semibold transition active:scale-[0.98] ${
                activeTab === 'settings'
                  ? 'bg-amber-500 text-yellow-950 shadow-md shadow-amber-500/15'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
              }`}
            >
              <Settings className="h-4.5 w-4.5 shrink-0" />
              Pengaturan Sistem
            </button>
          </nav>
        </div>

        {/* Sidebar Footer Account */}
        <div className="p-4 border-t border-border bg-muted/20 shrink-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <LazyImage 
                src={adminProfile?.avatar_url || `https://api.dicebear.com/7.x/adventurer/svg?seed=admin`}
                alt="Admin Avatar"
                className="h-9 w-9 rounded-xl border bg-background shrink-0"
              />
              <div className="text-left min-w-0">
                <p className="text-xs font-black text-foreground max-w-[110px] truncate leading-tight">
                  {adminProfile?.full_name || 'Admin SINESA'}
                </p>
                <span className="text-[9px] font-black text-muted-foreground uppercase">
                  Administrator
                </span>
              </div>
            </div>
            
            <button
              onClick={handleLogout}
              className="p-2 rounded-xl text-destructive hover:bg-destructive/10 border border-transparent hover:border-destructive/20 active:scale-95 transition shrink-0"
              title="Keluar"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* 2. MAIN LAYOUT */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* Top Navbar */}
        <header className="min-h-16 border-b border-border bg-card/40 backdrop-blur-md flex items-center justify-between gap-3 flex-wrap px-4 sm:px-6 lg:px-8 py-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={handleToggleSidebar}
              className="p-2 -ml-1 sm:-ml-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/50 transition active:scale-95 shrink-0"
              title="Buka / Tutup Menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h2 className="text-base sm:text-lg font-black text-foreground tracking-tight capitalize truncate">
              {activeTab === 'dashboard' && 'Dashboard Utama'}
              {activeTab === 'users' && 'Manajemen Pengguna'}
              {activeTab === 'quizzes' && 'Manajemen Kuis'}
              {activeTab === 'logs' && 'Audit Log Sistem'}
              {activeTab === 'settings' && 'Konfigurasi Sistem'}
            </h2>
            {isMock && (
              <span className="rounded bg-amber-500/10 border border-amber-500/30 px-1.5 py-0.5 text-[8px] font-bold text-amber-500 uppercase tracking-widest">
                Demo Mode
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 sm:gap-4 shrink-0">
            {/* System sync indicator / manual trigger */}
            <button
              type="button"
              onClick={() => fetchStats(true)}
              data-testid="btn-refresh-stats"
              disabled={loadingStats}
              className={`flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full border transition active:scale-95 ${
                statsError 
                  ? 'text-destructive border-destructive/30 bg-destructive/10' 
                  : 'text-green-600 dark:text-green-400 border-green-500/20 bg-green-500/10 hover:bg-green-500/20'
              }`}
              title="Klik untuk menyinkronkan data statistik"
            >
              <RefreshCw className={`h-3 w-3 ${loadingStats ? 'animate-spin' : ''}`} />
              <span>{loadingStats ? 'Sync...' : statsError ? 'Sync Error' : 'Live Sync'}</span>
            </button>

            <ThemeToggle />
          </div>
        </header>

        {/* Active Tab Panel Page Body */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <AnimatePresence mode="wait">
            {loading ? (
              <div className="h-full w-full flex flex-col items-center justify-center space-y-4">
                <div className="h-12 w-12 animate-spin border-4 border-amber-500 border-t-transparent rounded-full" />
                <p className="text-sm font-semibold text-muted-foreground">Memuat data panel administrator...</p>
              </div>
            ) : (
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.15 }}
                className="h-full space-y-8"
              >
                {/* ==================== TAB: DASHBOARD ==================== */}
                {activeTab === 'dashboard' && (
                  <div className="space-y-8">
                    {/* Error Banner if Stats fail */}
                    {statsError && (
                      <div data-testid="stats-error-banner" className="p-3 rounded-2xl bg-destructive/10 border border-destructive/20 text-destructive text-xs font-semibold flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span>Gagal menyinkronkan statistik: {statsError}</span>
                        </div>
                        <button 
                          onClick={() => fetchStats(true)} 
                          className="text-[11px] underline font-bold hover:text-foreground"
                        >
                          Coba Lagi
                        </button>
                      </div>
                    )}

                    {/* Stats Premium Cards Grid */}
                    <div data-testid="stats-grid" className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-4">
                      {/* 1. Total Pengguna */}
                      <div data-testid="stat-total-users" className="glass-panel p-4 rounded-3xl border text-left bg-card/30 flex flex-col justify-between min-h-[110px]">
                        <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">Total Pengguna</span>
                        {loadingStats && !stats ? <div className="h-7 w-14 bg-muted/50 animate-pulse rounded-lg" /> : statsError && !stats ? <span className="text-xs text-destructive font-bold flex items-center gap-1" title={statsError}><AlertTriangle className="h-3 w-3 shrink-0" /> Error</span> : <h3 className="text-2xl lg:text-3xl font-black text-foreground leading-none">{totalUsersCount}</h3>}
                      </div>

                      {/* 2. Total Guru */}
                      <div data-testid="stat-total-teachers" className="glass-panel p-4 rounded-3xl border text-left bg-card/30 flex flex-col justify-between min-h-[110px]">
                        <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">Total Guru</span>
                        {loadingStats && !stats ? <div className="h-7 w-14 bg-muted/50 animate-pulse rounded-lg" /> : statsError && !stats ? <span className="text-xs text-destructive font-bold flex items-center gap-1" title={statsError}><AlertTriangle className="h-3 w-3 shrink-0" /> Error</span> : <h3 className="text-2xl lg:text-3xl font-black text-primary leading-none">{totalTeachersCount}</h3>}
                      </div>

                      {/* 3. Total Murid */}
                      <div data-testid="stat-total-students" className="glass-panel p-4 rounded-3xl border text-left bg-card/30 flex flex-col justify-between min-h-[110px]">
                        <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">Total Murid</span>
                        {loadingStats && !stats ? <div className="h-7 w-14 bg-muted/50 animate-pulse rounded-lg" /> : statsError && !stats ? <span className="text-xs text-destructive font-bold flex items-center gap-1" title={statsError}><AlertTriangle className="h-3 w-3 shrink-0" /> Error</span> : <h3 className="text-2xl lg:text-3xl font-black text-yellow-500 leading-none">{totalStudentsCount}</h3>}
                      </div>

                      {/* 4. Total Kuis */}
                      <div data-testid="stat-total-quizzes" className="glass-panel p-4 rounded-3xl border text-left bg-card/30 flex flex-col justify-between min-h-[110px]">
                        <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">Total Kuis</span>
                        {loadingStats && !stats ? <div className="h-7 w-14 bg-muted/50 animate-pulse rounded-lg" /> : statsError && !stats ? <span className="text-xs text-destructive font-bold flex items-center gap-1" title={statsError}><AlertTriangle className="h-3 w-3 shrink-0" /> Error</span> : <h3 className="text-2xl lg:text-3xl font-black text-green-500 leading-none">{totalQuizzesCount}</h3>}
                      </div>

                      {/* 5. Sesi Kuis */}
                      <div data-testid="stat-total-sessions" className="glass-panel p-4 rounded-3xl border text-left bg-card/30 flex flex-col justify-between min-h-[110px]">
                        <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">Sesi Kuis</span>
                        {loadingStats && !stats ? <div className="h-7 w-14 bg-muted/50 animate-pulse rounded-lg" /> : statsError && !stats ? <span className="text-xs text-destructive font-bold flex items-center gap-1" title={statsError}><AlertTriangle className="h-3 w-3 shrink-0" /> Error</span> : <h3 className="text-2xl lg:text-3xl font-black text-purple-500 leading-none">{totalSessionsCount}</h3>}
                      </div>

                      {/* 6. Pengguna Aktif */}
                      <div data-testid="stat-active-users" className="glass-panel p-4 rounded-3xl border text-left bg-card/30 flex flex-col justify-between min-h-[110px]">
                        <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">Pengguna Aktif</span>
                        {loadingStats && !stats ? <div className="h-7 w-14 bg-muted/50 animate-pulse rounded-lg" /> : statsError && !stats ? <span className="text-xs text-destructive font-bold flex items-center gap-1" title={statsError}><AlertTriangle className="h-3 w-3 shrink-0" /> Error</span> : <h3 className="text-2xl lg:text-3xl font-black text-rose-500 leading-none">{totalActiveUsers}</h3>}
                      </div>

                      {/* 7. Jawaban Diproses (AC-01) */}
                      <div data-testid="stat-processed-answers" className="glass-panel p-4 rounded-3xl border text-left bg-card/30 flex flex-col justify-between min-h-[110px]">
                        <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">Jawaban Diproses</span>
                        {loadingStats && !stats ? (
                          <div className="h-7 w-14 bg-muted/50 animate-pulse rounded-lg" />
                        ) : statsError && !stats ? (
                          <span className="text-xs text-destructive font-bold flex items-center gap-1" title={statsError}>
                            <AlertTriangle className="h-3 w-3 shrink-0" /> Error
                          </span>
                        ) : (
                          <h3 className="text-2xl lg:text-3xl font-black text-cyan-500 leading-none">{totalAnswersProcessed}</h3>
                        )}
                      </div>

                      {/* 8. Penyimpanan (AC-02) */}
                      <div data-testid="stat-storage" className="glass-panel p-4 rounded-3xl border text-left bg-card/30 flex flex-col justify-between min-h-[110px]">
                        <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">Penyimpanan</span>
                        {loadingStats && !stats ? (
                          <div className="h-7 w-20 bg-muted/50 animate-pulse rounded-lg" />
                        ) : statsError && !stats ? (
                          <span className="text-xs text-destructive font-bold flex items-center gap-1" title={statsError}>
                            <AlertTriangle className="h-3 w-3 shrink-0" /> Error
                          </span>
                        ) : (
                          <h3 className="text-xl lg:text-2xl font-black text-emerald-500 leading-none truncate" title={`${totalStorageBytes} Bytes`}>
                            {totalStorageBytes} Bytes
                          </h3>
                        )}
                      </div>
                    </div>

                    {/* Chart Visualization Section */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                      {/* User growth chart */}
                      <div className="glass-panel p-6 rounded-3xl border bg-card/10 space-y-4">
                        <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                          <Users className="h-4 w-4 text-primary" /> Distribusi Role Pengguna
                        </h4>
                        <div className="h-64">
                          <ResponsiveContainer width="100%" height="100%">
                             <BarChart data={userStatsData}>
                               <XAxis dataKey="name" stroke="#888888" fontSize={11} tickLine={false} axisLine={false} />
                               <YAxis stroke="#888888" fontSize={11} tickLine={false} axisLine={false} />
                               <Tooltip 
                                 contentStyle={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '12px', fontSize: '12px', color: '#fff' }}
                                 itemStyle={{ color: '#fff' }}
                                 labelStyle={{ color: '#fff' }}
                               />
                               <Bar dataKey="total" radius={[8, 8, 0, 0]} maxBarSize={50}>
                                 {userStatsData.map((entry, index) => (
                                   <Cell key={`cell-${index}`} fill={entry.fill} />
                                 ))}
                               </Bar>
                             </BarChart>
                           </ResponsiveContainer>
                         </div>
                       </div>

                       {/* Quiz activity chart */}
                       <div className="glass-panel p-6 rounded-3xl border bg-card/10 space-y-4">
                         <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                           <Activity className="h-4 w-4 text-yellow-500" /> Statistik Aktivitas Evaluasi
                         </h4>
                         <div className="h-64">
                           <ResponsiveContainer width="100%" height="100%">
                             <BarChart data={quizActivityData}>
                               <XAxis dataKey="name" stroke="#888888" fontSize={10} tickLine={false} axisLine={false} />
                               <YAxis stroke="#888888" fontSize={11} tickLine={false} axisLine={false} />
                               <Tooltip 
                                 contentStyle={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '12px', fontSize: '12px', color: '#fff' }}
                                 itemStyle={{ color: '#fff' }}
                                 labelStyle={{ color: '#fff' }}
                               />
                               <Bar dataKey="total" fill="#fbbf24" radius={[8, 8, 0, 0]} maxBarSize={45} />
                             </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    </div>

                    {/* Realtime Monitoring & Activity feed */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                      {/* Active Online Users Card */}
                      <div className="glass-panel p-6 rounded-3xl border bg-card/10 space-y-4">
                        <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                          <Globe className="h-4.5 w-4.5 text-blue-500 animate-pulse" /> Sesi Aktif Online ({totalActiveUsers})
                        </h4>
                        <div className="divide-y divide-border/50 max-h-72 overflow-y-auto space-y-2">
                          {sessions.filter(s => s.status !== 'completed').length > 0 ? (
                            sessions.filter(s => s.status !== 'completed').map(s => {
                              const q = quizzes.find(quiz => quiz.id === s.quiz_id);
                              const pCount = s.participant_count ?? 0;
                              const vCount = s.total_violations ?? 0;
                              return (
                                <div key={s.id} className="flex items-center justify-between py-2 text-xs">
                                  <div className="flex items-center gap-2 text-left">
                                    <div className="relative">
                                      <div className="h-8 w-8 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center font-black text-amber-500 text-xs">
                                        Q
                                      </div>
                                      <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-card bg-green-500 animate-pulse" />
                                    </div>
                                    <div>
                                      <span className="font-bold text-foreground block line-clamp-1">{q?.title || 'Kuis Aktif'}</span>
                                      <span className="text-[10px] text-muted-foreground block">
                                        PIN: {q?.pin_code || s.pin_code || '------'} • {pCount} Peserta
                                      </span>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    {vCount > 0 && (
                                      <span className="px-1.5 py-0.5 rounded text-[8px] font-black bg-red-500/15 text-red-500 border border-red-500/30">
                                        ⚠️ {vCount}
                                      </span>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleOpenMonitoringModal(s)}
                                      className="text-[9px] text-amber-500 hover:text-amber-400 font-bold bg-amber-500/10 hover:bg-amber-500/20 px-2 py-0.5 rounded-lg border border-amber-500/20 transition"
                                    >
                                      Pantau
                                    </button>
                                  </div>
                                </div>
                              );
                            })
                          ) : userSessions.length > 0 ? (
                            userSessions.map(us => {
                              const u = profiles.find(p => p.id === us.user_id);
                              return (
                                <div key={us.id} className="flex items-center justify-between py-2 text-xs">
                                  <div className="flex items-center gap-2 text-left">
                                    <div className="relative">
                                      <LazyImage 
                                        src={u?.avatar_url || `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(u?.full_name || 'us')}`}
                                        alt="Avatar"
                                        className="h-8 w-8 rounded-lg bg-background"
                                      />
                                      <span className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-card ${us.is_online ? 'bg-green-500 animate-pulse' : 'bg-zinc-500'}`} />
                                    </div>
                                    <div>
                                      <span className="font-bold text-foreground block">{u?.full_name || 'System User'}</span>
                                      <span className="text-[10px] text-muted-foreground block">{us.user_agent || 'Unknown browser'}</span>
                                    </div>
                                  </div>
                                  <span className="text-[9px] text-muted-foreground font-semibold">
                                    {us.is_online ? 'Online' : 'Offline'}
                                  </span>
                                </div>
                              );
                            })
                          ) : (
                            <p className="text-xs italic text-muted-foreground py-6 text-center">
                              Tidak ada sesi atau pengguna aktif saat ini.
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Realtime System activity log (live audit feed) */}
                      <div className="glass-panel p-6 rounded-3xl border bg-card/10 space-y-4 lg:col-span-2">
                        <div className="flex items-center justify-between border-b border-border/50 pb-2">
                          <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                            <Activity className="h-4.5 w-4.5 text-amber-500" /> Log Aktivitas Realtime
                          </h4>
                          <span className="text-[9px] bg-primary/10 text-primary px-2 py-0.5 rounded font-black uppercase">Live Logs</span>
                        </div>
                        <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                          {logs.slice(0, 5).map(l => {
                            const u = profiles.find(p => p.id === l.user_id);
                            return (
                              <div key={l.id} className="flex flex-col sm:flex-row justify-between text-xs py-2 border-b border-dashed border-border/40 gap-1 text-left">
                                <div className="space-y-0.5">
                                  <div className="flex items-center gap-2">
                                    <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold ${
                                      l.action.includes('CHEAT') ? 'bg-red-500/10 text-red-500' :
                                      l.action.includes('LOGIN') ? 'bg-blue-500/10 text-blue-500' : 'bg-zinc-800 text-zinc-400'
                                    }`}>
                                      {l.action}
                                    </span>
                                    <span className="font-bold text-foreground">{u?.full_name || 'System / Guest'}</span>
                                  </div>
                                  <p className="text-muted-foreground text-[11px] leading-tight pr-4">{l.details}</p>
                                </div>
                                <span className="text-[9px] text-zinc-500 shrink-0 font-mono self-start sm:self-center">
                                  {new Date(l.created_at).toLocaleTimeString('id-ID')}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Alerts / Realtime notification panel */}
                    {notifications.filter(n => !n.is_read).length > 0 && (
                      <div className="glass-panel p-6 rounded-3xl border border-red-500/20 bg-red-500/5 space-y-3">
                        <h4 className="text-xs font-bold text-red-500 uppercase tracking-wider flex items-center gap-2">
                          <AlertTriangle className="h-4.5 w-4.5" /> Peringatan Keamanan Realtime
                        </h4>
                        <div className="space-y-2">
                          {notifications.filter(n => !n.is_read).map(n => (
                            <div key={n.id} className="flex items-center justify-between bg-card/60 border border-border p-3.5 rounded-2xl text-xs text-left">
                              <div>
                                <span className="font-bold text-foreground block">{n.title}</span>
                                <span className="text-muted-foreground text-[11px] block mt-0.5">{n.message}</span>
                              </div>
                              <button
                                onClick={() => clearNotification(n.id)}
                                className="px-2.5 py-1 text-[10px] font-bold rounded-xl hover:bg-accent border transition text-muted-foreground hover:text-foreground shrink-0"
                              >
                                Sembunyikan
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* ==================== TAB: KELOLA PENGGUNA ==================== */}
                {activeTab === 'users' && (
                  <div className="space-y-6">
                    {/* Filter, search, and action bar */}
                    <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
                      <div className="flex flex-col sm:flex-row gap-4 w-full md:w-auto">
                        {/* Search */}
                        <div className="glass-panel px-4 py-2.5 rounded-2xl flex items-center gap-3 shrink-0 max-w-xs border">
                          <Search className="h-4 w-4 text-muted-foreground" />
                          <input 
                            type="text" 
                            placeholder="Cari nama/email/kelas..." 
                            value={userSearch}
                            onChange={(e) => { setUserSearch(e.target.value); setUserPage(1); }}
                            className="bg-transparent text-xs outline-none border-none placeholder-muted-foreground w-44"
                          />
                        </div>
                        {/* Role filter */}
                        <select
                          value={userRoleFilter}
                          onChange={(e) => { setUserRoleFilter(e.target.value as any); setUserPage(1); }}
                          className="glass-panel px-4 py-2.5 rounded-2xl border text-xs text-foreground outline-none bg-card"
                        >
                          <option value="all">Semua Peran (Role)</option>
                          <option value="admin">Admin</option>
                          <option value="teacher">Guru</option>
                          <option value="student">Murid</option>
                        </select>
                      </div>

                      {/* Action buttons: Reset Requests + Import Excel + Add user */}
                      <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto justify-end">
                        {!isMock && (
                          <button
                            type="button"
                            data-testid="btn-password-reset-requests"
                            onClick={() => {
                              setLastApprovedCode(null);
                              void loadPasswordResetRequests();
                              setShowPasswordResetsModal(true);
                            }}
                            className="flex items-center gap-2 rounded-2xl bg-card border border-border hover:bg-muted text-foreground font-bold text-xs px-4 py-3 shadow-sm active:scale-95 transition"
                          >
                            <Key className="h-4 w-4 text-primary" />
                            <span>Permintaan Reset</span>
                            {passwordResetRequests.filter(r => r.status === 'pending').length > 0 && (
                              <span
                                data-testid="badge-pending-resets"
                                className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-red-600 text-white"
                              >
                                {passwordResetRequests.filter(r => r.status === 'pending').length}
                              </span>
                            )}
                          </button>
                        )}
                        {!isMock && (
                          <button
                            type="button"
                            data-testid="btn-import-excel"
                            onClick={() => setShowImportUsersModal(true)}
                            className="flex items-center gap-2 rounded-2xl bg-emerald-600 text-white font-black text-xs px-4 py-3 hover:bg-emerald-700 shadow shadow-emerald-600/15 active:scale-95 transition"
                          >
                            <FileSpreadsheet className="h-4.5 w-4.5" />
                            Import Excel
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setSelectedUser(null);
                            setUserForm({
                              fullName: '',
                              email: '',
                              username: '',
                              password: '',
                              role: 'student',
                              status: 'active',
                              avatarUrl: ''
                            });
                            setShowAddUserModal(true);
                          }}
                          className="flex items-center gap-2 rounded-2xl bg-amber-500 text-yellow-950 font-black text-xs px-5 py-3 hover:bg-amber-600 shadow shadow-amber-500/10 active:scale-95 transition"
                        >
                          <Plus className="h-4.5 w-4.5" />
                          Tambah Pengguna
                        </button>
                      </div>
                    </div>

                    {/* Data Table modern */}
                    <div className="glass-panel rounded-3xl overflow-hidden border">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-muted/40 border-b border-border text-xs text-muted-foreground uppercase font-bold">
                              <th className="px-6 py-4">Pengguna</th>
                              <th className="px-6 py-4">Username & Email</th>
                              <th className="px-6 py-4">Peran (Role)</th>
                              <th className="px-6 py-4">Status Akun</th>
                              <th className="px-6 py-4 text-right">Kelola</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border text-sm">
                            {paginatedUsers.map((u) => (
                              <tr key={u.id} className="hover:bg-muted/10 transition">
                                <td className="px-6 py-4">
                                  <div className="flex items-center gap-3 text-left">
                                    <LazyImage 
                                      src={u.avatar_url || `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(u.full_name)}`}
                                      alt={u.full_name}
                                      className="h-10 w-10 rounded-full border bg-background"
                                    />
                                    <div>
                                      <span className="font-bold text-foreground block">{u.full_name}</span>
                                      <span className="text-[10px] text-muted-foreground block">ID: {u.id.slice(0, 8)}...</span>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-6 py-4 text-left">
                                  <span className="font-semibold text-xs text-foreground block">{u.username || '@' + u.full_name.toLowerCase().replace(/\s+/g, '')}</span>
                                  <span className="text-[11px] text-muted-foreground block">{u.email || (u.username ? u.username + '@sinesa.com' : 'user@sinesa.com')}</span>
                                </td>
                                <td className="px-6 py-4 text-left">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                                      u.role === 'admin' ? 'bg-red-500/10 border-red-500/20 text-red-500' :
                                      u.role === 'teacher' ? 'bg-blue-500/10 border-blue-500/20 text-blue-500' :
                                      'bg-yellow-500/10 border-yellow-500/20 text-yellow-500'
                                    }`}>
                                      {u.role}
                                    </span>
                                    {u.class_name && (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-primary/10 text-primary border border-primary/20">
                                        Kelas {u.class_name}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-6 py-4 text-left">
                                  <button
                                    onClick={() => toggleUserStatus(u)}
                                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition ${
                                      u.status !== 'inactive' 
                                        ? 'bg-green-500/10 border-green-500/20 text-green-500 hover:bg-red-500/10 hover:text-red-500 hover:border-red-500/20' 
                                        : 'bg-red-500/10 border-red-500/20 text-red-500 hover:bg-green-500/10 hover:text-green-500 hover:border-green-500/20'
                                    }`}
                                    title={u.status !== 'inactive' ? 'Nonaktifkan Akun' : 'Aktifkan Akun'}
                                  >
                                    {u.status !== 'inactive' ? 'Aktif' : 'Nonaktif'}
                                  </button>
                                </td>
                                <td className="px-6 py-4 text-right">
                                  <div className="flex justify-end gap-1">
                                    <button
                                      onClick={() => {
                                        setSelectedUser(u);
                                        setUserForm({
                                          fullName: u.full_name,
                                          email: u.email || (u.username ? u.username + '@sinesa.com' : ''),
                                          username: u.username || '',
                                          password: '',
                                          role: u.role,
                                          status: u.status || 'active',
                                          avatarUrl: u.avatar_url || ''
                                        });
                                        setShowEditUserModal(true);
                                      }}
                                      className="p-2 rounded-xl text-primary hover:bg-primary/10 border border-transparent transition"
                                      title="Edit Pengguna"
                                    >
                                      <Edit className="h-4 w-4" />
                                    </button>
                                    <button
                                      onClick={() => {
                                        setSelectedUser(u);
                                        setResetPasswordValue('');
                                        setShowResetPasswordModal(true);
                                      }}
                                      className="p-2 rounded-xl text-yellow-500 hover:bg-yellow-500/10 border border-transparent transition"
                                      title="Reset Password"
                                    >
                                      <Key className="h-4 w-4" />
                                    </button>
                                    <button
                                      onClick={() => handleDeleteUser(u.id, u.full_name)}
                                      className="p-2 rounded-xl text-destructive hover:bg-destructive/10 border border-transparent transition"
                                      title="Hapus Pengguna"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Pagination Controls */}
                      {totalUserPages > 1 && (
                        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-5 border-t border-border/50">
                          <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider">
                            Menampilkan <span className="text-foreground">{(userPage - 1) * usersPerPage + 1}</span> - <span className="text-foreground">{Math.min(userPage * usersPerPage, filteredUsers.length)}</span> dari <span className="text-foreground">{filteredUsers.length}</span> pengguna
                          </span>
                          
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => setUserPage(prev => Math.max(1, prev - 1))}
                              disabled={userPage === 1}
                              className="p-2 rounded-xl bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-40 disabled:cursor-not-allowed transition"
                            >
                              <ChevronLeft className="h-4 w-4" />
                            </button>
                            {[...Array(totalUserPages)].map((_, i) => (
                              <button
                                key={i}
                                onClick={() => setUserPage(i + 1)}
                                className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-bold transition border ${
                                  userPage === i + 1 
                                    ? 'bg-amber-500 border-amber-500 text-yellow-950 font-black shadow-lg shadow-amber-500/15' 
                                    : 'bg-card border-border text-muted-foreground hover:text-foreground hover:bg-accent'
                                }`}
                              >
                                {i + 1}
                              </button>
                            ))}
                            <button
                              onClick={() => setUserPage(prev => Math.min(totalUserPages, prev + 1))}
                              disabled={userPage === totalUserPages}
                              className="p-2 rounded-xl bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-40 disabled:cursor-not-allowed transition"
                            >
                              <ChevronRight className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* ==================== TAB: KELOLA KUIS ==================== */}
                {activeTab === 'quizzes' && (
                  <div className="space-y-8">
                    {/* Search and Header */}
                    <div className="flex items-center justify-between gap-4">
                      <div className="glass-panel px-4 py-2.5 rounded-2xl flex items-center gap-3 shrink-0 max-w-xs border">
                        <Search className="h-4 w-4 text-muted-foreground" />
                        <input 
                          type="text" 
                          placeholder="Cari kuis / guru..." 
                          value={quizSearch}
                          onChange={(e) => { setQuizSearch(e.target.value); setQuizPage(1); }}
                          className="bg-transparent text-xs outline-none border-none placeholder-muted-foreground w-40"
                        />
                      </div>
                    </div>

                    {/* Quizzes Table List */}
                    <div className="glass-panel rounded-3xl overflow-hidden border">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-muted/40 border-b border-border text-xs text-muted-foreground uppercase font-bold">
                              <th className="px-6 py-4">Judul Kuis</th>
                              <th className="px-6 py-4">Guru Pembuat</th>
                              <th className="px-6 py-4">Kode PIN</th>
                              <th className="px-6 py-4">Tanggal Dibuat</th>
                              <th className="px-6 py-4">Status</th>
                              <th className="px-6 py-4 text-right">Kelola</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border text-sm">
                            {paginatedQuizzes.map(q => {
                              const t = profiles.find(p => p.id === q.teacher_id);
                              return (
                                <tr key={q.id} className="hover:bg-muted/10 transition">
                                  <td className="px-6 py-4 text-left">
                                    <span className="font-bold text-foreground block line-clamp-1">{q.title}</span>
                                    {(q.subject || q.target_class) && (
                                      <span className="text-[10px] text-primary font-semibold block truncate max-w-xs">
                                        {[q.subject, q.target_class].filter(Boolean).join(' • ')}
                                      </span>
                                    )}
                                    <span className="text-[10px] text-muted-foreground block truncate max-w-xs">{q.description || 'Tanpa deskripsi'}</span>
                                  </td>
                                  <td className="px-6 py-4 text-left font-semibold text-xs">
                                    {t?.full_name || 'Guru Terhapus'}
                                  </td>
                                  <td className="px-6 py-4 text-left font-mono font-bold text-xs tracking-wider text-primary">
                                    {q.pin_code}
                                  </td>
                                  <td className="px-6 py-4 text-left text-xs text-muted-foreground">
                                    {new Date(q.created_at).toLocaleDateString('id-ID')}
                                  </td>
                                  <td className="px-6 py-4 text-left">
                                    <button
                                      onClick={() => toggleQuizStatus(q)}
                                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition ${
                                        q.status !== 'inactive' 
                                          ? 'bg-green-500/10 border-green-500/20 text-green-500 hover:bg-red-500/10 hover:text-red-500 hover:border-red-500/20' 
                                          : 'bg-red-500/10 border-red-500/20 text-red-500 hover:bg-green-500/10 hover:text-green-500 hover:border-green-500/20'
                                      }`}
                                      title={q.status !== 'inactive' ? 'Nonaktifkan Kuis' : 'Aktifkan Kuis'}
                                    >
                                      {q.status !== 'inactive' ? 'Aktif' : 'Nonaktif'}
                                    </button>
                                  </td>
                                  <td className="px-6 py-4 text-right">
                                    <button
                                      onClick={() => handleDeleteQuiz(q)}
                                      className="p-2 rounded-xl text-destructive hover:bg-destructive/10 border border-transparent transition"
                                      title="Hapus Kuis"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Pagination Controls */}
                      {totalQuizPages > 1 && (
                        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-5 border-t border-border/50">
                          <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider">
                            Menampilkan <span className="text-foreground">{(quizPage - 1) * quizzesPerPage + 1}</span> - <span className="text-foreground">{Math.min(quizPage * quizzesPerPage, filteredQuizzes.length)}</span> dari <span className="text-foreground">{filteredQuizzes.length}</span> kuis
                          </span>
                          
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => setQuizPage(prev => Math.max(1, prev - 1))}
                              disabled={quizPage === 1}
                              className="p-2 rounded-xl bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-40 disabled:cursor-not-allowed transition"
                            >
                              <ChevronLeft className="h-4 w-4" />
                            </button>
                            {[...Array(totalQuizPages)].map((_, i) => (
                              <button
                                key={i}
                                onClick={() => setQuizPage(i + 1)}
                                className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-bold transition border ${
                                  quizPage === i + 1 
                                    ? 'bg-amber-500 border-amber-500 text-yellow-950 font-black shadow-lg shadow-amber-500/15' 
                                    : 'bg-card border-border text-muted-foreground hover:text-foreground hover:bg-accent'
                                }`}
                              >
                                {i + 1}
                              </button>
                            ))}
                            <button
                              onClick={() => setQuizPage(prev => Math.min(totalQuizPages, prev + 1))}
                              disabled={quizPage === totalQuizPages}
                              className="p-2 rounded-xl bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-40 disabled:cursor-not-allowed transition"
                            >
                              <ChevronRight className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Monitoring Sesi Kuis Realtime */}
                    <div className="space-y-4">
                      <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2 border-b border-border/50 pb-2 text-left">
                        <Activity className="h-4.5 w-4.5 text-amber-500" /> Monitoring Sesi Kuis Aktif ({sessions.filter(s => s.status !== 'completed').length})
                      </h3>
                      
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {sessions.filter(s => s.status !== 'completed').length === 0 ? (
                          <p className="text-xs italic text-muted-foreground col-span-full border border-dashed rounded-3xl p-8 text-center bg-card/10">
                            Tidak ada sesi kuis yang sedang berlangsung saat ini.
                          </p>
                        ) : (
                          sessions.filter(s => s.status !== 'completed').map(s => {
                            const q = quizzes.find(quiz => quiz.id === s.quiz_id);
                            const host = profiles.find(p => p.id === s.host_id);
                            const partCount = s.participant_count ?? 0;
                            const violCount = s.total_violations ?? 0;

                            return (
                              <div 
                                key={s.id} 
                                data-testid={`session-card-${s.id}`} 
                                className="glass-panel p-5 rounded-3xl border bg-card/25 text-left flex flex-col justify-between space-y-4 shadow hover:border-amber-500/20 transition"
                              >
                                <div className="space-y-2">
                                  <div className="flex items-center justify-between">
                                    <span 
                                      data-testid={`session-status-${s.id}`}
                                      className={`px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-wider ${
                                        s.status === 'active' ? 'bg-green-500/10 text-green-500' : 'bg-blue-500/10 text-blue-500'
                                      }`}
                                    >
                                      {s.status === 'active' ? '🔴 Sesi Aktif' : '🔵 Menunggu di Lobby'}
                                    </span>
                                    <span className="font-mono text-xs font-bold text-muted-foreground">
                                      PIN: {q?.pin_code || s.pin_code || '------'}
                                    </span>
                                  </div>
                                  
                                  <h4 className="font-extrabold text-sm text-foreground line-clamp-1">{q?.title || 'Kuis Tanpa Judul'}</h4>
                                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                                    <span className="font-semibold">Host: {host?.full_name || 'Host'}</span>
                                    <span data-testid={`session-connection-status-${s.id}`} className="flex items-center gap-1 text-[10px] font-bold text-emerald-500">
                                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                      ONLINE
                                    </span>
                                  </div>

                                  {/* Participant and Violation Telemetry Counters */}
                                  <div className="grid grid-cols-2 gap-2 pt-1">
                                    <div className="p-2.5 rounded-2xl bg-card/40 border border-border/50">
                                      <span className="text-[9px] uppercase font-bold text-muted-foreground block">Jumlah Peserta</span>
                                      <span data-testid={`session-participants-count-${s.id}`} className="text-sm font-black text-foreground">
                                        {partCount} Peserta
                                      </span>
                                    </div>
                                    <div className={`p-2.5 rounded-2xl border ${
                                      violCount > 0 ? 'bg-red-500/10 border-red-500/30 text-red-500' : 'bg-card/40 border-border/50 text-muted-foreground'
                                    }`}>
                                      <span className="text-[9px] uppercase font-bold block">Pelanggaran</span>
                                      <span data-testid={`session-violations-count-${s.id}`} className={`text-sm font-black ${violCount > 0 ? 'text-red-500 font-extrabold' : 'text-foreground'}`}>
                                        {violCount > 0 ? `⚠️ ${violCount} Pelanggaran` : '0 Pelanggaran'}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <div className="border-t border-border/50 pt-3 flex items-center justify-between text-[10px] text-muted-foreground">
                                  <span className="font-bold uppercase tracking-wider">Soal Ke: {s.current_question_index + 1}</span>
                                  <button
                                    type="button"
                                    data-testid={`btn-monitor-session-${s.id}`}
                                    onClick={() => handleOpenMonitoringModal(s)}
                                    className="px-3 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-500 border border-amber-500/30 font-bold transition flex items-center gap-1 active:scale-95"
                                  >
                                    <Activity className="h-3.5 w-3.5" /> Pantau Sesi
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* ==================== TAB: LOG AKTIVITAS ==================== */}
                {activeTab === 'logs' && (
                  <div className="space-y-6">
                    {/* Action panel bar */}
                    <div className="flex flex-col sm:flex-row gap-4 items-center justify-between">
                      <div className="flex flex-wrap gap-4 w-full sm:w-auto">
                        {/* Search */}
                        <div className="glass-panel px-4 py-2.5 rounded-2xl flex items-center gap-3 shrink-0 max-w-xs border">
                          <Search className="h-4 w-4 text-muted-foreground" />
                          <input 
                            type="text" 
                            placeholder="Cari log..." 
                            value={logSearch}
                            onChange={(e) => { setLogSearch(e.target.value); setLogPage(1); }}
                            className="bg-transparent text-xs outline-none border-none placeholder-muted-foreground w-40"
                          />
                        </div>
                        {/* Type filter */}
                        <select
                          value={logFilter}
                          onChange={(e) => { setLogFilter(e.target.value); setLogPage(1); }}
                          className="glass-panel px-4 py-2.5 rounded-2xl border text-xs text-foreground outline-none bg-card"
                        >
                          <option value="all">Semua Tipe Aktivitas</option>
                          <option value="login">Masuk (Login)</option>
                          <option value="logout">Keluar (Logout)</option>
                          <option value="quiz">Kelola Kuis</option>
                          <option value="admin">Aktivitas Admin</option>
                          <option value="cheat">Kecurangan (Cheat)</option>
                        </select>
                      </div>

                      {/* Export CSV button */}
                      <button
                        onClick={handleExportCSV}
                        className="flex items-center gap-2 rounded-2xl border border-border bg-card hover:bg-accent text-foreground text-xs font-bold px-5 py-3 active:scale-95 transition"
                      >
                        <Download className="h-4.5 w-4.5" />
                        Ekspor Log (.CSV)
                      </button>
                    </div>

                    {/* Table modern audit log */}
                    <div className="glass-panel rounded-3xl overflow-hidden border">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-muted/40 border-b border-border text-xs text-muted-foreground uppercase font-bold">
                              <th className="px-6 py-4">Waktu Kejadian</th>
                              <th className="px-6 py-4">Pengguna</th>
                              <th className="px-6 py-4">Jenis Aksi</th>
                              <th className="px-6 py-4">Detail Aktivitas</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border text-sm">
                            {paginatedLogs.map(l => {
                              const u = profiles.find(p => p.id === l.user_id);
                              return (
                                <tr key={l.id} className="hover:bg-muted/10 transition">
                                  <td className="px-6 py-4 text-xs font-mono text-muted-foreground text-left">
                                    {new Date(l.created_at).toLocaleString('id-ID')}
                                  </td>
                                  <td className="px-6 py-4 text-left font-semibold text-xs">
                                    {u?.full_name || 'SYSTEM / GUEST'}
                                    <span className="text-[10px] text-muted-foreground block uppercase font-mono mt-0.5">{u?.role || 'SYSTEM'}</span>
                                  </td>
                                  <td className="px-6 py-4 text-left">
                                    <span className={`px-2 py-0.5 rounded text-[9px] font-bold ${
                                      l.action.includes('CHEAT') ? 'bg-red-500/10 text-red-500 border border-red-500/20' :
                                      l.action.includes('LOGIN') ? 'bg-blue-500/10 text-blue-500 border border-blue-500/20' :
                                      l.action.includes('DELETE') ? 'bg-red-500/10 text-red-500 border border-red-500/20' :
                                      'bg-zinc-800 text-zinc-400 border border-zinc-700/50'
                                    }`}>
                                      {l.action}
                                    </span>
                                  </td>
                                  <td className="px-6 py-4 text-left text-xs text-muted-foreground leading-relaxed pr-8">
                                    {l.details}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Pagination Controls */}
                      {totalLogPages > 1 && (
                        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-5 border-t border-border/50">
                          <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider">
                            Menampilkan <span className="text-foreground">{(logPage - 1) * logsPerPage + 1}</span> - <span className="text-foreground">{Math.min(logPage * logsPerPage, filteredLogs.length)}</span> dari <span className="text-foreground">{filteredLogs.length}</span> log
                          </span>
                          
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => setLogPage(prev => Math.max(1, prev - 1))}
                              disabled={logPage === 1}
                              className="p-2 rounded-xl bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-40 disabled:cursor-not-allowed transition"
                            >
                              <ChevronLeft className="h-4 w-4" />
                            </button>
                            {[...Array(totalLogPages)].map((_, i) => (
                              <button
                                key={i}
                                onClick={() => setLogPage(i + 1)}
                                className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-bold transition border ${
                                  logPage === i + 1 
                                    ? 'bg-amber-500 border-amber-500 text-yellow-950 font-black shadow-lg shadow-amber-500/15' 
                                    : 'bg-card border-border text-muted-foreground hover:text-foreground hover:bg-accent'
                                }`}
                              >
                                {i + 1}
                              </button>
                            ))}
                            <button
                              onClick={() => setLogPage(prev => Math.min(totalLogPages, prev + 1))}
                              disabled={logPage === totalLogPages}
                              className="p-2 rounded-xl bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-40 disabled:cursor-not-allowed transition"
                            >
                              <ChevronRight className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* ==================== TAB: PENGATURAN SISTEM ==================== */}
                {activeTab === 'settings' && (
                  <form onSubmit={handleSaveSettings} className="space-y-8 max-w-2xl text-left">
                    {/* 1. School Settings */}
                    <div className="glass-panel p-6 rounded-3xl border bg-card/10 space-y-6">
                      <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider border-b border-border/50 pb-2">
                        Pengaturan Identitas Sekolah (School Settings)
                      </h3>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                        <div>
                          <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">Nama Sekolah</label>
                          <input 
                            data-testid="input-school-name"
                            type="text"
                            value={settings.school_name || ''}
                            onChange={(e) => setSettings({ ...settings, school_name: e.target.value })}
                            placeholder="Contoh: SDN 012 Babakan Ciparay"
                            className="w-full rounded-2xl border border-border bg-background/50 px-4 py-3 text-sm font-semibold outline-none focus:border-primary text-foreground"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">NPSN (Nomor Pokok Sekolah)</label>
                          <input 
                            data-testid="input-school-npsn"
                            type="text"
                            value={settings.school_npsn || ''}
                            onChange={(e) => setSettings({ ...settings, school_npsn: e.target.value })}
                            placeholder="Contoh: 20219584"
                            className="w-full rounded-2xl border border-border bg-background/50 px-4 py-3 text-sm font-semibold outline-none focus:border-primary text-foreground"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">Alamat Sekolah</label>
                        <input 
                          data-testid="input-school-address"
                          type="text"
                          value={settings.school_address || ''}
                          onChange={(e) => setSettings({ ...settings, school_address: e.target.value })}
                          placeholder="Contoh: Jl. Babakan Ciparay No. 12, Kota Bandung"
                          className="w-full rounded-2xl border border-border bg-background/50 px-4 py-3 text-sm font-semibold outline-none focus:border-primary text-foreground"
                        />
                      </div>
                    </div>

                    {/* 2. Registration & Access Settings */}
                    <div className="glass-panel p-6 rounded-3xl border bg-card/10 space-y-6">
                      <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider border-b border-border/50 pb-2">
                        Pengaturan Pendaftaran & Akses (Registration Settings)
                      </h3>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                        <div>
                          <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-2">Pendaftaran Mandiri Siswa</label>
                          <div className="flex gap-3">
                            <button
                              type="button"
                              data-testid="btn-registration-enable"
                              onClick={() => setSettings({ ...settings, registration_enabled: 'true', allow_registration: 'true', allow_student_registration: 'true' })}
                              className={`flex-1 py-2.5 rounded-2xl border text-xs font-bold transition ${
                                settings.registration_enabled === 'true' 
                                  ? 'border-primary bg-primary/10 text-primary' 
                                  : 'border-border bg-background text-muted-foreground hover:bg-muted'
                              }`}
                            >
                              Terbuka
                            </button>
                            <button
                              type="button"
                              data-testid="btn-registration-disable"
                              onClick={() => setSettings({ ...settings, registration_enabled: 'false', allow_registration: 'false', allow_student_registration: 'false' })}
                              className={`flex-1 py-2.5 rounded-2xl border text-xs font-bold transition ${
                                settings.registration_enabled === 'false' 
                                  ? 'border-red-500/50 bg-red-500/10 text-red-500' 
                                  : 'border-border bg-background text-muted-foreground hover:bg-muted'
                              }`}
                            >
                              Ditutup
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-2">Peserta Tamu / Mode Tamu</label>
                          <div className="flex gap-3">
                            <button
                              type="button"
                              data-testid="btn-guest-enable"
                              onClick={() => setSettings({ ...settings, allow_guest_participants: 'true' })}
                              className={`flex-1 py-2.5 rounded-2xl border text-xs font-bold transition ${
                                settings.allow_guest_participants === 'true' 
                                  ? 'border-primary bg-primary/10 text-primary' 
                                  : 'border-border bg-background text-muted-foreground hover:bg-muted'
                              }`}
                            >
                              Diizinkan
                            </button>
                            <button
                              type="button"
                              data-testid="btn-guest-disable"
                              onClick={() => setSettings({ ...settings, allow_guest_participants: 'false' })}
                              className={`flex-1 py-2.5 rounded-2xl border text-xs font-bold transition ${
                                settings.allow_guest_participants === 'false' 
                                  ? 'border-red-500/50 bg-red-500/10 text-red-500' 
                                  : 'border-border bg-background text-muted-foreground hover:bg-muted'
                              }`}
                            >
                              Dilarang
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 3. Appearance & Application Settings */}
                    <div className="glass-panel p-6 rounded-3xl border bg-card/10 space-y-6">
                      <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider border-b border-border/50 pb-2">
                        Pengaturan Tampilan & Aplikasi
                      </h3>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                        <div>
                          <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">Nama Aplikasi</label>
                          <input 
                            data-testid="input-app-name"
                            type="text"
                            value={settings.app_name || ''}
                            onChange={(e) => setSettings({ ...settings, app_name: e.target.value })}
                            className="w-full rounded-2xl border border-border bg-background/50 px-4 py-3 text-sm font-semibold outline-none focus:border-primary text-foreground"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">Logo URL</label>
                          <div className="flex gap-2 items-center">
                            <div className="h-11 w-11 rounded-xl bg-white border border-border/60 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                              <img 
                                src={settings.app_logo || '/logo-sdn012.png'} 
                                alt="Logo Preview"
                                className="h-9 w-9 object-contain"
                                onError={(e) => {
                                  (e.target as HTMLImageElement).src = '/logo-sdn012.png';
                                }}
                              />
                            </div>
                            <input 
                              data-testid="input-app-logo"
                              type="text"
                              value={settings.app_logo || ''}
                              onChange={(e) => setSettings({ ...settings, app_logo: e.target.value })}
                              placeholder="/logo-sdn012.png atau URL eksternal"
                              className="w-full rounded-2xl border border-border bg-background/50 px-4 py-3 text-sm font-semibold outline-none focus:border-primary text-foreground"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                        <div>
                          <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">Warna Tema Utama</label>
                          <select
                            data-testid="select-theme-color"
                            value={settings.theme_color || 'blue'}
                            onChange={(e) => setSettings({ ...settings, theme_color: e.target.value })}
                            className="w-full rounded-2xl border border-border bg-background/50 px-4 py-3 text-sm font-semibold outline-none focus:border-primary text-foreground"
                          >
                            <option value="blue">Biru Premium</option>
                            <option value="yellow">Kuning Neon</option>
                            <option value="emerald">Hijau Emerald</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    {/* Default Kuis settings */}
                    <div className="glass-panel p-6 rounded-3xl border bg-card/10 space-y-6">
                      <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider border-b border-border/50 pb-2">
                        Pengaturan Bawaan Kuis Baru (Default Quiz Config)
                      </h3>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                        <div>
                          <label className="text-[10px] font-bold text-muted-foreground uppercase block mb-2">Anti Cheat Default</label>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setSettings({ ...settings, default_anti_cheat_enabled: 'true' })}
                              className={`flex-1 py-2 rounded-xl border text-[10px] font-bold transition ${
                                settings.default_anti_cheat_enabled === 'true' ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-background text-muted-foreground'
                              }`}
                            >
                              Aktif
                            </button>
                            <button
                              type="button"
                              onClick={() => setSettings({ ...settings, default_anti_cheat_enabled: 'false' })}
                              className={`flex-1 py-2 rounded-xl border text-[10px] font-bold transition ${
                                settings.default_anti_cheat_enabled === 'false' ? 'border-red-500/50 bg-red-500/10 text-red-500' : 'border-border bg-background text-muted-foreground'
                              }`}
                            >
                              Mati
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="text-[10px] font-bold text-muted-foreground uppercase block mb-2">Leaderboard Default</label>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setSettings({ ...settings, default_leaderboard_enabled: 'true' })}
                              className={`flex-1 py-2 rounded-xl border text-[10px] font-bold transition ${
                                settings.default_leaderboard_enabled === 'true' ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-background text-muted-foreground'
                              }`}
                            >
                              Aktif
                            </button>
                            <button
                              type="button"
                              onClick={() => setSettings({ ...settings, default_leaderboard_enabled: 'false' })}
                              className={`flex-1 py-2 rounded-xl border text-[10px] font-bold transition ${
                                settings.default_leaderboard_enabled === 'false' ? 'border-red-500/50 bg-red-500/10 text-red-500' : 'border-border bg-background text-muted-foreground'
                              }`}
                            >
                              Mati
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="text-[10px] font-bold text-muted-foreground uppercase block mb-2">Tampil Hasil Default</label>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setSettings({ ...settings, default_show_final_result: 'true' })}
                              className={`flex-1 py-2 rounded-xl border text-[10px] font-bold transition ${
                                settings.default_show_final_result === 'true' ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-background text-muted-foreground'
                              }`}
                            >
                              Aktif
                            </button>
                            <button
                              type="button"
                              onClick={() => setSettings({ ...settings, default_show_final_result: 'false' })}
                              className={`flex-1 py-2 rounded-xl border text-[10px] font-bold transition ${
                                settings.default_show_final_result === 'false' ? 'border-red-500/50 bg-red-500/10 text-red-500' : 'border-border bg-background text-muted-foreground'
                              }`}
                            >
                              Mati
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    <button
                      data-testid="btn-save-settings"
                      type="submit"
                      className="rounded-2xl bg-amber-500 hover:bg-amber-600 text-yellow-950 font-black text-xs px-6 py-4 shadow-lg shadow-amber-500/25 transition active:scale-95"
                    >
                      Simpan Konfigurasi Sistem
                    </button>
                  </form>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      {/* 3. MODALS POPUP / CONFIRMATION FORMS */}
      {/* Add / Edit User Modal */}
      {(showAddUserModal || showEditUserModal) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto">
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="glass-panel w-full max-w-md rounded-3xl shadow-2xl border-border bg-background overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-border p-5 bg-card/50">
              <h3 className="text-sm font-black text-foreground">
                {showAddUserModal ? 'Tambah Pengguna Baru' : 'Sunting Pengguna'}
              </h3>
              <button
                onClick={() => { setShowAddUserModal(false); setShowEditUserModal(false); }}
                className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground transition"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="p-5 space-y-4 text-left">
              {/* Avatar Upload */}
              <div className="flex items-center gap-4 p-3 rounded-2xl border bg-muted/20">
                <div className="relative h-14 w-14 rounded-full border overflow-hidden shrink-0 bg-background flex items-center justify-center">
                  {userForm.avatarUrl ? (
                    <LazyImage src={userForm.avatarUrl} alt="Avatar" className="h-full w-full object-cover" />
                  ) : (
                    <LazyImage src={`https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(userForm.fullName || 'User')}`} alt="Avatar placeholder" className="h-full w-full object-cover" />
                  )}
                </div>
                <div className="flex-1 space-y-1.5">
                  <span className="text-[9px] font-bold text-muted-foreground uppercase block">Foto Profil (Opsional)</span>
                  {avatarUploading ? (
                    <div className="w-full">
                      <span className="text-[10px] text-primary font-bold block mb-1">Mengunggah... {avatarProgress}%</span>
                      <div className="w-full bg-muted rounded-full h-1 overflow-hidden">
                        <div className="bg-primary h-full transition-all duration-150" style={{ width: `${avatarProgress}%` }} />
                      </div>
                    </div>
                  ) : (
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed hover:bg-muted cursor-pointer text-[10px] font-semibold text-muted-foreground hover:text-foreground transition select-none">
                      <UploadCloud className="h-3.5 w-3.5" />
                      Pilih Foto Profil
                      <input 
                        type="file" 
                        accept="image/*"
                        onChange={handleAvatarUpload}
                        className="hidden"
                      />
                    </label>
                  )}
                  <p className="text-[9px] text-muted-foreground font-semibold">Maksimal 2 MB (PNG, JPG, WEBP)</p>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">Nama Lengkap</label>
                <input 
                  type="text" 
                  value={userForm.fullName}
                  onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })}
                  placeholder="Budi Santoso"
                  className="w-full rounded-2xl border border-border bg-background/50 px-4 py-2.5 text-xs outline-none focus:border-primary"
                  required
                />
              </div>

              <div>
                <label className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">Username</label>
                <input 
                  type="text" 
                  value={userForm.username}
                  onChange={(e) => setUserForm({ ...userForm, username: e.target.value.trim().toLowerCase().replace(/\s+/g, '_') })}
                  placeholder="budi_s"
                  className="w-full rounded-2xl border border-border bg-background/50 px-4 py-2.5 text-xs outline-none focus:border-primary"
                  required
                />
              </div>

              <div>
                <label className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">Email</label>
                <input 
                  type="email" 
                  value={userForm.email}
                  onChange={(e) => setUserForm({ ...userForm, email: e.target.value.trim() })}
                  placeholder="budi@school.sch.id"
                  className="w-full rounded-2xl border border-border bg-background/50 px-4 py-2.5 text-xs outline-none focus:border-primary"
                  required
                />
              </div>

              {showAddUserModal && (
                <>
                  <div>
                    <label className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">Kata Sandi (Password)</label>
                    <div className="relative">
                      <input 
                        type={showPasswordText ? 'text' : 'password'}
                        value={userForm.password}
                        onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                        placeholder="Minimal 6 karakter"
                        className="w-full rounded-2xl border border-border bg-background/50 pl-4 pr-10 py-2.5 text-xs outline-none focus:border-primary"
                        required
                        minLength={6}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPasswordText(!showPasswordText)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition"
                      >
                        {showPasswordText ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">Peran (Role)</label>
                  <select
                    value={userForm.role}
                    onChange={(e) => setUserForm({ ...userForm, role: e.target.value as UserRole })}
                    className="w-full rounded-2xl border border-border bg-background/50 px-3 py-2 text-xs outline-none focus:border-primary"
                  >
                    <option value="student">Murid</option>
                    <option value="teacher">Guru</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">Status Akun</label>
                  <select
                    value={userForm.status}
                    onChange={(e) => setUserForm({ ...userForm, status: e.target.value as any })}
                    className="w-full rounded-2xl border border-border bg-background/50 px-3 py-2 text-xs outline-none focus:border-primary"
                  >
                    <option value="active">Aktif</option>
                    <option value="inactive">Nonaktif</option>
                  </select>
                </div>
              </div>

              <div className="flex gap-3 pt-2.5">
                <button
                  type="button"
                  onClick={() => { setShowAddUserModal(false); setShowEditUserModal(false); }}
                  className="flex-1 py-3 rounded-2xl border border-border bg-card hover:bg-accent text-xs font-semibold transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 text-yellow-950 font-black text-xs shadow-lg shadow-amber-500/15 transition"
                >
                  Simpan Pengguna
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* Reset Password Modal */}
      {showResetPasswordModal && selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="glass-panel w-full max-w-sm rounded-3xl shadow-2xl border-border bg-background overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-border p-5 bg-card/50">
              <h3 className="text-sm font-black text-foreground">Reset Password Pengguna</h3>
              <button
                onClick={() => setShowResetPasswordModal(false)}
                className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground transition"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            <form onSubmit={handleResetPassword} className="p-5 space-y-4 text-left">
              <div className="bg-amber-500/10 border border-amber-500/20 p-3 rounded-2xl text-[11px] text-amber-600 dark:text-amber-400">
                Mereset sandi untuk: <span className="font-bold">{selectedUser.full_name}</span>.
              </div>

              <div>
                <label className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">Password Baru</label>
                <div className="relative">
                  <input 
                    type={showPasswordText ? 'text' : 'password'}
                    value={resetPasswordValue}
                    onChange={(e) => setResetPasswordValue(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full rounded-2xl border border-border bg-background/50 pl-4 pr-10 py-2.5 text-xs outline-none focus:border-primary"
                    required
                    minLength={6}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasswordText(!showPasswordText)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition"
                  >
                    {showPasswordText ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowResetPasswordModal(false)}
                  className="flex-1 py-3 rounded-2xl border border-border bg-card hover:bg-accent text-xs font-semibold transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 text-yellow-950 font-black text-xs shadow transition"
                >
                  Ganti Password
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* Session Realtime Monitoring Modal */}
      {monitoringSessionId && (
        <div 
          data-testid="admin-session-monitoring-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm overflow-y-auto"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="glass-panel w-full max-w-4xl max-h-[92vh] flex flex-col rounded-3xl shadow-2xl border-border bg-background overflow-hidden my-auto"
          >
            {/* Header & Content */}
            {(() => {
              const currentSess = monitoringSession || sessions.find(s => s.id === monitoringSessionId);
              const q = quizzes.find(quiz => quiz.id === currentSess?.quiz_id);
              const host = profiles.find(p => p.id === currentSess?.host_id);
              const participants = currentSess?.participants || [];
              const participantCount = currentSess?.participant_count ?? participants.length;
              const totalViolations = currentSess?.total_violations ?? participants.reduce((sum, p) => sum + (p.violation_count || 0), 0);

              // Extract & merge violations
              const rawViolations = currentSess?.violations || [];
              const participantViolations = participants
                .filter(p => (p.violation_count || 0) > 0)
                .map(p => ({
                  id: `pviol-${p.id}`,
                  student_id: p.student_id,
                  student_name: p.display_name,
                  reason: 'Pelanggaran anti-cheat / keluar layar kuis terdeteksi',
                  count: p.violation_count,
                  status: 'Terkonfirmasi di Server',
                  created_at: p.joined_at || new Date().toISOString()
                }));

              const mergedViolations: typeof rawViolations = [...rawViolations];
              participantViolations.forEach(pv => {
                const exists = mergedViolations.some(v => 
                  (pv.student_id && v.student_id === pv.student_id) || 
                  (v.student_name && v.student_name === pv.student_name)
                );
                if (!exists) {
                  mergedViolations.push(pv);
                }
              });

              return (
                <>
                  <div className="flex items-center justify-between border-b border-border p-5 bg-card/60">
                    <div className="text-left space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
                        <h3 className="text-sm font-black text-foreground">
                          Monitoring Sesi Kuis Realtime
                        </h3>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-500 font-bold border border-amber-500/30">
                          PIN: {q?.pin_code || currentSess?.pin_code || '------'}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-md bg-purple-500/15 text-purple-400 font-bold border border-purple-500/30 uppercase">
                          {(q?.quiz_mode === 'serius' || (currentSess as any)?.quiz_mode === 'serius') ? 'Mode Serius' : 'Mode Santai'}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground line-clamp-1">
                        {q?.title || 'Kuis Tanpa Judul'} • Dipandu oleh: <span className="font-semibold text-foreground">{host?.full_name || 'Guru'}</span>
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fetchSessionMonitoring(monitoringSessionId, false)}
                        disabled={monitoringLoading}
                        className="p-2 rounded-xl border border-border bg-card hover:bg-accent text-muted-foreground hover:text-foreground transition disabled:opacity-50"
                        title="Segarkan data monitoring"
                      >
                        <RefreshCw className={`h-4 w-4 ${monitoringLoading ? 'animate-spin text-amber-500' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={handleCloseMonitoringModal}
                        className="p-2 rounded-xl border border-border bg-card hover:bg-accent text-muted-foreground hover:text-foreground transition"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Body Content */}
                  <div className="p-6 space-y-6 overflow-y-auto max-h-[calc(92vh-80px)] text-left">
                    {/* Top 4 Metrics Summary Cards */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="glass-panel p-4 rounded-2xl border bg-card/40 space-y-1">
                        <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider block">Status Sesi</span>
                        <h4 
                          data-testid="monitor-status-session"
                          className="text-sm font-black text-foreground flex items-center gap-1.5"
                        >
                          {currentSess?.status === 'active' ? (
                            <span className="text-emerald-500">🔴 SESI AKTIF</span>
                          ) : currentSess?.status === 'lobby' ? (
                            <span className="text-blue-500">🔵 MENUNGGU DI LOBBY</span>
                          ) : (
                            <span className="text-muted-foreground">⚫ SESI SELESAI</span>
                          )}
                        </h4>
                      </div>

                      <div className="glass-panel p-4 rounded-2xl border bg-card/40 space-y-1">
                        <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider block">Status Koneksi</span>
                        <h4 
                          data-testid="monitor-connection-status"
                          className="text-sm font-black text-emerald-500 flex items-center gap-1.5"
                        >
                          <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                          ONLINE
                        </h4>
                      </div>

                      <div className="glass-panel p-4 rounded-2xl border bg-card/40 space-y-1">
                        <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider block">Jumlah Peserta</span>
                        <h4 
                          data-testid="monitor-participant-count"
                          className="text-sm font-black text-foreground"
                        >
                          {participantCount} Peserta
                        </h4>
                      </div>

                      <div className={`glass-panel p-4 rounded-2xl border space-y-1 ${
                        totalViolations > 0 ? 'bg-red-500/10 border-red-500/30' : 'bg-card/40'
                      }`}>
                        <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider block">Total Pelanggaran</span>
                        <h4 
                          data-testid="monitor-total-violations"
                          className={`text-sm font-black ${totalViolations > 0 ? 'text-red-500' : 'text-foreground'}`}
                        >
                          {totalViolations > 0 ? `⚠️ ${totalViolations} Pelanggaran` : '0 Pelanggaran'}
                        </h4>
                      </div>
                    </div>

                    {/* Anti-Cheat Realtime Violation Alerts Panel */}
                    <div className="space-y-3">
                      <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                        <ShieldAlert className="h-4 w-4 text-amber-500" /> Peringatan Pelanggaran Anti-Cheat Realtime
                      </h4>

                      <div data-testid="monitoring-violation-alert-panel" className="space-y-2">
                        {mergedViolations.length > 0 ? (
                          mergedViolations.map((v, idx) => (
                            <div 
                              key={v.id || `viol-${idx}`}
                              data-testid={`violation-card-${v.id || v.student_id || idx}`}
                              className="glass-panel p-4 rounded-2xl border border-red-500/30 bg-red-500/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm hover:border-red-500/50 transition"
                            >
                              <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                  <span data-testid="violation-student-name" className="font-extrabold text-foreground text-sm">
                                    {v.student_name}
                                  </span>
                                  <span 
                                    data-testid="violation-status"
                                    className="px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-red-500/20 text-red-500 border border-red-500/30"
                                  >
                                    {v.status || 'Terkonfirmasi di Server'}
                                  </span>
                                </div>
                                <p data-testid="violation-type" className="text-xs text-red-500 dark:text-red-400 font-medium">
                                  {v.reason}
                                </p>
                              </div>
                              <div className="flex sm:flex-col items-end justify-between sm:justify-center gap-1 shrink-0 text-right">
                                <span 
                                  data-testid="violation-count"
                                  className="text-xs font-black text-red-600 dark:text-red-400 bg-red-500/10 px-2 py-0.5 rounded-lg border border-red-500/20"
                                >
                                  Pelanggaran ke-{v.count}
                                </span>
                                <span data-testid="violation-time" className="text-[10px] text-muted-foreground flex items-center gap-1 font-mono">
                                  <Clock className="h-3 w-3" />
                                  {v.created_at ? new Date(v.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-'}
                                </span>
                              </div>
                            </div>
                          ))
                        ) : (
                          <div 
                            data-testid="monitoring-no-violations"
                            className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 flex items-center gap-2 text-xs font-semibold"
                          >
                            <CheckCircle2 className="h-4 w-4 shrink-0" />
                            <span>Tidak ada pelanggaran anti-cheat terdeteksi pada sesi ini. Semua peserta mematuhi aturan ujian.</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Participants Telemetry Table */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between border-b border-border/50 pb-2">
                        <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                          <Users className="h-4 w-4 text-primary" /> Daftar Peserta Terhubung ({participants.length})
                        </h4>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          Pembaruan otomatis tiap 2.5 detik
                        </span>
                      </div>

                      {monitoringLoading && !currentSess ? (
                        <div data-testid="monitoring-loading-state" className="p-12 text-center text-muted-foreground space-y-2">
                          <RefreshCw className="h-6 w-6 animate-spin mx-auto text-amber-500" />
                          <p className="text-xs">Memuat data telemetri sesi kuis...</p>
                        </div>
                      ) : monitoringError ? (
                        <div data-testid="monitoring-error-state" className="p-6 text-center text-red-500 bg-red-500/10 border border-red-500/20 rounded-2xl space-y-2">
                          <AlertTriangle className="h-6 w-6 mx-auto text-red-500" />
                          <p className="text-xs font-bold">{monitoringError}</p>
                          <button
                            type="button"
                            onClick={() => fetchSessionMonitoring(monitoringSessionId, false)}
                            className="text-[11px] underline font-semibold hover:text-red-400"
                          >
                            Coba muat ulang data
                          </button>
                        </div>
                      ) : participants.length === 0 ? (
                        <div data-testid="monitoring-empty-state" className="p-10 text-center text-muted-foreground border border-dashed rounded-3xl bg-card/10 space-y-1">
                          <Users className="h-6 w-6 mx-auto text-muted-foreground/60" />
                          <p className="text-xs font-medium">Belum ada peserta yang bergabung ke sesi ini.</p>
                          <p className="text-[10px] text-muted-foreground">Berikan PIN {q?.pin_code || currentSess?.pin_code || '------'} kepada peserta untuk bergabung.</p>
                        </div>
                      ) : (
                        <div data-testid="monitoring-participants-table" className="overflow-x-auto rounded-2xl border border-border bg-card/25">
                          <table className="w-full text-xs text-left">
                            <thead className="bg-card/60 text-muted-foreground font-bold uppercase text-[9px] border-b border-border">
                              <tr>
                                <th className="p-3 pl-4">Peserta</th>
                                <th className="p-3">Status Koneksi</th>
                                <th className="p-3 text-right">Skor</th>
                                <th className="p-3 text-center">Progress</th>
                                <th className="p-3 text-center">Sisa Nyawa</th>
                                <th className="p-3 pr-4 text-center">Pelanggaran</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border/50 font-medium">
                              {participants.map((p) => (
                                <tr 
                                  key={p.id} 
                                  data-testid={`participant-row-${p.id}`}
                                  className={`hover:bg-accent/40 transition ${
                                    (p.violation_count || 0) > 0 ? 'bg-red-500/5' : ''
                                  }`}
                                >
                                  <td className="p-3 pl-4">
                                    <div className="flex items-center gap-2.5">
                                      <div className="relative">
                                        <LazyImage 
                                          src={`https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(p.display_name)}`}
                                          alt={p.display_name}
                                          className="h-8 w-8 rounded-xl bg-background border border-border"
                                        />
                                        <span className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-card ${
                                          p.is_completed ? 'bg-zinc-500' : 'bg-emerald-500 animate-pulse'
                                        }`} />
                                      </div>
                                      <div>
                                        <span className="font-bold text-foreground block">{p.display_name}</span>
                                        <span className="text-[10px] text-muted-foreground">
                                          Bergabung: {p.joined_at ? new Date(p.joined_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '-'}
                                        </span>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="p-3">
                                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                      p.is_completed 
                                        ? 'bg-zinc-500/10 text-zinc-400' 
                                        : 'bg-emerald-500/10 text-emerald-500'
                                    }`}>
                                      {p.is_completed ? 'Selesai' : 'Online / Aktif'}
                                    </span>
                                  </td>
                                  <td className="p-3 text-right font-mono font-bold text-foreground">
                                    {p.score}
                                  </td>
                                  <td className="p-3 text-center">
                                    <span className="px-2 py-0.5 rounded-lg bg-card border border-border text-[10px] font-mono">
                                      Soal {p.current_progress + 1}
                                    </span>
                                  </td>
                                  <td className="p-3 text-center">
                                    <span className="text-red-500 font-mono font-bold">
                                      ❤️ {p.lives}
                                    </span>
                                  </td>
                                  <td className="p-3 pr-4 text-center">
                                    {(p.violation_count || 0) > 0 ? (
                                      <span 
                                        data-testid="participant-violation-badge"
                                        className="px-2.5 py-1 rounded-xl bg-red-500/15 text-red-500 border border-red-500/30 font-black text-[10px]"
                                      >
                                        ⚠️ {p.violation_count} Pelanggaran
                                      </span>
                                    ) : (
                                      <span className="text-[10px] text-muted-foreground font-semibold">
                                        0 Pelanggaran
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              );
            })()}
          </motion.div>
        </div>
      )}

      {/* Bulk User Import Excel Modal */}
      {showImportUsersModal && (
        <UserImportModal
          onClose={() => setShowImportUsersModal(false)}
          onImportSuccess={async () => {
            const profRes = await AdminService.getUsers();
            if (profRes.success && profRes.data) {
              setProfiles(profRes.data);
            }
            await useAdminStore.getState().fetchStats(true);
          }}
        />
      )}

      {/* Password Recovery Requests Modal (Opsi 1: Admin-Approved One-Time Code) */}
      {showPasswordResetsModal && (
        <div
          data-testid="admin-password-resets-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm overflow-y-auto"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="glass-panel w-full max-w-3xl max-h-[90vh] flex flex-col rounded-3xl shadow-2xl border border-border bg-background overflow-hidden my-auto"
          >
            <div className="flex items-center justify-between border-b border-border p-5 bg-card/60 shrink-0">
              <div className="flex items-center gap-2.5 text-left">
                <div className="h-9 w-9 rounded-2xl bg-primary/15 border border-primary/25 flex items-center justify-center text-primary">
                  <Key className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-foreground">Permintaan Pemulihan Kata Sandi (Guru &amp; Murid)</h3>
                  <p className="text-[11px] text-muted-foreground">
                    Setujui untuk membuat kode sekali pakai berumur 30 menit. Admin tidak mengetahui kata sandi baru pengguna.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPasswordResetsModal(false)}
                className="p-1.5 rounded-xl hover:bg-accent text-muted-foreground hover:text-foreground transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-4 text-left">
              {lastApprovedCode && (
                <div className="rounded-2xl border-2 border-emerald-500/35 bg-emerald-500/10 p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-black text-emerald-700 dark:text-emerald-300">
                      Kode Pemulihan Sekali Pakai untuk {lastApprovedCode.full_name} ({lastApprovedCode.email})
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300">
                      Berlaku {lastApprovedCode.expires_in_minutes} menit • 1x pakai
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 bg-background/80 border border-border rounded-xl px-4 py-2.5">
                    <code
                      data-testid="generated-recovery-code"
                      className="text-lg font-black font-mono tracking-widest text-foreground"
                    >
                      {lastApprovedCode.recovery_code}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(lastApprovedCode.recovery_code);
                        showSuccess('Tersalin', 'Kode pemulihan disalin ke clipboard.');
                      }}
                      className="px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition"
                    >
                      Salin Kode
                    </button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Berikan kode ini secara langsung kepada pengguna yang bersangkutan. Kode tidak disimpan dalam bentuk asli di server.
                  </p>
                </div>
              )}

              {passwordResetRequests.length === 0 ? (
                <div className="py-10 text-center text-xs text-muted-foreground italic border border-dashed rounded-2xl">
                  Belum ada permintaan pemulihan kata sandi dari Guru atau Murid.
                </div>
              ) : (
                <div className="rounded-2xl border border-border overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-muted/60 border-b border-border text-[10px] uppercase font-black text-muted-foreground">
                        <tr>
                          <th className="px-4 py-3">Pengguna</th>
                          <th className="px-4 py-3">Peran</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3">Diajukan</th>
                          <th className="px-4 py-3 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {passwordResetRequests.map((req) => (
                          <tr key={req.id} className="hover:bg-muted/10">
                            <td className="px-4 py-3">
                              <span className="font-bold text-foreground block">{req.full_name}</span>
                              <span className="text-[11px] text-muted-foreground">{req.email}</span>
                            </td>
                            <td className="px-4 py-3 uppercase font-bold text-[10px]">
                              {req.role === 'teacher' ? 'Guru' : 'Murid'}
                              {req.class_name ? ` • ${req.class_name}` : ''}
                            </td>
                            <td className="px-4 py-3">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                                req.status === 'pending'
                                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                                  : req.status === 'approved'
                                    ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30'
                                    : req.status === 'used'
                                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                      : 'bg-muted text-muted-foreground border-border'
                              }`}>
                                {req.status}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-[11px] text-muted-foreground font-mono">
                              {new Date(req.created_at).toLocaleString('id-ID')}
                            </td>
                            <td className="px-4 py-3 text-right">
                              {(req.status === 'pending' || req.status === 'approved') && (
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    data-testid="btn-approve-reset"
                                    disabled={resetActionLoadingId === req.id}
                                    onClick={() => handleApproveResetRequest(req.id)}
                                    className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition disabled:opacity-50"
                                  >
                                    {req.status === 'approved' ? 'Buat Ulang Kode' : 'Setujui & Buat Kode'}
                                  </button>
                                  <button
                                    type="button"
                                    data-testid="btn-reject-reset"
                                    disabled={resetActionLoadingId === req.id}
                                    onClick={() => handleRejectResetRequest(req.id)}
                                    className="px-2.5 py-1.5 rounded-xl border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 text-[11px] font-bold transition disabled:opacity-50"
                                  >
                                    Tolak
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-border p-4 bg-card/60 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setShowPasswordResetsModal(false)}
                className="px-5 py-2 rounded-2xl border border-border bg-card hover:bg-accent text-xs font-bold transition"
              >
                Tutup
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
};
