import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '@/features/auth/stores/auth-store';
import { QuizService } from '@/features/quiz/services/quiz.service';
import { SessionService } from '@/features/session/services/session.service';
import { ParticipantService } from '@/features/participant/services/participant.service';
import { QuestionService } from '@/features/question/services/question.service';
import { AnswerService } from '@/features/answer/services/answer.service';
import type { Quiz, Answer, Option, Participant, Question, QuizSession } from '@/types';
import { exportToCSV, exportToPDF, exportToExcel } from '@/shared/utils/export';
import { showError } from '@/shared/utils/swal';
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip } from 'recharts';
import {
  ArrowLeft, FileSpreadsheet, FileText, CheckCircle, XCircle, Award,
  Users, BarChart3, Calculator, CheckCircle2, HelpCircle, Layers, Calendar,
  ShieldAlert, FileQuestion, AlertTriangle, Eye, Search, X, Clock
} from 'lucide-react';
import { AppShell } from '@/shared/components/app-shell';
import { buildModuleNavItems } from '@/shared/utils/module-nav';
import { useNavigation } from '@/shared/hooks/useNavigation';
import { getParticipantRealName, getParticipantNickname } from '@/shared/utils/participant-name';

export type AnalyticsState = 'loading' | 'success' | 'empty' | 'access_denied' | 'not_found' | 'unauthorized' | 'error';

interface ErrorInfo {
  title: string;
  message: string;
  status?: number;
}

export interface StudentAnswerDetail {
  questionNumber: number;
  questionId: string;
  questionText: string;
  questionType: string;
  studentAnswer: string;
  correctAnswer: string;
  status: 'correct' | 'incorrect' | 'timeout' | 'unanswered';
  scoreAwarded: number;
  responseTimeSec: number | null;
}

interface StudentStat {
  participantId: string;
  rank: number;
  name: string;
  nickname?: string | null;
  className?: string | null;
  score: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  accuracy: number;
  isCompleted: boolean;
  violationCount: number;
  studentType: 'Akun Terdaftar' | 'Tamu';
  answers: StudentAnswerDetail[];
}

function buildStudentAnswerDetails(
  questions: Question[],
  allOptions: Option[],
  participantAnswers: Answer[],
  questionStatus?: Record<string, string> | null
): StudentAnswerDetail[] {
  const answerByQid = new Map<string, Answer>();
  for (const ans of participantAnswers) {
    answerByQid.set(ans.question_id, ans);
  }

  return questions.map((q, idx) => {
    const qType = q.question_type || 'multiple_choice';
    const qOptions = allOptions.filter(o => o.question_id === q.id);
    const optById = new Map<string, { label: string; option: Option }>();
    const correctParts: string[] = [];

    qOptions.forEach((opt, optIdx) => {
      const label = String.fromCharCode(65 + optIdx);
      optById.set(opt.id, { label, option: opt });
      if (qType === 'matching') {
        if (opt.match_text) {
          correctParts.push(`${opt.option_text} -> ${opt.match_text}`);
        }
      } else if (opt.is_correct) {
        correctParts.push(`${label}. ${opt.option_text}`);
      }
    });

    const correctAnswer = correctParts.length > 0 ? correctParts.join('; ') : '-';
    const ans = answerByQid.get(q.id);
    const qSt = questionStatus?.[q.id];

    if (!ans) {
      return {
        questionNumber: idx + 1,
        questionId: q.id,
        questionText: q.question_text,
        questionType: qType,
        studentAnswer: '-',
        correctAnswer,
        status: qSt === 'timeout' ? 'timeout' : 'unanswered',
        scoreAwarded: 0,
        responseTimeSec: null,
      };
    }

    let studentAnswer = 'Tidak Dijawab';
    let hasSelection = false;

    if (qType === 'multiple_answer') {
      const ids = ans.selected_option_ids || [];
      if (ids.length > 0) {
        hasSelection = true;
        studentAnswer = ids
          .map(id => {
            const found = optById.get(id);
            return found ? `${found.label}. ${found.option.option_text}` : id;
          })
          .join('; ');
      }
    } else if (qType === 'matching') {
      const matches = ans.matching_answers || {};
      const entries = Object.entries(matches);
      if (entries.length > 0) {
        hasSelection = true;
        studentAnswer = entries
          .map(([optId, matchVal]) => {
            const found = optById.get(optId);
            const left = found ? found.option.option_text : optId;
            return `${left} -> ${matchVal}`;
          })
          .join('; ');
      }
    } else if (ans.selected_option_id) {
      hasSelection = true;
      const found = optById.get(ans.selected_option_id);
      studentAnswer = found ? `${found.label}. ${found.option.option_text}` : ans.selected_option_id;
    }

    const status: StudentAnswerDetail['status'] = !hasSelection
      ? (qSt === 'timeout' ? 'timeout' : 'unanswered')
      : ans.is_correct
        ? 'correct'
        : 'incorrect';

    return {
      questionNumber: idx + 1,
      questionId: q.id,
      questionText: q.question_text,
      questionType: qType,
      studentAnswer: hasSelection ? studentAnswer : '-',
      correctAnswer,
      status,
      scoreAwarded: ans.score_awarded || 0,
      responseTimeSec: Number(((ans.response_time_ms || 0) / 1000).toFixed(1)),
    };
  });
}

interface QuestionStat {
  questionText: string;
  correctCount: number;
  totalAnswers: number;
  correctPercent: number;
}

interface OptionDistribution {
  id: string;
  label: string; // 'A', 'B', 'C', 'D'
  text: string;
  isCorrect: boolean;
  count: number;
  percentage: number;
}

interface QuestionDistribution {
  questionId: string;
  questionIndex: number;
  questionText: string;
  questionType: string;
  totalParticipants: number;
  totalResponses: number;
  unansweredCount: number;
  unansweredPercent: number;
  options: OptionDistribution[];
}

