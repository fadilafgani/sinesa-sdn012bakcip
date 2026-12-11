import { apiClient } from '@/core/api-client';
import { safeCall } from '@/shared/services/base.service';
import type { ServiceResponse } from '@/shared/services/base.service';
import type { Participant, Quiz, QuizSession } from '@/types';

export interface ParticipantWithQuizDetails extends Participant {
  quiz_sessions?: QuizSession & { quizzes?: Quiz };
}

export interface StudentHistoryRecord {
  id: string;
  score: number;
  joined_at: string;
  quiz_sessions?: {
    id: string;
    completed_at: string | null;
    show_final_result: boolean;
    show_answer_review: boolean;
    quizzes?: {
      id: string;
      title: string;
    };
  };
  answers?: Array<{
    id: string;
    is_correct: boolean;
  }>;
}

export interface TeacherStudentHistoryItem {
  participant_id: string;
  session_id: string;
  quiz_id: string;
  quiz_title: string;
  quiz_subject: string | null;
  quiz_mode: string;
  session_status: string;
  session_created_at: string;
  session_completed_at: string | null;
  student_id: string | null;
  display_name: string;
  student_full_name?: string | null;
  student_email: string | null;
  class_name: string | null;
  student_type: 'Akun Terdaftar' | 'Tamu';
  score: number;
  is_completed: boolean;
  violation_count: number;
  joined_at: string;
  total_questions: number;
  correct_count: number;
  incorrect_count: number;
  unanswered_count: number;
  accuracy: number;
}

export const ParticipantService = {
  async getParticipantById(id: string): Promise<ServiceResponse<Participant>> {
    console.log('[SYNC] ParticipantService.getParticipantById', { id });
    return safeCall<Participant>(
      apiClient.get<Participant>('/participants', { params: { id } })
    );
  },

  async getParticipants(sessionId: string): Promise<ServiceResponse<Participant[]>> {
    console.log('[SYNC] ParticipantService.getParticipants', { sessionId });
    return safeCall<Participant[]>(
      apiClient.get<Participant[]>('/participants', { params: { session_id: sessionId } })
    );
  },

  async getParticipantBySessionAndUser(sessionId: string, studentId: string): Promise<ServiceResponse<Participant>> {
    console.log('[SYNC] ParticipantService.getParticipantBySessionAndUser', { sessionId, studentId });
    return safeCall<Participant>(
      apiClient.get<Participant>('/participants', { params: { session_id: sessionId, student_id: studentId } })
    );
  },

  async getParticipantBySessionAndName(sessionId: string, displayName: string): Promise<ServiceResponse<Participant>> {
    console.log('[SYNC] ParticipantService.getParticipantBySessionAndName', { sessionId, displayName });
    return safeCall<Participant>(
      apiClient.get<Participant>('/participants', { params: { session_id: sessionId, display_name: displayName } })
    );
  },

  async joinParticipant(participant: Omit<Participant, 'id' | 'joined_at'>): Promise<ServiceResponse<Participant>> {
    console.log('[SYNC] ParticipantService.joinParticipant', participant);
    return safeCall<Participant>(
      apiClient.post<Participant>('/participants', participant)
    );
  },

  async updateParticipant(id: string, updates: Partial<Participant>): Promise<ServiceResponse<Participant>> {
    console.log('[SYNC] ParticipantService.updateParticipant', { id, updates });
    return safeCall<Participant>(
      apiClient.put<Participant>('/participants', updates, { params: { id } })
    );
  },

  async getParticipantWithQuizDetails(id: string): Promise<ServiceResponse<ParticipantWithQuizDetails>> {
    console.log('[SYNC] ParticipantService.getParticipantWithQuizDetails', { id });
    return safeCall<ParticipantWithQuizDetails>(
      apiClient.get<ParticipantWithQuizDetails>('/participants', { params: { id, details: 'quiz' } })
    );
  },

  async removeParticipant(id: string): Promise<ServiceResponse<void>> {
    console.log('[SYNC] ParticipantService.removeParticipant', { id });
    return safeCall<void>(
      apiClient.delete<void>('/participants', { params: { id } })
    );
  },

  async getStudentHistory(studentId: string): Promise<ServiceResponse<StudentHistoryRecord[]>> {
    console.log('[SYNC] ParticipantService.getStudentHistory', { studentId });
    return safeCall<StudentHistoryRecord[]>(
      apiClient.get<StudentHistoryRecord[]>('/participants', { params: { student_id: studentId, action: 'history' } })
    );
  },

  async getParticipantsBySessionIds(sessionIds: string[]): Promise<ServiceResponse<Participant[]>> {
    console.log('[SYNC] ParticipantService.getParticipantsBySessionIds', { count: sessionIds.length });
    return safeCall<Participant[]>(
      apiClient.get<Participant[]>('/participants', { params: { session_ids: sessionIds.join(',') } })
    );
  },

  async getTeacherStudentHistory(params?: {
    quiz_id?: string;
    student_id?: string;
    search?: string;
  }): Promise<ServiceResponse<TeacherStudentHistoryItem[]>> {
    console.log('[SYNC] ParticipantService.getTeacherStudentHistory', params || {});
    return safeCall<TeacherStudentHistoryItem[]>(
      apiClient.get<TeacherStudentHistoryItem[]>('/participants', {
        params: {
          action: 'teacher_history',
          ...(params?.quiz_id ? { quiz_id: params.quiz_id } : {}),
          ...(params?.student_id ? { student_id: params.student_id } : {}),
          ...(params?.search ? { search: params.search } : {}),
        },
      })
    );
  }
};
