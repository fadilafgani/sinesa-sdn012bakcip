import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '@/features/auth/stores/auth-store';
import { QuizService } from '@/features/quiz/services/quiz.service';
import { ParticipantService, type TeacherStudentHistoryItem } from '@/features/participant/services/participant.service';
import type { Quiz } from '@/types';
import { getSafeMediaUrl } from '@/shared/utils/media';
import {
  Plus, Edit2, Play, BarChart2, Trash2, LogOut, BookOpen, Clock, Layers,
  GraduationCap, KeyRound, X, History, Search, Users, Eye, AlertCircle
} from 'lucide-react';
import { apiClient } from '@/core/api-client';
import { ThemeToggle } from '@/shared/components/theme-toggle';
import { showConfirm, showError, showSuccess } from '@/shared/utils/swal';
import { useSettingsStore } from '@/features/settings';
import { AuthService } from '@/features/auth/services/auth.service';

export const TeacherDashboard: React.FC = () => {
  const { profile, signOut, isMock } = useAuthStore();
  const settings = useSettingsStore(s => s.settings);
  const navigate = useNavigate();
  const location = useLocation();
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [loading, setLoading] = useState(false);

  // Tab & Student Quiz Attempt History states
  const [activeTab, setActiveTab] = useState<'quizzes' | 'history'>('quizzes');
  const [historyItems, setHistoryItems] = useState<TeacherStudentHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyQuizFilter, setHistoryQuizFilter] = useState('');
  const [historySearch, setHistorySearch] = useState('');

  // Self-service Change Password Modal states
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changePassError, setChangePassError] = useState<string | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);

  const handleTeacherChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangePassError(null);
    if (!currentPassword) {
      setChangePassError('Kata sandi saat ini wajib diisi.');
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      setChangePassError('Kata sandi baru minimal 6 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setChangePassError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    if (!profile?.id) {
      setChangePassError('Profil tidak ditemukan.');
      return;
    }
    if (isMock) {
      setShowChangePasswordModal(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showSuccess('Berhasil', 'Kata sandi diperbarui (Mode Mock).');
      return;
    }
    setChangingPassword(true);
    try {
      const res = await AuthService.changeOwnPassword(profile.id, currentPassword, newPassword);
      if (!res.success) {
        setChangePassError(res.error?.message || 'Gagal mengubah kata sandi.');
        return;
      }
      setShowChangePasswordModal(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showSuccess('Berhasil', 'Kata sandi Anda berhasil diubah.');
    } finally {
      setChangingPassword(false);
    }
  };

  useEffect(() => {
    if (activeTab !== 'history' || !profile?.id || isMock) return;

    let cancelled = false;
    const loadHistory = async () => {
      setHistoryLoading(true);
      setHistoryError(null);
      const res = await ParticipantService.getTeacherStudentHistory(
        historyQuizFilter ? { quiz_id: historyQuizFilter } : undefined
      );
      if (cancelled) return;
      if (!res.success) {
        setHistoryError(res.error?.message || 'Gagal memuat riwayat pengerjaan siswa.');
        setHistoryItems([]);
      } else {
        setHistoryItems(res.data || []);
      }
      setHistoryLoading(false);
    };

    loadHistory();
    return () => {
      cancelled = true;
    };
  }, [activeTab, historyQuizFilter, isMock, profile?.id]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return historyItems;
    return historyItems.filter((item) =>
      item.display_name.toLowerCase().includes(q) ||
      (item.student_email && item.student_email.toLowerCase().includes(q)) ||
      (item.class_name && item.class_name.toLowerCase().includes(q)) ||
      item.quiz_title.toLowerCase().includes(q)
    );
  }, [historyItems, historySearch]);

  const historySummary = useMemo(() => {
    const totalAttempts = filteredHistory.length;
    const uniqueStudents = new Set(
      filteredHistory.map((i) => (i.student_id ? `s:${i.student_id}` : `g:${i.display_name.toLowerCase()}`))
    ).size;
    const avgScore = totalAttempts > 0
      ? Math.round(filteredHistory.reduce((acc, i) => acc + i.score, 0) / totalAttempts)
      : 0;
    const avgAccuracy = totalAttempts > 0
      ? Math.round((filteredHistory.reduce((acc, i) => acc + i.accuracy, 0) / totalAttempts) * 10) / 10
      : 0;
    return { totalAttempts, uniqueStudents, avgScore, avgAccuracy };
  }, [filteredHistory]);

  // Seed default quizzes in mock mode if they do not exist
  const seedMockQuizzes = () => {
    const existing = localStorage.getItem('quizzes');
    if (existing) return JSON.parse(existing);

    const mockQuizzes: Quiz[] = [
      {
        id: 'quiz-mock-1',
        teacher_id: 'mock-uuid-teacher',
        title: 'Kuis Matematika Dasar (Aljabar & LaTeX)',
        subject: 'Matematika',
        target_class: 'Kelas 5',
        description: 'Evaluasi pemecahan persamaan matematika, kuadrat, dan rumus-rumus LaTeX.',
        opening_text: null,
        closing_text: null,
        pin_code: '482019',
        duration_per_question: 30,
        random_questions: false,
        random_options: true,
        thumbnail_url: 'https://images.unsplash.com/photo-1635070041078-e363dbe005cb?w=400&q=80',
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
        total_questions: 2,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: 'quiz-mock-2',
        teacher_id: 'mock-uuid-teacher',
        title: 'Pengetahuan Umum & Kuis Audio',
        description: 'Kuis interaktif geografi dunia dan seni pendengaran dengan audio soal.',
        opening_text: null,
        closing_text: null,
        pin_code: '901247',
        duration_per_question: 20,
        random_questions: true,
        random_options: true,
        thumbnail_url: 'https://images.unsplash.com/photo-1513258496099-48168024aec0?w=400&q=80',
        quiz_mode: 'santai',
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
        total_questions: 2,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
    ];

    // Seed Questions
    const mockQuestions1 = [
      {
        id: 'q1',
        quiz_id: 'quiz-mock-1',
        question_text: 'Tentukan akar-akar dari persamaan kuadrat berikut: $x^2 - 5x + 6 = 0$. Berapa nilai $x$?',
        media_type: 'latex',
        media_url: 'x^2 - 5x + 6 = 0',
        points: 100,
        order_index: 0,
        created_at: new Date().toISOString(),
      },
      {
        id: 'q2',
        quiz_id: 'quiz-mock-1',
        question_text: 'Berapakah nilai turunan pertama dari fungsi $f(x) = 3x^2$ pada $x = 2$?',
        media_type: 'latex',
        media_url: 'f\'(x) = \\frac{d}{dx}(3x^2)',
        points: 100,
        order_index: 1,
        created_at: new Date().toISOString(),
      }
    ];

    const mockOptions1 = {
      'q1': [
        { id: 'o1-1', question_id: 'q1', option_text: '$x = 2$ atau $x = 3$', is_correct: true, created_at: new Date().toISOString() },
        { id: 'o1-2', question_id: 'q1', option_text: '$x = -2$ atau $x = -3$', is_correct: false, created_at: new Date().toISOString() },
        { id: 'o1-3', question_id: 'q1', option_text: '$x = 1$ atau $x = 6$', is_correct: false, created_at: new Date().toISOString() },
        { id: 'o1-4', question_id: 'q1', option_text: '$x = 1$ atau $x = 5$', is_correct: false, created_at: new Date().toISOString() },
      ],
      'q2': [
        { id: 'o2-1', question_id: 'q2', option_text: '12', is_correct: true, created_at: new Date().toISOString() },
        { id: 'o2-2', question_id: 'q2', option_text: '6', is_correct: false, created_at: new Date().toISOString() },
        { id: 'o2-3', question_id: 'q2', option_text: '8', is_correct: false, created_at: new Date().toISOString() },
        { id: 'o2-4', question_id: 'q2', option_text: '15', is_correct: false, created_at: new Date().toISOString() },
      ]
    };

    const mockQuestions2 = [
      {
        id: 'q3',
        quiz_id: 'quiz-mock-2',
        question_text: 'Perhatikan gambar monumen terkenal di bawah ini. Negara manakah tempat monumen ini berada?',
        media_type: 'image',
        media_url: 'https://images.unsplash.com/photo-1543349689-9a4d426bee87?w=600&q=80',
        points: 100,
        order_index: 0,
        created_at: new Date().toISOString(),
      },
      {
        id: 'q4',
        quiz_id: 'quiz-mock-2',
        question_text: 'Dengarkan suara musik instrumen gitar berikut. Genre apakah ini?',
        media_type: 'audio',
        media_url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3', // Open-source demo audio link
        points: 100,
        order_index: 1,
        created_at: new Date().toISOString(),
      }
    ];

    const mockOptions2 = {
      'q3': [
        { id: 'o3-1', question_id: 'q3', option_text: 'Prancis (Menara Eiffel)', is_correct: true, created_at: new Date().toISOString() },
        { id: 'o3-2', question_id: 'q3', option_text: 'Italia (Menara Pisa)', is_correct: false, created_at: new Date().toISOString() },
        { id: 'o3-3', question_id: 'q3', option_text: 'Inggris (Big Ben)', is_correct: false, created_at: new Date().toISOString() },
        { id: 'o3-4', question_id: 'q3', option_text: 'Spanyol (Sagrada Familia)', is_correct: false, created_at: new Date().toISOString() },
      ],
      'q4': [
        { id: 'o4-1', question_id: 'q4', option_text: 'Klasik / Akustik', is_correct: true, created_at: new Date().toISOString() },
        { id: 'o4-2', question_id: 'q4', option_text: 'Jazz Modern', is_correct: false, created_at: new Date().toISOString() },
        { id: 'o4-3', question_id: 'q4', option_text: 'Rock Elektrik', is_correct: false, created_at: new Date().toISOString() },
        { id: 'o4-4', question_id: 'q4', option_text: 'K-Pop Elektronik', is_correct: false, created_at: new Date().toISOString() },
      ]
    };

    localStorage.setItem('quizzes', JSON.stringify(mockQuizzes));
    localStorage.setItem('questions_quiz-mock-1', JSON.stringify(mockQuestions1));
    localStorage.setItem('questions_quiz-mock-2', JSON.stringify(mockQuestions2));
    
    localStorage.setItem('options_q1', JSON.stringify(mockOptions1['q1']));
    localStorage.setItem('options_q2', JSON.stringify(mockOptions1['q2']));
    localStorage.setItem('options_q3', JSON.stringify(mockOptions2['q3']));
    localStorage.setItem('options_q4', JSON.stringify(mockOptions2['q4']));

    return mockQuizzes;
  };

  useEffect(() => {
    if (!profile?.id && !isMock) return;
    let cancelled = false;

    const loadQuizzes = async () => {
      setLoading(true);
      if (isMock) {
        const mockQs = seedMockQuizzes();
        const filtered = mockQs.filter((q: Quiz) => q.teacher_id === profile?.id);
        if (!cancelled) {
          setQuizzes(filtered);
          setLoading(false);
        }
        return;
      }

      try {
        let token = apiClient.getAccessToken();
        if (!token) {
          token = await apiClient.refreshTokens();
        }

        const teacherId = profile?.id || useAuthStore.getState().profile?.id;

        if (teacherId && token) {
          const res = await QuizService.getQuizzesByTeacherId(teacherId);
          if (!cancelled) {
            if (!res.success) {
              console.error('TeacherDashboard: error fetching quizzes:', res.error);
            } else if (res.data) {
              setQuizzes(res.data);
            }
          }
        }
      } catch (err) {
        console.error('Error fetching quizzes:', err);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    loadQuizzes();
    return () => {
      cancelled = true;
    };
  }, [profile?.id, isMock, location.key]);

  const handleLaunchQuiz = (quizId: string) => {
    navigate(`/teacher/host-session?id=${quizId}`);
  };

  const handleDeleteQuiz = async (quizId: string) => {
    const confirmRes = await showConfirm(
      'Hapus Kuis',
      'Apakah Anda yakin ingin menghapus kuis ini beserta seluruh soalnya?',
      'Ya, Hapus',
      'Batal'
    );
    if (!confirmRes.isConfirmed) return;

    if (isMock) {
      const filtered = quizzes.filter(q => q.id !== quizId);
      localStorage.setItem('quizzes', JSON.stringify(filtered));
      setQuizzes(filtered);
      showSuccess('Berhasil', 'Kuis telah dihapus (Mode Mock).');
      return;
    }

    try {
      const res = await QuizService.deleteQuiz(quizId);

      if (res.success) {
        setQuizzes(quizzes.filter(q => q.id !== quizId));
        showSuccess('Berhasil', 'Kuis telah dihapus secara permanen.');
      } else {
        showError('Gagal', `Gagal menghapus kuis: ${res.error?.message || 'Unknown error'}`);
      }
    } catch (err: unknown) {
      console.error('Error deleting quiz:', err);
      const msg = err instanceof Error ? err.message : String(err);
      showError('Kesalahan', `Terjadi kesalahan: ${msg}`);
    }
  };

  const handleLogout = async () => {
    await signOut();
    navigate('/login');
  };

  return (
    <div className="min-h-dvh px-4 py-5 sm:p-6 lg:p-8">
      <div className="max-w-6xl mx-auto">
        {/* Navigation Bar */}
        <div className="flex items-center justify-between gap-3 flex-wrap mb-6 sm:mb-8 border-b pb-4 sm:pb-5">
          <div className="flex items-center gap-3 min-w-0">
            <img 
              data-testid="teacher-brand-logo"
              src={settings.app_logo || '/logo-sdn012.png'} 
              alt={`Logo ${settings.school_name || 'Sekolah'}`}
              className="h-10 w-10 object-contain rounded-2xl bg-white p-1 shadow shadow-primary/10 border shrink-0"
              onError={(e) => {
                (e.target as HTMLImageElement).src = '/logo-sdn012.png';
              }}
            />
            <div className="min-w-0">
              <h1 data-testid="teacher-brand-name" className="text-lg sm:text-xl font-bold text-foreground truncate">
                {settings.app_name || 'SINESA'} Guru
              </h1>
              <p className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider truncate">
                {settings.school_name || 'Dashboard Pembelajaran'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <span className="text-sm font-semibold text-muted-foreground hidden md:inline">
              Halo, <span className="text-foreground">{profile?.full_name}</span>
            </span>
            <ThemeToggle />
            {!isMock && (
              <button
                type="button"
                data-testid="btn-teacher-change-password"
                onClick={() => {
                  setChangePassError(null);
                  setCurrentPassword('');
                  setNewPassword('');
                  setConfirmPassword('');
                  setShowChangePasswordModal(true);
                }}
                className="flex items-center gap-2 rounded-xl bg-card border border-border hover:bg-muted px-3.5 py-2 min-h-[40px] text-xs font-semibold text-foreground transition"
                title="Ubah Kata Sandi"
              >
                <KeyRound className="h-3.5 w-3.5 text-primary" />
                <span className="hidden sm:inline">Ubah Sandi</span>
              </button>
            )}
            <button
              onClick={handleLogout}
              className="flex items-center gap-2 rounded-xl bg-destructive/10 text-destructive border border-destructive/20 px-4 py-2 min-h-[40px] text-sm font-semibold transition hover:bg-destructive hover:text-white"
            >
              <LogOut className="h-4 w-4" />
              Keluar
            </button>
          </div>
        </div>

        {/* Top welcome Card banner */}
        <div className="glass-panel p-5 sm:p-8 rounded-3xl mb-6 sm:mb-8 relative overflow-hidden flex flex-col md:flex-row items-center justify-between gap-5 sm:gap-6">
          <div className="space-y-2 max-w-xl text-center md:text-left">
            <h2 className="text-xl sm:text-2xl font-black text-foreground">Evaluasi Pembelajaran Siswa Lebih Menyenangkan!</h2>
            <p className="text-muted-foreground text-sm leading-relaxed">
              Buat kuis interaktif dengan timer, upload materi penunjang seperti gambar/audio, sematkan persamaan matematika LaTeX, dan lihat hasil leaderboard siswa secara realtime.
            </p>
          </div>
          <button
            onClick={() => navigate('/teacher/quiz-editor?new=true')}
            className="w-full sm:w-auto flex items-center justify-center gap-2.5 rounded-2xl bg-primary text-primary-foreground px-6 py-3.5 sm:py-4 font-bold shadow-lg shadow-primary/20 hover:scale-[1.02] active:scale-[0.98] transition-all shrink-0"
          >
            <Plus className="h-5 w-5 text-yellow-300" />
            Buat Kuis Baru
          </button>
        </div>

        {/* Tab Navigation: Daftar Kuis vs Riwayat Siswa */}
        <div className="flex items-center gap-2.5 mb-6 flex-wrap">
          <button
            type="button"
            data-testid="tab-teacher-quizzes"
            onClick={() => setActiveTab('quizzes')}
            className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 min-h-[42px] text-xs font-bold transition cursor-pointer ${
              activeTab === 'quizzes'
                ? 'bg-primary text-primary-foreground shadow-md shadow-primary/20'
                : 'bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-muted'
            }`}
          >
            <BookOpen className="h-4 w-4" />
            Daftar Kuis
          </button>
          <button
            type="button"
            data-testid="tab-teacher-history"
            onClick={() => setActiveTab('history')}
            className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 min-h-[42px] text-xs font-bold transition cursor-pointer ${
              activeTab === 'history'
                ? 'bg-primary text-primary-foreground shadow-md shadow-primary/20'
                : 'bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-muted'
            }`}
          >
            <History className="h-4 w-4" />
            Riwayat Siswa
          </button>
        </div>

        {/* Main Content Area */}
        {activeTab === 'quizzes' ? (
        <div>
          <div className="flex items-center gap-2.5 mb-5">
            <BookOpen className="h-5 w-5 text-primary" />
            <h3 className="text-lg font-bold text-foreground">Daftar Kuis Anda</h3>
          </div>

          {loading ? (
            <div className="text-center p-12 text-muted-foreground text-sm font-medium">
              Memuat koleksi kuis SINESA Anda...
            </div>
          ) : quizzes.length === 0 ? (
            <div className="text-center p-16 glass-panel rounded-3xl border border-dashed text-muted-foreground space-y-4">
              <p className="text-sm">Anda belum memiliki kuis. Ayo buat kuis pertama Anda sekarang!</p>
              <button
                onClick={() => navigate('/teacher/quiz-editor?new=true')}
                className="inline-flex items-center gap-2 rounded-2xl bg-primary text-primary-foreground px-4 py-2.5 text-xs font-bold"
              >
                <Plus className="h-4 w-4" />
                Mulai Buat Kuis
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {quizzes.map((quiz) => (
                <div
                  key={quiz.id}
                  id={`quiz-card-${quiz.id}`}
                  data-testid="quiz-card"
                  className="glass-panel rounded-3xl overflow-hidden shadow-sm hover:shadow-md hover:scale-[1.01] transition-all duration-300 border flex flex-col justify-between"
                >
                  <div>
                    {/* Thumbnail */}
                    <div className="h-40 bg-muted relative overflow-hidden">
                      <img
                        src={getSafeMediaUrl(quiz.thumbnail_url) || 'https://images.unsplash.com/photo-1434030216411-0b793f4b4173?w=400&q=80'}
                        alt={quiz.title}
                        className="h-full w-full object-cover"
                      />
                      <div className="absolute top-3 left-3 bg-black/60 backdrop-blur-sm text-yellow-300 text-xs font-mono font-bold px-3 py-1 rounded-full border border-white/10">
                        PIN: {quiz.pin_code}
                      </div>
                      <div
                        className={`absolute top-3 right-3 text-xs font-bold px-2.5 py-1 rounded-full border backdrop-blur-md flex items-center gap-1 shadow-sm ${
                          quiz.quiz_mode === 'santai'
                            ? 'bg-amber-500/90 text-yellow-950 border-amber-300/40'
                            : 'bg-blue-600/90 text-white border-blue-400/40'
                        }`}
                      >
                        <span>{quiz.quiz_mode === 'santai' ? '🎮' : '🔒'}</span>
                        <span className="capitalize">{quiz.quiz_mode === 'santai' ? 'Santai' : 'Serius'}</span>
                      </div>
                    </div>

                    {/* Metadata & Title */}
                    <div className="p-5 space-y-3">
                      <div>
                        <h4 className="font-extrabold text-lg text-foreground line-clamp-1">{quiz.title}</h4>
                        {(quiz.subject || quiz.target_class) && (
                          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                            {quiz.subject && (
                              <span 
                                data-testid="quiz-card-subject"
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-primary/10 text-primary border border-primary/20"
                              >
                                <BookOpen className="h-3 w-3" />
                                <span>{quiz.subject}</span>
                              </span>
                            )}
                            {quiz.target_class && (
                              <span 
                                data-testid="quiz-card-target-class"
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                              >
                                <GraduationCap className="h-3 w-3" />
                                <span>{quiz.target_class}</span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                        {quiz.description || 'Tidak ada deskripsi kuis.'}
                      </p>

                      <div className="flex items-center gap-3.5 text-xs font-medium text-muted-foreground pt-2 flex-wrap">
                        <span className="flex items-center gap-1.5" title="Jumlah Soal">
                          <BookOpen className="h-3.5 w-3.5 text-primary" />
                          <span className="font-semibold text-foreground">
                            {quiz.total_questions ?? quiz.questions_count ?? 0}
                          </span> Soal
                        </span>
                        <span className="flex items-center gap-1.5" title="Durasi Per Soal">
                          <Clock className="h-3.5 w-3.5" />
                          {quiz.duration_per_question}d per soal
                        </span>
                        <span className="flex items-center gap-1.5" title="Urutan Soal">
                          <Layers className="h-3.5 w-3.5" />
                          {quiz.random_questions ? 'Soal Acak' : 'Berurutan'}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                            quiz.quiz_mode === 'santai'
                              ? 'bg-amber-500/10 text-amber-600 border-amber-500/20 dark:text-amber-400'
                              : 'bg-primary/10 text-primary border-primary/20'
                          }`}
                        >
                          {quiz.quiz_mode === 'santai' ? '🎮 Santai' : '🔒 Serius'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Actions Grid */}
                  <div className="p-5 pt-0 border-t border-border bg-muted/20 grid grid-cols-4 gap-2 items-center">
                    <button
                      onClick={() => handleLaunchQuiz(quiz.id)}
                      className="col-span-2 flex items-center justify-center gap-1.5 rounded-xl bg-green-600 hover:bg-green-700 text-white font-bold py-2 text-xs transition shadow-sm"
                      title="Mulai Kuis Realtime"
                    >
                      <Play className="h-3.5 w-3.5 fill-white" />
                      Mainkan
                    </button>
                    <button
                      onClick={() => navigate(`/teacher/quiz-editor?id=${quiz.id}`)}
                      className="col-span-1 flex items-center justify-center rounded-xl bg-background border hover:bg-muted text-foreground py-2 text-xs transition"
                      title="Edit Kuis"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => navigate(`/teacher/analytics?id=${quiz.id}`)}
                      className="col-span-1 flex items-center justify-center rounded-xl bg-background border hover:bg-muted text-foreground py-2 text-xs transition"
                      title="Statistik & Analisis"
                    >
                      <BarChart2 className="h-3.5 w-3.5 text-primary" />
                    </button>
                    <button
                      onClick={() => handleDeleteQuiz(quiz.id)}
                      className="col-span-4 mt-1.5 flex items-center justify-center gap-1.5 rounded-xl border border-destructive/20 bg-destructive/5 hover:bg-destructive/10 text-destructive py-1.5 text-[10px] font-bold transition"
                      title="Hapus Kuis"
                    >
                      <Trash2 className="h-3 w-3" />
                      Hapus Kuis
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        ) : (
        <div className="space-y-6" data-testid="teacher-history-section">
          {/* Header & Filter Bar */}
          <div className="glass-panel p-5 rounded-3xl flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <History className="h-5 w-5 text-primary shrink-0" />
              <div>
                <h3 className="text-base font-bold text-foreground">Riwayat Pengerjaan Siswa</h3>
                <p className="text-xs text-muted-foreground">Pantau seluruh riwayat pengerjaan siswa pada kuis yang Anda buat atau pandu</p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <select
                data-testid="history-quiz-filter"
                value={historyQuizFilter}
                onChange={(e) => setHistoryQuizFilter(e.target.value)}
                className="rounded-xl border border-input bg-background/80 px-3 py-2 text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary cursor-pointer"
              >
                <option value="">Semua Kuis ({quizzes.length})</option>
                {quizzes.map((q) => (
                  <option key={q.id} value={q.id}>{q.title}</option>
                ))}
              </select>

              <div className="relative sm:w-64">
                <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid="history-search-input"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Cari nama siswa / kelas / kuis..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-input bg-background/80 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              {(historyQuizFilter || historySearch) && (
                <button
                  type="button"
                  data-testid="btn-reset-history-filter"
                  onClick={() => {
                    setHistoryQuizFilter('');
                    setHistorySearch('');
                  }}
                  className="rounded-xl border border-border bg-background hover:bg-muted px-3 py-2 text-xs font-bold text-foreground transition cursor-pointer"
                >
                  Reset Filter
                </button>
              )}
            </div>
          </div>

          {/* 4 Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="glass-panel p-4 rounded-2xl flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <History className="h-5 w-5" />
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-muted-foreground">Total Pengerjaan</div>
                <div className="text-lg font-black text-foreground">{historySummary.totalAttempts}</div>
              </div>
            </div>
            <div className="glass-panel p-4 rounded-2xl flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-indigo-500/10 text-indigo-600 flex items-center justify-center shrink-0">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-muted-foreground">Siswa Unik</div>
                <div className="text-lg font-black text-foreground">{historySummary.uniqueStudents}</div>
              </div>
            </div>
            <div className="glass-panel p-4 rounded-2xl flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center shrink-0">
                <BarChart2 className="h-5 w-5" />
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-muted-foreground">Rata-rata Skor</div>
                <div className="text-lg font-black text-foreground">{historySummary.avgScore} Pts</div>
              </div>
            </div>
            <div className="glass-panel p-4 rounded-2xl flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0">
                <GraduationCap className="h-5 w-5" />
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-muted-foreground">Rata-rata Akurasi</div>
                <div className="text-lg font-black text-foreground">{historySummary.avgAccuracy}%</div>
              </div>
            </div>
          </div>

          {/* History Table / States */}
          <div className="glass-panel rounded-3xl border overflow-hidden">
            {historyLoading ? (
              <div className="p-12 text-center text-sm text-muted-foreground font-medium">
                Memuat riwayat pengerjaan siswa...
              </div>
            ) : historyError ? (
              <div className="p-10 text-center space-y-2">
                <AlertCircle className="h-8 w-8 text-destructive mx-auto" />
                <p className="text-sm font-bold text-destructive">{historyError}</p>
              </div>
            ) : filteredHistory.length === 0 ? (
              <div className="p-12 text-center text-sm text-muted-foreground font-semibold">
                {historyItems.length === 0
                  ? 'Belum ada riwayat pengerjaan siswa pada kuis Anda.'
                  : 'Tidak ada data riwayat yang sesuai dengan filter pencarian.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-muted/40 border-b border-border text-xs text-muted-foreground uppercase font-bold whitespace-nowrap">
                      <th className="px-4 py-3.5 sm:px-5">Siswa</th>
                      <th className="px-4 py-3.5 sm:px-5">Kuis</th>
                      <th className="px-4 py-3.5 sm:px-5">Waktu</th>
                      <th className="px-4 py-3.5 sm:px-5">Status</th>
                      <th className="px-4 py-3.5 sm:px-5">Hasil (B / S / K)</th>
                      <th className="px-4 py-3.5 sm:px-5">Akurasi</th>
                      <th className="px-4 py-3.5 sm:px-5 text-right">Skor</th>
                      <th className="px-4 py-3.5 sm:px-5 text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-xs font-semibold">
                    {filteredHistory.map((item) => (
                      <tr key={item.participant_id} className="hover:bg-muted/10 transition">
                        <td className="px-4 py-3.5 sm:px-5">
                          <button
                            type="button"
                            onClick={() => setHistorySearch(item.display_name)}
                            className="text-left hover:text-primary transition cursor-pointer"
                            title="Klik untuk memfilter siswa ini"
                          >
                            <div className="font-bold text-foreground">{item.display_name}</div>
                            <div className="text-[10px] text-muted-foreground font-medium">
                              {item.class_name ? `Kelas ${item.class_name}` : item.student_type}
                            </div>
                          </button>
                        </td>
                        <td className="px-4 py-3.5 sm:px-5">
                          <div className="font-bold text-foreground max-w-[200px] truncate">{item.quiz_title}</div>
                          <div className="text-[10px] text-muted-foreground uppercase">
                            Mode {item.quiz_mode}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 sm:px-5 text-muted-foreground whitespace-nowrap">
                          {new Date(item.joined_at).toLocaleDateString('id-ID', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="px-4 py-3.5 sm:px-5 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            item.is_completed
                              ? 'bg-emerald-500/10 text-emerald-600'
                              : 'bg-amber-500/10 text-amber-600'
                          }`}>
                            {item.is_completed ? 'Selesai' : 'Aktif'}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 sm:px-5 whitespace-nowrap">
                          <span className="text-emerald-600">{item.correct_count}B</span>
                          {' / '}
                          <span className="text-rose-600">{item.incorrect_count}S</span>
                          {' / '}
                          <span className="text-muted-foreground">{item.unanswered_count}K</span>
                        </td>
                        <td className="px-4 py-3.5 sm:px-5 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            item.accuracy >= 80 ? 'bg-green-500/10 text-green-600' :
                            item.accuracy >= 50 ? 'bg-yellow-500/10 text-yellow-600' :
                            'bg-red-500/10 text-red-600'
                          }`}>
                            {item.accuracy}%
                          </span>
                        </td>
                        <td className="px-4 py-3.5 sm:px-5 text-right font-black text-primary whitespace-nowrap">{item.score}</td>
                        <td className="px-4 py-3.5 sm:px-5 text-center whitespace-nowrap">
                          <button
                            type="button"
                            data-testid={`btn-history-detail-${item.participant_id}`}
                            onClick={() => navigate(`/teacher/analytics?id=${item.quiz_id}&session_id=${item.session_id}`)}
                            className="inline-flex items-center gap-1 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary px-3 py-1.5 min-h-[36px] text-[11px] font-bold transition cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Lihat Detail
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
        )}
        <p className="mt-12 text-center text-xs text-muted-foreground font-semibold">
          Untuk SDN 012 Babakan Ciparay dari Telkom University
        </p>
      </div>

      {/* Teacher Self-Service Change Password Modal */}
      {showChangePasswordModal && (
        <div
          data-testid="teacher-change-password-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
        >
          <div className="glass-panel w-full max-w-md rounded-3xl shadow-2xl border border-border bg-background overflow-hidden">
            <div className="flex items-center justify-between border-b border-border p-5 bg-card/50">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-primary" />
                <h3 className="text-sm font-black text-foreground">Ubah Kata Sandi Akun Guru</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowChangePasswordModal(false)}
                className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground transition"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>
            <form onSubmit={handleTeacherChangePassword} className="p-5 space-y-4 text-left">
              {changePassError && (
                <div className="rounded-xl border border-destructive/25 bg-destructive/10 p-3 text-xs font-semibold text-destructive">
                  {changePassError}
                </div>
              )}
              <div>
                <label className="block text-[10px] font-bold text-muted-foreground uppercase mb-1">
                  Kata Sandi Saat Ini
                </label>
                <input
                  data-testid="teacher-current-password"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Masukkan kata sandi saat ini"
                  required
                  className="w-full rounded-2xl border border-border bg-background/50 px-4 py-2.5 text-xs outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-muted-foreground uppercase mb-1">
                  Kata Sandi Baru
                </label>
                <input
                  data-testid="teacher-new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  minLength={6}
                  required
                  className="w-full rounded-2xl border border-border bg-background/50 px-4 py-2.5 text-xs outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-muted-foreground uppercase mb-1">
                  Konfirmasi Kata Sandi Baru
                </label>
                <input
                  data-testid="teacher-confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ulangi kata sandi baru"
                  minLength={6}
                  required
                  className="w-full rounded-2xl border border-border bg-background/50 px-4 py-2.5 text-xs outline-none focus:border-primary"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowChangePasswordModal(false)}
                  className="flex-1 py-2.5 rounded-2xl border border-border bg-card hover:bg-accent text-xs font-semibold transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  data-testid="btn-submit-teacher-change-password"
                  disabled={changingPassword}
                  className="flex-1 py-2.5 rounded-2xl bg-primary hover:bg-primary/95 text-primary-foreground text-xs font-bold shadow transition disabled:opacity-50"
                >
                  {changingPassword ? 'Menyimpan...' : 'Simpan Kata Sandi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