export const Analytics: React.FC = () => {
  const navigate = useNavigate();
  const { goToDashboard } = useNavigation();
  const [searchParams, setSearchParams] = useSearchParams();
  const quizIdParam = searchParams.get('id');
  const sessionIdParam = searchParams.get('session_id') || searchParams.get('sessionId');
  const { isMock, profile, signOut } = useAuthStore();

  const handleLogout = async () => {
    await signOut();
    navigate('/login');
  };

  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [quizSessions, setQuizSessions] = useState<QuizSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>(sessionIdParam || '');
  const [studentStats, setStudentStats] = useState<StudentStat[]>([]);
  const [questionStats, setQuestionStats] = useState<QuestionStat[]>([]);
  const [questionDistributions, setQuestionDistributions] = useState<QuestionDistribution[]>([]);
  const [averageScore, setAverageScore] = useState<number | null>(null);
  const [validCompletedCount, setValidCompletedCount] = useState<number>(0);
  const [loading, setLoading] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<StudentStat | null>(null);
  const [analyticsState, setAnalyticsState] = useState<AnalyticsState>('loading');
  const [errorInfo, setErrorInfo] = useState<ErrorInfo | null>(null);

  // Generate realistic dummy data for mock analytics
  const generateMockAnalytics = () => {
    const students = [
      { id: 'mock-p1', name: 'Ani Wijaya', score: 380, correct: 4, incorrect: 0 },
      { id: 'mock-p2', name: 'Budi Santoso', score: 320, correct: 3, incorrect: 1 },
      { id: 'mock-p3', name: 'Dedi Kurniawan', score: 290, correct: 3, incorrect: 1 },
      { id: 'mock-p4', name: 'Siti Rahma', score: 210, correct: 2, incorrect: 2 },
      { id: 'mock-p5', name: 'Joko Susilo', score: 180, correct: 2, incorrect: 2 },
      { id: 'mock-p6', name: 'Rini Astuti', score: 90, correct: 1, incorrect: 3 }
    ];

    const stats: StudentStat[] = students
      .sort((a, b) => b.score - a.score)
      .map((s, idx) => ({
        participantId: s.id,
        rank: idx + 1,
        name: s.name,
        score: s.score,
        correct: s.correct,
        incorrect: s.incorrect,
        unanswered: 0,
        accuracy: Math.round((s.correct / (s.correct + s.incorrect)) * 100),
        isCompleted: true,
        violationCount: 0,
        studentType: 'Akun Terdaftar',
        answers: [
          {
            questionNumber: 1,
            questionId: 'mock-q1',
            questionText: 'Rumus Teorema Pythagoras untuk segitiga siku-siku adalah...',
            questionType: 'multiple_choice',
            studentAnswer: s.correct >= 1 ? 'A. a² + b² = c²' : 'B. a + b = c',
            correctAnswer: 'A. a² + b² = c²',
            status: s.correct >= 1 ? 'correct' : 'incorrect',
            scoreAwarded: s.correct >= 1 ? 100 : 0,
            responseTimeSec: 4.2,
          },
          {
            questionNumber: 2,
            questionId: 'mock-q2',
            questionText: 'Bentuk umum persamaan kuadrat adalah...',
            questionType: 'multiple_choice',
            studentAnswer: s.correct >= 2 ? 'A. ax² + bx + c = 0' : 'B. ax + b = 0',
            correctAnswer: 'A. ax² + bx + c = 0',
            status: s.correct >= 2 ? 'correct' : 'incorrect',
            scoreAwarded: s.correct >= 2 ? 100 : 0,
            responseTimeSec: 6.5,
          },
        ],
      }));

    const totalScore = students.reduce((sum, s) => sum + s.score, 0);
    const avgScore = Math.round((totalScore / students.length) * 10) / 10;
    setAverageScore(avgScore);
    setValidCompletedCount(students.length);

    const qStats: QuestionStat[] = [
      { questionText: 'Soal #1: Rumus Pythagoras', correctCount: 5, totalAnswers: 6, correctPercent: 83 },
      { questionText: 'Soal #2: Persamaan Kuadrat', correctCount: 4, totalAnswers: 6, correctPercent: 66 },
      { questionText: 'Soal #3: Monumen Terkenal', correctCount: 3, totalAnswers: 6, correctPercent: 50 },
      { questionText: 'Soal #4: Genre Musik Instrumen', correctCount: 3, totalAnswers: 6, correctPercent: 50 },
    ];

    const mockDistributions: QuestionDistribution[] = [
      {
        questionId: 'mock-q1',
        questionIndex: 1,
        questionText: 'Rumus Teorema Pythagoras untuk segitiga siku-siku adalah...',
        questionType: 'multiple_choice',
        totalParticipants: 6,
        totalResponses: 6,
        unansweredCount: 0,
        unansweredPercent: 0,
        options: [
          { id: 'opt-1', label: 'A', text: 'a² + b² = c²', isCorrect: true, count: 5, percentage: 83.3 },
          { id: 'opt-2', label: 'B', text: 'a + b = c', isCorrect: false, count: 1, percentage: 16.7 },
          { id: 'opt-3', label: 'C', text: 'a² - b² = c²', isCorrect: false, count: 0, percentage: 0 },
          { id: 'opt-4', label: 'D', text: 'a × b = c', isCorrect: false, count: 0, percentage: 0 },
        ]
      },
      {
        questionId: 'mock-q2',
        questionIndex: 2,
        questionText: 'Bentuk umum persamaan kuadrat adalah...',
        questionType: 'multiple_choice',
        totalParticipants: 6,
        totalResponses: 6,
        unansweredCount: 0,
        unansweredPercent: 0,
        options: [
          { id: 'opt-5', label: 'A', text: 'ax² + bx + c = 0', isCorrect: true, count: 4, percentage: 66.7 },
          { id: 'opt-6', label: 'B', text: 'ax + b = 0', isCorrect: false, count: 2, percentage: 33.3 },
          { id: 'opt-7', label: 'C', text: 'ax³ + bx² + c = 0', isCorrect: false, count: 0, percentage: 0 },
        ]
      }
    ];

    setStudentStats(stats);
    setQuestionStats(qStats);
    setQuestionDistributions(mockDistributions);
  };

  useEffect(() => {
    const loadAnalyticsData = async () => {
      if (!profile?.id) return;
      setLoading(true);
      setAnalyticsState('loading');
      setErrorInfo(null);

      if (isMock) {
        const allQuizzes: Quiz[] = JSON.parse(localStorage.getItem('quizzes') || '[]');
        const current = allQuizzes.find(q => q.id === (quizIdParam || 'mock-quiz'));
        if (!current) {
          setAnalyticsState('not_found');
          setErrorInfo({
            title: 'Kuis Tidak Ditemukan',
            message: 'Kuis tidak ditemukan dalam penyimpanan data lokal.',
            status: 404
          });
          setLoading(false);
          return;
        }

        if (current.teacher_id !== profile?.id && profile?.role !== 'admin') {
          setAnalyticsState('access_denied');
          setErrorInfo({
            title: 'Akses Ditolak',
            message: 'Anda tidak memiliki izin untuk melihat analitik kuis ini.',
            status: 403
          });
          setLoading(false);
          return;
        }

        setQuiz(current);
        generateMockAnalytics();
        setAnalyticsState('success');
        setLoading(false);
        return;
      }

      // Online API flow
      try {
        let activeQuizId = quizIdParam;
        let resolvedSession: QuizSession | null = null;

        // If no quizId in URL but sessionId is present, load session first
        if (!activeQuizId && sessionIdParam) {
          const sRes = await SessionService.getSession(sessionIdParam);
          if (!sRes.success || !sRes.data) {
            const is403 = sRes.status === 403 ||
              (typeof sRes.error === 'string' && (
                sRes.error.toLowerCase().includes('akses ditolak') ||
                sRes.error.toLowerCase().includes('tidak memiliki izin') ||
                sRes.error.toLowerCase().includes('forbidden')
              ));
            if (is403) {
              setAnalyticsState('access_denied');
              setErrorInfo({
                title: 'Akses Ditolak',
                message: 'Anda tidak memiliki izin untuk melihat analitik kuis ini.',
                status: 403
              });
              setLoading(false);
              return;
            }
            if (sRes.status === 401) {
              setAnalyticsState('unauthorized');
              navigate('/login');
              return;
            }
            if (sRes.status === 404) {
              setAnalyticsState('not_found');
              setErrorInfo({
                title: 'Sesi Tidak Ditemukan',
                message: 'Sesi kuis tidak ditemukan.',
                status: 404
              });
              setLoading(false);
              return;
            }
            setAnalyticsState('error');
            setErrorInfo({
              title: 'Terjadi Kesalahan Server',
              message: typeof sRes.error === 'string' ? sRes.error : 'Gagal memuat sesi kuis.',
              status: sRes.status || 500
            });
            setLoading(false);
            return;
          }

          resolvedSession = sRes.data;
          activeQuizId = sRes.data.quiz_id;
        }

        if (!activeQuizId) {
          setAnalyticsState('not_found');
          setErrorInfo({
            title: 'Kuis Tidak Ditemukan',
            message: 'ID kuis atau ID sesi wajib disertakan.',
            status: 404
          });
          setLoading(false);
          return;
        }

        const quizRes = await QuizService.getQuizById(activeQuizId);
        if (!quizRes.success || !quizRes.data) {
          const is403 = quizRes.status === 403 ||
            (typeof quizRes.error === 'string' && (
              quizRes.error.toLowerCase().includes('akses ditolak') ||
              quizRes.error.toLowerCase().includes('tidak memiliki izin') ||
              quizRes.error.toLowerCase().includes('forbidden')
            ));
          if (is403) {
            setAnalyticsState('access_denied');
            setErrorInfo({
              title: 'Akses Ditolak',
              message: 'Anda tidak memiliki izin untuk melihat analitik kuis ini.',
              status: 403
            });
            setLoading(false);
            return;
          }
          if (quizRes.status === 401) {
            setAnalyticsState('unauthorized');
            navigate('/login');
            return;
          }
          if (quizRes.status === 404) {
            setAnalyticsState('not_found');
            setErrorInfo({
              title: 'Kuis Tidak Ditemukan',
              message: 'Kuis yang dicari tidak ditemukan.',
              status: 404
            });
            setLoading(false);
            return;
          }
          setAnalyticsState('error');
          setErrorInfo({
            title: 'Terjadi Kesalahan Server',
            message: typeof quizRes.error === 'string' ? quizRes.error : 'Gagal memuat data kuis.',
            status: quizRes.status || 500
          });
          setLoading(false);
          return;
        }

        const quizData = quizRes.data;
        if (profile?.role !== 'admin' && quizData.teacher_id !== profile?.id) {
          setAnalyticsState('access_denied');
          setErrorInfo({
            title: 'Akses Ditolak',
            message: 'Anda tidak memiliki izin untuk melihat analitik kuis ini.',
            status: 403
          });
          setLoading(false);
          return;
        }
        setQuiz(quizData as Quiz);

        // Fetch all sessions for this quiz
        const sessionsRes = await SessionService.getSessionsByQuizId(activeQuizId);
        if (!sessionsRes.success) {
          const is403 = sessionsRes.status === 403 ||
            (typeof sessionsRes.error === 'string' && (
              sessionsRes.error.toLowerCase().includes('akses ditolak') ||
              sessionsRes.error.toLowerCase().includes('tidak memiliki izin') ||
              sessionsRes.error.toLowerCase().includes('forbidden')
            ));
          if (is403) {
            setAnalyticsState('access_denied');
            setErrorInfo({
              title: 'Akses Ditolak',
              message: 'Anda tidak memiliki izin untuk melihat analitik kuis ini.',
              status: 403
            });
            setLoading(false);
            return;
          }
        }

        const allSessions = sessionsRes.data || [];
        setQuizSessions(allSessions);

        // Determine target session
        let targetSession: QuizSession | null = resolvedSession;
        if (!targetSession && sessionIdParam) {
          targetSession = allSessions.find(s => s.id === sessionIdParam) || null;
        }
        if (!targetSession && allSessions.length > 0) {
          targetSession = allSessions[0]; // default to latest session
        }

        const currentSessionId = targetSession ? targetSession.id : (sessionIdParam || '');
        setSelectedSessionId(currentSessionId);

        if (!currentSessionId) {
          setStudentStats([]);
          setQuestionStats([]);
          setQuestionDistributions([]);
          setAverageScore(null);
          setValidCompletedCount(0);
          setAnalyticsState('empty');
          setLoading(false);
          return;
        }

        // Fetch participants strictly for this session (prevents cross-session contamination)
        const participantsRes = await ParticipantService.getParticipants(currentSessionId);
        const rawParticipants = participantsRes.data || [];

        // Deduplicate participants
        const seenPartKeys = new Set<string>();
        const participants: Participant[] = [];
        for (const p of rawParticipants) {
          const key = p.student_id ? `student_${p.student_id}` : `part_${p.id}`;
          if (!seenPartKeys.has(key)) {
            seenPartKeys.add(key);
            participants.push(p);
          }
        }

        if (participants.length === 0) {
          setStudentStats([]);
          setQuestionStats([]);
          setQuestionDistributions([]);
          setAverageScore(null);
          setValidCompletedCount(0);
          setAnalyticsState('empty');
          setLoading(false);
          return;
        }

        // Fetch questions for this quiz
        const questionsRes = await QuestionService.getQuestions(activeQuizId);
        const questions = questionsRes.data || [];
        const qIds = questions.map(q => q.id);

        // Fetch options for all questions
        let allOptions: Option[] = [];
        if (qIds.length > 0) {
          const optionsRes = await QuestionService.getOptionsForQuestions(qIds);
          allOptions = optionsRes.data || [];
        }

        // Fetch answers for this session (enforces session ownership on backend)
        let activeAnswers: Answer[] = [];
        const answersRes = await AnswerService.getAnswersForSession(currentSessionId);
        if (!answersRes.success) {
          const is403 = answersRes.status === 403 ||
            (typeof answersRes.error === 'string' && (
              answersRes.error.toLowerCase().includes('akses ditolak') ||
              answersRes.error.toLowerCase().includes('forbidden')
            ));
          if (is403) {
            setAnalyticsState('access_denied');
            setErrorInfo({
              title: 'Akses Ditolak',
              message: 'Anda tidak memiliki izin untuk melihat jawaban peserta kuis ini.',
              status: 403
            });
            setLoading(false);
            return;
          }
        } else {
          activeAnswers = (answersRes.data as Answer[]) || [];
        }

        // 1. FITUR A: Hitung Rata-rata Nilai Peserta
        // Peserta relevan dengan hasil final: is_completed === true atau sesi telah completed/finished
        const sessionIsDone = targetSession?.status === 'completed' || targetSession?.current_stage === 'finished';
        const finalParticipants = participants.filter(p => !!p.is_completed || sessionIsDone);

        if (finalParticipants.length > 0) {
          const totalScore = finalParticipants.reduce((sum, p) => sum + (Number(p.score) || 0), 0);
          const rawAvg = totalScore / finalParticipants.length;
          const roundedAvg = Math.round(rawAvg * 10) / 10;
          setAverageScore(roundedAvg);
          setValidCompletedCount(finalParticipants.length);
        } else {
          setAverageScore(null); // Menampilkan '—'
          setValidCompletedCount(0);
        }

        // 2. Hasil Penilaian Individu Siswa & Detail Jawaban (Tabel + Modal)
        const stats: StudentStat[] = participants.map(p => {
          const pAnswers = activeAnswers.filter(a => a.participant_id === p.id);
          const answerDetails = buildStudentAnswerDetails(
            questions,
            allOptions,
            pAnswers,
            p.question_status as Record<string, string> | undefined
          );
          const correct = answerDetails.filter(d => d.status === 'correct').length;
          const incorrect = answerDetails.filter(d => d.status === 'incorrect').length;
          const unanswered = questions.length > 0
            ? Math.max(0, questions.length - (correct + incorrect))
            : 0;
          const total = questions.length > 0 ? questions.length : (pAnswers.length || 1);

          return {
            participantId: p.id,
            rank: 0,
            name: getParticipantRealName(p),
            nickname: getParticipantNickname(p),
            className: p.class_name || null,
            score: p.score,
            correct,
            incorrect,
            unanswered,
            accuracy: Math.round((correct / total) * 100),
            isCompleted: !!p.is_completed,
            violationCount: Number(p.violation_count) || 0,
            studentType: (p.student_id ? 'Akun Terdaftar' : 'Tamu') as 'Akun Terdaftar' | 'Tamu',
            answers: answerDetails,
          };
        })
          .sort((a, b) => b.score - a.score)
          .map((s, idx) => ({ ...s, rank: idx + 1 }));

        setStudentStats(stats);

        // 3. Persentase Akurasi per Soal (Bar chart)
        const qStats: QuestionStat[] = questions.map((q, idx) => {
          const qAnswers = activeAnswers.filter(a => a.question_id === q.id);
          const correct = qAnswers.filter(a => a.is_correct).length;
          const total = qAnswers.length || 1;

          return {
            questionText: `Soal #${idx + 1}: ${q.question_text.slice(0, 30)}...`,
            correctCount: correct,
            totalAnswers: qAnswers.length,
            correctPercent: Math.round((correct / total) * 100)
          };
        });

        setQuestionStats(qStats);

        // 4. FITUR B: Sebaran Pilihan Jawaban per Soal
        const distributions: QuestionDistribution[] = questions.map((q, idx) => {
          const qOptions = allOptions.filter(o => o.question_id === q.id);
          const rawQAnswers = activeAnswers.filter(a => a.question_id === q.id);

          // Deduplicate answers per participant for this question
          const participantAnswerMap = new Map<string, Answer>();
          for (const a of rawQAnswers) {
            participantAnswerMap.set(a.participant_id, a);
          }

          const optionCounts: Record<string, number> = {};
          qOptions.forEach(opt => {
            optionCounts[opt.id] = 0;
          });

          let unansweredCount = 0;
          let totalResponses = 0;

          participants.forEach(p => {
            const ans = participantAnswerMap.get(p.id);
            if (!ans) {
              unansweredCount++;
              return;
            }

            if (q.question_type === 'multiple_answer') {
              const ids = ans.selected_option_ids || [];
              if (ids.length === 0) {
                unansweredCount++;
              } else {
                totalResponses++;
                ids.forEach(optId => {
                  if (optionCounts[optId] !== undefined) {
                    optionCounts[optId]++;
                  }
                });
              }
            } else if (q.question_type === 'matching') {
              const matches = ans.matching_answers || {};
              const matchKeys = Object.keys(matches);
              if (matchKeys.length === 0) {
                unansweredCount++;
              } else {
                totalResponses++;
                qOptions.forEach(opt => {
                  if (matches[opt.id] && matches[opt.id] === opt.match_text && optionCounts[opt.id] !== undefined) {
                    optionCounts[opt.id]++;
                  }
                });
              }
            } else {
              const optId = ans.selected_option_id;
              if (!optId || optionCounts[optId] === undefined) {
                unansweredCount++;
              } else {
                totalResponses++;
                optionCounts[optId]++;
              }
            }
          });

          const denominator = participants.length;

          const mappedOptions: OptionDistribution[] = qOptions.map((opt, optIdx) => {
            const count = optionCounts[opt.id] || 0;
            const percentage = denominator > 0 ? Math.round((count / denominator) * 1000) / 10 : 0;
            return {
              id: opt.id,
              label: String.fromCharCode(65 + optIdx),
              text: opt.option_text,
              isCorrect: !!opt.is_correct,
              count,
              percentage,
            };
          });

          const unansweredPercent = denominator > 0 ? Math.round((unansweredCount / denominator) * 1000) / 10 : 0;

          return {
            questionId: q.id,
            questionIndex: idx + 1,
            questionText: q.question_text,
            questionType: q.question_type || 'multiple_choice',
            totalParticipants: denominator,
            totalResponses,
            unansweredCount,
            unansweredPercent,
            options: mappedOptions,
          };
        });

        setQuestionDistributions(distributions);
        setAnalyticsState('success');
      } catch (err: unknown) {
        console.error('Error fetching analytics:', err);
        const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem saat memproses data analitik.';
        setAnalyticsState('error');
        setErrorInfo({
          title: 'Terjadi Kesalahan Server',
          message: msg,
          status: 500
        });
      } finally {
        setLoading(false);
      }
    };

    loadAnalyticsData();
  }, [quizIdParam, sessionIdParam, profile?.id]);

  const handleSessionChange = (newSessionId: string) => {
    setSelectedStudent(null);
    setSelectedSessionId(newSessionId);
    if (quiz) {
      setSearchParams({ id: quiz.id, session_id: newSessionId });
    }
  };

  const getStatusTextId = (status: StudentAnswerDetail['status']): string => {
    if (status === 'correct') return 'Benar';
    if (status === 'incorrect') return 'Salah';
    if (status === 'timeout') return 'Timeout';
    return 'Tidak Dijawab';
  };

  const buildFilenameSlug = (raw: string) =>
    raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'kuis';

  const handleExportCSV = () => {
    if (!quiz) return;
    const filename = `hasil-jawaban-${buildFilenameSlug(quiz.title)}`;
    const maxQ = studentStats.reduce((max, s) => Math.max(max, s.answers.length), 0);
    const questionHeaders = Array.from({ length: maxQ }, (_, i) => `Soal ${i + 1}`);
    const headers = [
      'Peringkat', 'Nama Murid', 'Skor Total', 'Jawaban Benar', 'Jawaban Salah',
      'Tidak Dijawab', 'Akurasi (%)', ...questionHeaders
    ];
    const rows = studentStats.map(s => [
      s.rank.toString(),
      s.name,
      s.score.toString(),
      s.correct.toString(),
      s.incorrect.toString(),
      s.unanswered.toString(),
      `${s.accuracy}%`,
      ...Array.from({ length: maxQ }, (_, i) => {
        const ans = s.answers[i];
        if (!ans) return '-';
        const label = getStatusTextId(ans.status);
        return ans.studentAnswer && ans.studentAnswer !== '-'
          ? `${ans.studentAnswer} (${label})`
          : label;
      })
    ]);

    exportToCSV(filename, headers, rows);
  };

  const handleExportExcel = async () => {
    if (!quiz) return;
    const filename = `hasil-jawaban-${buildFilenameSlug(quiz.title)}`;
    if (isMock || !selectedSessionId) {
      const headers = ['Peringkat', 'Nama Murid', 'Skor Total', 'Jawaban Benar', 'Jawaban Salah', 'Tidak Dijawab', 'Akurasi (%)'];
      const rows = studentStats.map(s => [
        s.rank.toString(),
        s.name,
        s.score.toString(),
        s.correct.toString(),
        s.incorrect.toString(),
        s.unanswered.toString(),
        `${s.accuracy}%`
      ]);
      exportToExcel(filename, headers, rows);
      return;
    }

    setExportingExcel(true);
    try {
      const res = await AnswerService.downloadSessionResultsExcel(selectedSessionId, filename);
      if (!res.success) {
        await showError('Gagal Ekspor Excel', res.error || 'Gagal mengunduh berkas Excel hasil kuis.');
      }
    } finally {
      setExportingExcel(false);
    }
  };

  const handleExportPDF = () => {
    if (!quiz) return;
    const filename = `hasil-evaluasi-${buildFilenameSlug(quiz.title)}`;
    const title = `Hasil Evaluasi: ${quiz.title}`;
    const activeSess = quizSessions.find(s => s.id === selectedSessionId);
    const pinLabel = activeSess?.pin_code || quiz.pin_code || '—';
    const subtitle = `PIN Sesi: ${pinLabel} | Total Peserta: ${studentStats.length} Siswa | Rata-rata Akurasi: ${avgAccuracy}%`;
    const headers = ['Peringkat', 'Nama Murid', 'Skor Total', 'Benar', 'Salah', 'Tidak Dijawab', 'Akurasi'];
    const rows = studentStats.map(s => [
      s.rank.toString(),
      s.name,
      s.score.toString(),
      s.correct.toString(),
      s.incorrect.toString(),
      s.unanswered.toString(),
      `${s.accuracy}%`
    ]);

    exportToPDF(filename, title, headers, rows, subtitle);
  };

  const handleExportStudentExcel = async (student: StudentStat) => {
    if (!quiz) return;
    const filename = `jawaban-${buildFilenameSlug(student.name)}-${buildFilenameSlug(quiz.title)}`;
    if (isMock || !selectedSessionId) {
      const headers = ['No', 'Pertanyaan', 'Tipe', 'Jawaban Siswa', 'Kunci Jawaban', 'Status', 'Skor', 'Waktu (dtk)'];
      const rows = student.answers.map(a => [
        a.questionNumber.toString(),
        a.questionText,
        a.questionType,
        a.studentAnswer,
        a.correctAnswer,
        getStatusTextId(a.status),
        a.scoreAwarded.toString(),
        a.responseTimeSec !== null ? a.responseTimeSec.toString() : '-'
      ]);
      exportToExcel(filename, headers, rows);
      return;
    }

    setExportingExcel(true);
    try {
      const res = await AnswerService.downloadSessionResultsExcel(selectedSessionId, filename, student.participantId);
      if (!res.success) {
        await showError('Gagal Ekspor Excel', res.error || 'Gagal mengunduh jawaban siswa.');
      }
    } finally {
      setExportingExcel(false);
    }
  };

  const handleExportStudentPDF = (student: StudentStat) => {
    if (!quiz) return;
    const filename = `jawaban-${buildFilenameSlug(student.name)}-${buildFilenameSlug(quiz.title)}`;
    const title = `Detail Jawaban Siswa: ${student.name}`;
    const subtitle = `Kuis: ${quiz.title} | Skor: ${student.score} Pts | Benar: ${student.correct} | Salah: ${student.incorrect} | Tidak Dijawab: ${student.unanswered} | Akurasi: ${student.accuracy}%`;
    const headers = ['No', 'Pertanyaan', 'Jawaban Siswa', 'Kunci Jawaban', 'Status', 'Skor', 'Waktu'];
    const rows = student.answers.map(a => [
      a.questionNumber.toString(),
      a.questionText,
      a.studentAnswer,
      a.correctAnswer,
      getStatusTextId(a.status),
      a.scoreAwarded.toString(),
      a.responseTimeSec !== null ? `${a.responseTimeSec} dtk` : '-'
    ]);
    exportToPDF(filename, title, headers, rows, subtitle);
  };

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return studentStats;
    return studentStats.filter(
      s => s.name.toLowerCase().includes(q) || (s.nickname && s.nickname.toLowerCase().includes(q))
    );
  }, [studentStats, searchQuery]);

  const avgAccuracy = Math.round(studentStats.reduce((acc, curr) => acc + curr.accuracy, 0) / (studentStats.length || 1));

  if (loading || analyticsState === 'loading') {
    return (
      <div data-testid="loading-container" className="flex h-screen items-center justify-center bg-mesh">
        <div className="text-center space-y-4">
          <div data-testid="loading-spinner" className="h-10 w-10 animate-spin border-4 border-primary border-t-transparent rounded-full mx-auto" />
          <p className="text-sm text-muted-foreground font-medium">Memuat data analitik kuis...</p>
        </div>
      </div>
    );
  }

  if (analyticsState === 'access_denied') {
    return (
      <div className="min-h-screen p-6 bg-mesh flex flex-col justify-center">
        <div
          data-testid="access-denied-container"
          className="flex flex-col items-center justify-center p-8 max-w-lg mx-auto text-center animate-fade-in my-12"
        >
          <div className="h-20 w-20 rounded-3xl flex items-center justify-center mb-6 shadow-xl bg-rose-500/10 text-rose-500 border border-rose-500/20 shadow-rose-500/5">
            <ShieldAlert className="h-10 w-10 animate-bounce" />
          </div>

          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold mb-3 tracking-wide uppercase bg-muted text-muted-foreground border border-border">
            HTTP 403
          </div>

          <h2 data-testid="error-title" className="text-2xl font-black text-foreground mb-2">
            {errorInfo?.title || 'Akses Ditolak'}
          </h2>
          <p data-testid="error-message" className="text-sm text-muted-foreground leading-relaxed mb-8 max-w-md">
            {errorInfo?.message || 'Anda tidak memiliki izin untuk melihat analitik kuis ini.'}
          </p>

          <div className="flex flex-col sm:flex-row gap-3 w-full max-w-xs">
            <button
              data-testid="btn-back-dashboard"
              type="button"
              onClick={() => goToDashboard()}
              className="w-full py-3.5 px-5 rounded-2xl bg-primary text-primary-foreground font-bold text-sm hover:opacity-90 transition shadow-lg shadow-primary/20 cursor-pointer"
            >
              Kembali ke Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (analyticsState === 'not_found') {
    return (
      <div className="min-h-screen p-6 bg-mesh flex flex-col justify-center">
        <div
          data-testid="not-found-container"
          className="flex flex-col items-center justify-center p-8 max-w-lg mx-auto text-center animate-fade-in my-12"
        >
          <div className="h-20 w-20 rounded-3xl flex items-center justify-center mb-6 shadow-xl bg-amber-500/10 text-amber-500 border border-amber-500/20 shadow-amber-500/5">
            <FileQuestion className="h-10 w-10 animate-pulse" />
          </div>

          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold mb-3 tracking-wide uppercase bg-muted text-muted-foreground border border-border">
            HTTP 404
          </div>

          <h2 data-testid="error-title" className="text-2xl font-black text-foreground mb-2">
            {errorInfo?.title || 'Kuis Tidak Ditemukan'}
          </h2>
          <p data-testid="error-message" className="text-sm text-muted-foreground leading-relaxed mb-8 max-w-md">
            {errorInfo?.message || 'Kuis atau sesi kuis yang dicari tidak ditemukan.'}
          </p>

          <div className="flex flex-col sm:flex-row gap-3 w-full max-w-xs">
            <button
              data-testid="btn-back-dashboard"
              type="button"
              onClick={() => goToDashboard()}
              className="w-full py-3.5 px-5 rounded-2xl bg-primary text-primary-foreground font-bold text-sm hover:opacity-90 transition shadow-lg shadow-primary/20 cursor-pointer"
            >
              Kembali ke Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (analyticsState === 'error') {
    return (
      <div className="min-h-screen p-6 bg-mesh flex flex-col justify-center">
        <div
          data-testid="error-container"
          className="flex flex-col items-center justify-center p-8 max-w-lg mx-auto text-center animate-fade-in my-12"
        >
          <div className="h-20 w-20 rounded-3xl flex items-center justify-center mb-6 shadow-xl bg-destructive/10 text-destructive border border-destructive/20 shadow-destructive/5">
            <AlertTriangle className="h-10 w-10 animate-pulse" />
          </div>

          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold mb-3 tracking-wide uppercase bg-muted text-muted-foreground border border-border">
            {errorInfo?.status ? `HTTP ${errorInfo.status}` : 'HTTP 500'}
          </div>

          <h2 data-testid="error-title" className="text-2xl font-black text-foreground mb-2">
            {errorInfo?.title || 'Terjadi Kesalahan Server'}
          </h2>
          <p data-testid="error-message" className="text-sm text-muted-foreground leading-relaxed mb-8 max-w-md">
            {errorInfo?.message || 'Gagal memuat analitik kuis karena kendala pada server.'}
          </p>

          <div className="flex flex-col sm:flex-row gap-3 w-full max-w-xs">
            <button
              data-testid="btn-back-dashboard"
              type="button"
              onClick={() => goToDashboard()}
              className="w-full py-3.5 px-5 rounded-2xl bg-primary text-primary-foreground font-bold text-sm hover:opacity-90 transition shadow-lg shadow-primary/20 cursor-pointer"
            >
              Kembali ke Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  const navRole = profile?.role || 'teacher';
  const analyticsNavItems = buildModuleNavItems({
    role: navRole,
    activeId: 'quizzes',
    navigate,
    isMock,
  });

  const exportButtons = (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        data-testid="btn-export-xlsx"
        disabled={exportingExcel || analyticsState !== 'success'}
        onClick={handleExportExcel}
        className="flex items-center gap-1.5 rounded-xl bg-background border hover:bg-muted text-foreground px-3.5 py-2 min-h-[38px] text-xs font-bold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        title="Ekspor Dokumen Excel Multi-Sheet (.xlsx)"
      >
        <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
        <span className="hidden sm:inline">{exportingExcel ? 'Mengunduh...' : 'Excel (.xlsx)'}</span>
        <span className="sm:hidden">.xlsx</span>
      </button>
      <button
        type="button"
        data-testid="btn-export-csv"
        disabled={analyticsState !== 'success'}
        onClick={handleExportCSV}
        className="flex items-center gap-1.5 rounded-xl bg-background border hover:bg-muted text-foreground px-3.5 py-2 min-h-[38px] text-xs font-bold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        title="Ekspor Spreadsheet Lengkap (CSV)"
      >
        <FileSpreadsheet className="h-4 w-4 text-green-600" />
        CSV
      </button>
      <button
        type="button"
        data-testid="btn-export-pdf"
        disabled={analyticsState !== 'success'}
        onClick={handleExportPDF}
        className="flex items-center gap-1.5 rounded-xl bg-background border hover:bg-muted text-foreground px-3.5 py-2 min-h-[38px] text-xs font-bold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        title="Ekspor Berkas Cetak (PDF)"
      >
        <FileText className="h-4 w-4 text-red-500" />
        <span className="hidden sm:inline">Laporan (PDF)</span>
        <span className="sm:hidden">PDF</span>
      </button>
    </div>
  );

  return (
    <>
      <AppShell
        roleLabel={navRole === 'admin' ? 'Admin' : 'Guru'}
        roleFullLabel={navRole === 'admin' ? 'Administrator' : 'Guru'}
        pageTitle="Analisis Kuis"
        pageDescription="Lihat rata-rata skor, sebaran jawaban per soal, detail jawaban tiap siswa, dan unduh laporan Excel, CSV, atau PDF."
        navItems={analyticsNavItems}
        onLogout={handleLogout}
        headerActions={exportButtons}
        isMock={isMock}
        userName={profile?.full_name || 'Guru SINESA'}
        userAvatarUrl={profile?.avatar_url}
      >
        <div className="max-w-6xl mx-auto space-y-6">
        {quiz && (
          <div className="glass-panel p-4 sm:p-6 rounded-3xl flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <button
                type="button"
                onClick={() => goToDashboard()}
                className="p-2 rounded-xl border hover:bg-muted text-foreground transition cursor-pointer shrink-0 mt-0.5"
                title="Kembali ke Dashboard"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <h2 className="text-lg sm:text-xl font-bold text-foreground">{quiz.title}</h2>
                <p className="text-sm text-muted-foreground">{quiz.description || 'Tidak ada deskripsi.'}</p>
              </div>
            </div>

            {/* Session Selector */}
            {quizSessions.length > 0 && (
              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                <span className="text-xs font-bold text-muted-foreground flex items-center gap-1 shrink-0">
                  <Calendar className="h-3.5 w-3.5" />
                  Sesi:
                </span>
                <select
                  data-testid="session-selector"
                  value={selectedSessionId}
                  onChange={(e) => handleSessionChange(e.target.value)}
                  className="w-full sm:w-auto rounded-xl border border-input bg-background/80 px-3 py-2 text-xs font-semibold text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-primary cursor-pointer"
                >
                  {quizSessions.map((s, idx) => (
                    <option key={s.id} value={s.id}>
                      Sesi {quizSessions.length - idx} (PIN: {s.pin_code || s.quiz?.pin_code || quiz?.pin_code || '—'}) • {s.status.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {/* Empty state when legitimate quiz has 0 participants */}
        {analyticsState === 'empty' ? (
          <div data-testid="empty-state-container" className="glass-panel p-12 rounded-3xl text-center space-y-4 my-6 border border-dashed border-border/80">
            <div className="h-16 w-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
              <Users className="h-8 w-8 text-primary" />
            </div>
            <h3 className="text-lg font-bold text-foreground">Belum Ada Data Peserta</h3>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Belum ada peserta yang bergabung atau menyelesaikan pengerjaan untuk kuis ini. Statistik akan otomatis muncul setelah kuis dimainkan oleh siswa.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => goToDashboard()}
                className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-bold text-xs hover:opacity-90 transition cursor-pointer"
              >
                Kembali ke Dashboard
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Metrics Grid: 4 Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="glass-panel p-5 rounded-2xl shadow-sm flex items-center gap-3.5" data-testid="stat-total-participants">
                <div className="h-11 w-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Users className="h-5 w-5" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Total Partisipan</span>
                  <h3 className="text-xl font-black text-foreground">{studentStats.length} Siswa</h3>
                </div>
              </div>

              {/* FITUR A: Rata-rata Nilai Peserta */}
              <div className="glass-panel p-5 rounded-2xl shadow-sm flex items-center gap-3.5" data-testid="stat-average-score">
                <div className="h-11 w-11 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Calculator className="h-5 w-5" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Rata-rata Nilai</span>
                  <h3 className="text-xl font-black text-foreground">
                    {averageScore !== null ? `${averageScore} Pts` : '—'}
                  </h3>
                  <p className="text-[10px] text-muted-foreground font-medium">
                    {validCompletedCount > 0 ? `${validCompletedCount} peserta selesai` : 'Belum ada hasil final'}
                  </p>
                </div>
              </div>

              <div className="glass-panel p-5 rounded-2xl shadow-sm flex items-center gap-3.5" data-testid="stat-average-accuracy">
                <div className="h-11 w-11 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <CheckCircle className="h-5 w-5" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Rata-rata Akurasi</span>
                  <h3 className="text-xl font-black text-foreground">{avgAccuracy || 0}%</h3>
                </div>
              </div>

              <div className="glass-panel p-5 rounded-2xl shadow-sm flex items-center gap-3.5" data-testid="stat-highest-score">
                <div className="h-11 w-11 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Award className="h-5 w-5" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Skor Tertinggi</span>
                  <h3 className="text-xl font-black text-foreground">
                    {studentStats.length > 0 ? `${studentStats[0].score} Pts` : '0 Pts'}
                  </h3>
                </div>
              </div>
            </div>

            {/* Persentase Akurasi per Soal (Bar chart) */}
            {questionStats.length > 0 && (
              <div className="glass-panel p-6 rounded-3xl shadow-sm space-y-4">
                <h3 className="text-sm font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-primary" />
                  Persentase Akurasi per Soal
                </h3>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={questionStats}>
                      <XAxis dataKey="questionText" stroke="#888888" fontSize={10} tickLine={false} axisLine={false} />
                      <YAxis stroke="#888888" fontSize={11} tickLine={false} axisLine={false} unit="%" />
                      <Tooltip
                        contentStyle={{ borderRadius: '1rem', border: '1px solid rgba(255,255,255,0.1)' }}
                        formatter={(val) => [`${val}%`, 'Akurasi']}
                      />
                      <Bar dataKey="correctPercent" fill="#3b82f6" radius={[6, 6, 0, 0]} maxBarSize={40} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* FITUR B: Sebaran Pilihan Jawaban per Soal */}
            <div className="space-y-4" data-testid="section-answer-distribution">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <h3 className="text-sm font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
                  <Layers className="h-4 w-4 text-indigo-500" />
                  Sebaran Pilihan Jawaban per Soal
                </h3>
                <p className="text-xs text-muted-foreground">
                  Distribusi opsi murid beserta kunci jawaban dan kategori tidak dijawab
                </p>
              </div>

              {questionDistributions.length === 0 ? (
                <div className="glass-panel p-8 rounded-3xl text-center text-muted-foreground text-sm font-semibold">
                  Belum ada data distribusi pilihan jawaban untuk kuis ini.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4">
                  {questionDistributions.map((qDist) => (
                    <div
                      key={qDist.questionId}
                      data-testid={`question-distribution-${qDist.questionIndex}`}
                      className="glass-panel p-5 rounded-2xl shadow-sm border border-border/80 space-y-3.5"
                    >
                      {/* Question Header */}
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 border-b border-border/50 pb-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-primary/10 text-primary">
                              Soal #{qDist.questionIndex}
                            </span>
                            <span className="text-[10px] font-semibold text-muted-foreground uppercase">
                              {qDist.questionType.replace('_', ' ')}
                            </span>
                          </div>
                          <h4 className="text-sm font-bold text-foreground leading-snug">
                            {qDist.questionText}
                          </h4>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 text-[11px] text-muted-foreground">
                          <span className="font-semibold text-foreground">
                            {qDist.totalResponses} / {qDist.totalParticipants}
                          </span>
                          <span>menjawab</span>
                        </div>
                      </div>

                      {/* Options Distribution List */}
                      <div className="space-y-2.5">
                        {qDist.options.map((opt) => (
                          <div
                            key={opt.id}
                            data-testid={`option-item-${qDist.questionIndex}-${opt.label}`}
                            className={`p-3 rounded-xl border transition-all ${opt.isCorrect
                              ? 'bg-emerald-500/5 border-emerald-500/25 ring-1 ring-emerald-500/15'
                              : 'bg-muted/20 border-border/60 hover:bg-muted/30'
                              }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs mb-1.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className={`inline-flex items-center justify-center h-5 w-5 rounded-md text-[11px] font-black ${opt.isCorrect
                                  ? 'bg-emerald-500 text-white'
                                  : 'bg-primary/15 text-primary'
                                  }`}>
                                  {opt.label}
                                </span>
                                <span className="font-medium text-foreground">{opt.text}</span>
                                {opt.isCorrect && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                                    <CheckCircle2 className="h-3 w-3" />
                                    Kunci Jawaban
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 font-bold text-foreground shrink-0 text-right">
                                <span>{opt.count} murid</span>
                                <span className={`text-[11px] px-1.5 py-0.5 rounded font-black ${opt.isCorrect ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400' : 'bg-muted text-foreground'
                                  }`}>
                                  {opt.percentage}%
                                </span>
                              </div>
                            </div>

                            {/* Progress Bar */}
                            <div className="w-full h-2 rounded-full bg-muted/60 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${opt.isCorrect ? 'bg-emerald-500' : 'bg-primary'
                                  }`}
                                style={{ width: `${Math.min(100, Math.max(0, opt.percentage))}%` }}
                              />
                            </div>
                          </div>
                        ))}

                        {/* Unanswered / Timeout Row */}
                        <div
                          data-testid={`option-item-${qDist.questionIndex}-unanswered`}
                          className="p-2.5 rounded-xl border border-dashed border-border/80 bg-muted/10 text-xs"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-1">
                            <div className="flex items-center gap-2">
                              <span className="inline-flex items-center justify-center h-5 w-5 rounded-md text-[10px] font-black bg-zinc-500/20 text-zinc-600 dark:text-zinc-400">
                                —
                              </span>
                              <span className="font-medium text-muted-foreground flex items-center gap-1">
                                <HelpCircle className="h-3.5 w-3.5" />
                                Tidak Dijawab / Timeout
                              </span>
                            </div>

                            <div className="flex items-center gap-2 font-bold text-muted-foreground shrink-0 text-right">
                              <span>{qDist.unansweredCount} murid</span>
                              <span className="text-[11px] px-1.5 py-0.5 rounded font-black bg-muted text-muted-foreground">
                                {qDist.unansweredPercent}%
                              </span>
                            </div>
                          </div>

                          {/* Progress Bar */}
                          <div className="w-full h-1.5 rounded-full bg-muted/60 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-zinc-400 dark:bg-zinc-600 transition-all duration-500"
                              style={{ width: `${Math.min(100, Math.max(0, qDist.unansweredPercent))}%` }}
                            />
                          </div>
                        </div>
                      </div>

                      {/* Denominator Caption */}
                      <p className="text-[10px] text-muted-foreground italic font-medium pt-1">
                        *Persentase dihitung berdasarkan total {qDist.totalParticipants} peserta pada sesi ini.
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Detailed Student Score Table */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-muted-foreground uppercase tracking-wider">
                  Hasil Penilaian Individu Siswa
                </h3>
                {studentStats.length > 0 && (
                  <div className="relative w-full sm:w-64">
                    <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      data-testid="search-student-input"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari nama siswa..."
                      className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-input bg-background/80 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                )}
              </div>

              <div className="glass-panel rounded-3xl shadow-sm border overflow-hidden">
                {studentStats.length === 0 ? (
                  <div className="p-8 text-center text-muted-foreground text-sm font-semibold">
                    Belum ada siswa yang menyelesaikan kuis ini.
                  </div>
                ) : filteredStudents.length === 0 ? (
                  <div className="p-8 text-center text-muted-foreground text-sm font-semibold">
                    Tidak ada siswa yang cocok dengan pencarian &ldquo;{searchQuery}&rdquo;.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-muted/40 border-b border-border text-xs text-muted-foreground uppercase font-bold whitespace-nowrap">
                          <th className="px-4 py-3.5 sm:px-5">Peringkat</th>
                          <th className="px-4 py-3.5 sm:px-5">Nama Siswa</th>
                          <th className="px-4 py-3.5 sm:px-5">Akurasi</th>
                          <th className="px-4 py-3.5 sm:px-5">Jawaban Benar</th>
                          <th className="px-4 py-3.5 sm:px-5">Jawaban Salah</th>
                          <th className="px-4 py-3.5 sm:px-5">Tidak Dijawab</th>
                          <th className="px-4 py-3.5 sm:px-5 text-right">Skor Akhir</th>
                          <th className="px-4 py-3.5 sm:px-5 text-center">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border text-sm font-semibold">
                        {filteredStudents.map((student) => (
                          <tr key={student.participantId} className="hover:bg-muted/5 transition">
                            <td className="px-4 py-3.5 sm:px-5 text-foreground whitespace-nowrap">
                              <span className={`h-6 w-6 rounded-full flex items-center justify-center text-xs font-black ${student.rank === 1 ? 'bg-yellow-400 text-yellow-950' :
                                student.rank === 2 ? 'bg-zinc-300 text-zinc-800' :
                                  student.rank === 3 ? 'bg-amber-600 text-amber-50' : 'bg-muted text-muted-foreground'
                                }`}>
                                {student.rank}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 sm:px-5 text-foreground">
                              <div className="flex items-center gap-2">
                                <img
                                  src={`https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(student.name)}`}
                                  alt="avatar"
                                  className="h-7 w-7 rounded-full border shrink-0"
                                />
                                <div>
                                  <div className="leading-tight">
                                    {student.name}
                                    {student.nickname && (
                                      <span className="ml-1 text-[11px] font-medium text-muted-foreground">({student.nickname})</span>
                                    )}
                                  </div>
                                  <div className="text-[10px] font-medium text-muted-foreground">
                                    {student.className ? `Kelas ${student.className} • ` : ''}{student.studentType} • {student.isCompleted ? 'Selesai' : 'Aktif'}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 sm:px-5 whitespace-nowrap">
                              <span className={`text-xs px-2.5 py-1 rounded-full font-bold ${student.accuracy >= 80 ? 'bg-green-500/10 text-green-600' :
                                student.accuracy >= 50 ? 'bg-yellow-500/10 text-yellow-600' :
                                  'bg-red-500/10 text-red-600'
                                }`}>
                                {student.accuracy}%
                              </span>
                            </td>
                            <td className="px-4 py-3.5 sm:px-5 text-green-600 whitespace-nowrap">
                              <span className="flex items-center gap-1">
                                <CheckCircle className="h-4 w-4 shrink-0" />
                                {student.correct}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 sm:px-5 text-destructive whitespace-nowrap">
                              <span className="flex items-center gap-1">
                                <XCircle className="h-4 w-4 shrink-0" />
                                {student.incorrect}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 sm:px-5 text-muted-foreground whitespace-nowrap">
                              <span className="flex items-center gap-1">
                                <HelpCircle className="h-4 w-4 shrink-0" />
                                {student.unanswered}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 sm:px-5 text-right text-primary font-black whitespace-nowrap">{student.score}</td>
                            <td className="px-4 py-3.5 sm:px-5 text-center whitespace-nowrap">
                              <button
                                type="button"
                                data-testid={`btn-view-answers-${student.participantId}`}
                                onClick={() => setSelectedStudent(student)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary px-3 py-1.5 min-h-[36px] text-xs font-bold transition cursor-pointer"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                Lihat Jawaban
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
          </>
        )}

        </div>
      </AppShell>

      {/* Modal Detail Jawaban Siswa */}
      {selectedStudent && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedStudent(null)}
        >
          <div
            data-testid="student-answers-modal"
            className="bg-background border border-border rounded-3xl shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-4 sm:p-6 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-muted/20">
              <div className="flex items-center gap-3">
                <img
                  src={`https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(selectedStudent.name)}`}
                  alt={selectedStudent.name}
                  className="h-11 w-11 rounded-full border"
                />
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-lg font-black text-foreground">{selectedStudent.name}</h3>
                    {selectedStudent.nickname && (
                      <span className="text-xs font-semibold text-muted-foreground">({selectedStudent.nickname})</span>
                    )}
                    {selectedStudent.className && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                        Kelas {selectedStudent.className}
                      </span>
                    )}
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                      {selectedStudent.studentType}
                    </span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${selectedStudent.isCompleted ? 'bg-emerald-500/10 text-emerald-600' : 'bg-amber-500/10 text-amber-600'
                      }`}>
                      {selectedStudent.isCompleted ? 'Selesai' : 'Aktif'}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Peringkat #{selectedStudent.rank} • Skor {selectedStudent.score} Pts • Akurasi {selectedStudent.accuracy}%
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  data-testid="btn-modal-export-xlsx"
                  disabled={exportingExcel}
                  onClick={() => handleExportStudentExcel(selectedStudent)}
                  className="flex items-center gap-1.5 rounded-xl bg-background border hover:bg-muted text-foreground px-3 py-1.5 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                  {exportingExcel ? 'Mengunduh...' : 'Unduh Excel (.xlsx)'}
                </button>
                <button
                  type="button"
                  data-testid="btn-modal-export-pdf"
                  onClick={() => handleExportStudentPDF(selectedStudent)}
                  className="flex items-center gap-1.5 rounded-xl bg-background border hover:bg-muted text-foreground px-3 py-1.5 text-xs font-bold transition cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5 text-red-500" />
                  Unduh PDF
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedStudent(null)}
                  className="p-2 rounded-xl border hover:bg-muted text-muted-foreground hover:text-foreground transition cursor-pointer"
                  aria-label="Tutup modal"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Student Summary Pills */}
            <div className="px-5 sm:px-6 py-3 border-b border-border/60 flex flex-wrap gap-2 bg-background">
              <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600">
                Benar: {selectedStudent.correct}
              </span>
              <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-600">
                Salah: {selectedStudent.incorrect}
              </span>
              <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-zinc-500/10 text-zinc-600 dark:text-zinc-400">
                Tidak Dijawab: {selectedStudent.unanswered}
              </span>
              <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-600">
                Pelanggaran: {selectedStudent.violationCount}
              </span>
            </div>

            {/* Answers List */}
            <div className="p-4 sm:p-6 pb-6 overflow-y-auto space-y-3 flex-1">
              {selectedStudent.answers.length === 0 ? (
                <div className="text-center py-8 text-sm text-muted-foreground font-semibold">
                  Belum ada data soal pada sesi ini.
                </div>
              ) : (
                selectedStudent.answers.map((item) => {
                  const statusClasses =
                    item.status === 'correct'
                      ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30'
                      : item.status === 'incorrect'
                        ? 'bg-rose-500/10 text-rose-600 border-rose-500/30'
                        : item.status === 'timeout'
                          ? 'bg-amber-500/10 text-amber-600 border-amber-500/30'
                          : 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/30';

                  return (
                    <div
                      key={item.questionId}
                      data-testid={`modal-answer-q-${item.questionNumber}`}
                      className="p-4 rounded-2xl border border-border/80 bg-muted/10 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-primary/10 text-primary">
                            Soal #{item.questionNumber}
                          </span>
                          <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                            {item.questionType.replace('_', ' ')}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-xs">
                          {item.responseTimeSec !== null && (
                            <span className="inline-flex items-center gap-1 text-muted-foreground font-medium">
                              <Clock className="h-3 w-3" />
                              {item.responseTimeSec} dtk
                            </span>
                          )}
                          <span className="font-bold text-primary">+{item.scoreAwarded} pts</span>
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${statusClasses}`}>
                            {getStatusTextId(item.status)}
                          </span>
                        </div>
                      </div>

                      <p className="text-sm font-bold text-foreground">{item.questionText}</p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs pt-1">
                        <div className="p-2.5 rounded-xl bg-background border border-border/60">
                          <div className="text-[10px] uppercase font-bold text-muted-foreground mb-0.5">
                            Jawaban Siswa
                          </div>
                          <div className="font-semibold text-foreground break-words">
                            {item.studentAnswer}
                          </div>
                        </div>
                        <div className="p-2.5 rounded-xl bg-emerald-500/5 border border-emerald-500/20">
                          <div className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-400 mb-0.5">
                            Kunci Jawaban
                          </div>
                          <div className="font-semibold text-foreground break-words">
                            {item.correctAnswer}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
