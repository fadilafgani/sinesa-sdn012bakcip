import { apiClient } from '@/core/api-client';
import { safeCall } from '@/shared/services/base.service';
import type { ServiceResponse } from '@/shared/services/base.service';
import type { Profile, ActivityLog } from '@/types';

export interface AdminStatsResponse {
  users: {
    total: number;
    teachers: number;
    students: number;
    admins: number;
    active: number;
    inactive: number;
  };
  quizzes: {
    total: number;
    active: number;
    inactive: number;
  };
  sessions: {
    total: number;
    lobby: number;
    active: number;
    completed: number;
  };
  gameplay: {
    total_participants: number;
    total_answers: number;
    correct_answers: number;
    average_score: number;
  };
  storage: {
    total_files: number;
    total_bytes: number;
  };
  recent_logs: ActivityLog[];
  recent_sessions: {
    id: string;
    quiz_id: string;
    quiz_title: string;
    host_name: string;
    status: string;
    current_stage: string;
    participant_count: number;
    created_at: string;
    completed_at: string | null;
  }[];
  server: {
    php_version: string;
    server_time: string;
  };
}

export interface CreateUserData {
  full_name: string;
  email: string;
  password: string;
  username?: string;
  role: 'admin' | 'teacher' | 'student';
  status?: 'active' | 'inactive';
  avatar_url?: string;
}

export interface UpdateUserData {
  full_name?: string;
  fullName?: string;
  email?: string;
  username?: string;
  role?: 'admin' | 'teacher' | 'student';
  status?: 'active' | 'inactive';
  avatar_url?: string;
  avatarUrl?: string;
  password?: string;
}

export interface ImportPreviewRow {
  row_number: number;
  nama: string;
  email: string;
  role: string;
  db_role: 'admin' | 'teacher' | 'student' | null;
  kelas: string;
  nisn: string;
  nip: string;
  status: 'valid' | 'duplicate' | 'invalid';
  error_fields: string[];
  errors: string[];
}

export interface ImportPreviewResponse {
  mode: 'preview';
  summary: {
    total_rows: number;
    valid_count: number;
    invalid_count: number;
    duplicate_count: number;
    ready_count: number;
  };
  rows: ImportPreviewRow[];
  registered_classes: string[];
}

export interface ImportResultRow {
  row_number: number;
  nama: string;
  email: string;
  role: string;
  kelas: string;
  status: string;
  errors: string[];
}

export interface PasswordResetRequest {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: 'teacher' | 'student';
  class_name: string | null;
  status: 'pending' | 'approved' | 'used' | 'expired' | 'rejected';
  attempts: number;
  max_attempts: number;
  approved_by: string | null;
  approved_at: string | null;
  expires_at: string | null;
  used_at: string | null;
  created_at: string;
}

export interface ApprovedResetCodeResponse {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: 'teacher' | 'student';
  recovery_code: string;
  expires_in_minutes: number;
}

export interface ImportExecuteResponse {
  mode: 'import';
  summary: {
    total_rows: number;
    success_count: number;
    failed_count: number;
    skipped_duplicate_count: number;
  };
  imported_users: Profile[];
  failed_rows: ImportResultRow[];
  skipped_rows: ImportResultRow[];
  report_rows: ImportResultRow[];
}

async function fetchAuthenticatedBlob(
  url: string,
  init: RequestInit = {},
  isRetry = false
): Promise<{ ok: boolean; blob?: Blob; error?: string }> {
  const headers = new Headers(init.headers);
  const token = apiClient.getAccessToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && !isRetry) {
    const newToken = await apiClient.refreshTokens();
    if (newToken) {
      return fetchAuthenticatedBlob(url, init, true);
    }
    return { ok: false, error: 'Sesi telah berakhir. Silakan masuk kembali.' };
  }

  if (!res.ok) {
    let message = `Gagal mengunduh file (HTTP ${res.status}).`;
    try {
      const json = await res.json();
      if (json?.error) message = String(json.error);
    } catch {
      // Ignore non-JSON error body
    }
    return { ok: false, error: message };
  }

  const blob = await res.blob();
  return { ok: true, blob };
}

function triggerBrowserBlobDownload(blob: Blob, filename: string): void {
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
}

export const AdminService = {
  /**
   * Get all users with optional filters
   */
  async getUsers(params?: { role?: string; status?: string; search?: string }): Promise<ServiceResponse<Profile[]>> {
    return safeCall<Profile[]>(
      apiClient.get<Profile[]>('/admin/users', { params })
    );
  },

  /**
   * Get single user profile by ID
   */
  async getUserById(id: string): Promise<ServiceResponse<Profile>> {
    return safeCall<Profile>(
      apiClient.get<Profile>('/admin/users', { params: { id } })
    );
  },

  /**
   * Create a new user (admin, teacher, or student)
   */
  async createUser(data: CreateUserData): Promise<ServiceResponse<Profile>> {
    return safeCall<Profile>(
      apiClient.post<Profile>('/admin/users', data)
    );
  },

  /**
   * Update existing user details, role, status, or password
   */
  async updateUser(id: string, data: UpdateUserData): Promise<ServiceResponse<Profile>> {
    return safeCall<Profile>(
      apiClient.put<Profile>('/admin/users', data, { params: { id } })
    );
  },

  /**
   * Delete user account permanently
   */
  async deleteUser(id: string): Promise<ServiceResponse<{ deleted_id: string; message: string }>> {
    return safeCall<{ deleted_id: string; message: string }>(
      apiClient.delete<{ deleted_id: string; message: string }>('/admin/users', { params: { id } })
    );
  },

  /**
   * Get comprehensive dashboard statistics & telemetry
   */
  async getStats(): Promise<ServiceResponse<AdminStatsResponse>> {
    return safeCall<AdminStatsResponse>(
      apiClient.get<AdminStatsResponse>('/admin/stats')
    );
  },

  /**
   * Get system and school settings
   */
  async getSettings(): Promise<ServiceResponse<Record<string, string>>> {
    return safeCall<Record<string, string>>(
      apiClient.get<Record<string, string>>('/settings')
    );
  },

  /**
   * Update system and school settings
   */
  async updateSettings(settings: Record<string, string>): Promise<ServiceResponse<Record<string, string>>> {
    return safeCall<Record<string, string>>(
      apiClient.put<Record<string, string>>('/settings', settings)
    );
  },

  /**
   * Download official SINESA Excel user import template (.xlsx)
   */
  async downloadImportTemplate(): Promise<{ success: boolean; error?: string }> {
    const apiBase = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
    const res = await fetchAuthenticatedBlob(`${apiBase}/admin/users-import?action=template`, {
      method: 'GET',
    });
    if (!res.ok || !res.blob) {
      return { success: false, error: res.error || 'Gagal mengunduh template Excel.' };
    }
    triggerBrowserBlobDownload(res.blob, 'template_import_pengguna_sinesa.xlsx');
    return { success: true };
  },

  /**
   * Upload Excel file for backend validation & preview (zero DB writes)
   */
  async previewUsersImport(file: File): Promise<ServiceResponse<ImportPreviewResponse>> {
    const formData = new FormData();
    formData.append('mode', 'preview');
    formData.append('file', file);
    const signal = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
      ? AbortSignal.timeout(45000)
      : undefined;
    return safeCall<ImportPreviewResponse>(
      apiClient.post<ImportPreviewResponse>('/admin/users-import', formData, { signal })
    );
  },

  /**
   * Execute bulk user import after admin confirmation (re-validated by backend)
   */
  async executeUsersImport(file: File): Promise<ServiceResponse<ImportExecuteResponse>> {
    const formData = new FormData();
    formData.append('mode', 'import');
    formData.append('file', file);
    const signal = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
      ? AbortSignal.timeout(120000)
      : undefined;
    return safeCall<ImportExecuteResponse>(
      apiClient.post<ImportExecuteResponse>('/admin/users-import', formData, { signal })
    );
  },

  /**
   * Download Validation Report or Import Result Report as .xlsx
   */
  async downloadImportReport(
    reportType: 'validation' | 'import',
    summary: Record<string, unknown>,
    rows: unknown[]
  ): Promise<{ success: boolean; error?: string }> {
    const apiBase = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
    const res = await fetchAuthenticatedBlob(`${apiBase}/admin/users-import?action=export-report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ report_type: reportType, summary, rows }),
    });
    if (!res.ok || !res.blob) {
      return { success: false, error: res.error || 'Gagal mengunduh laporan Excel.' };
    }
    const filename = reportType === 'import'
      ? 'laporan_hasil_import_pengguna_sinesa.xlsx'
      : 'laporan_validasi_import_pengguna_sinesa.xlsx';
    triggerBrowserBlobDownload(res.blob, filename);
    return { success: true };
  },

  /**
   * List teacher & student password recovery requests
   */
  async getPasswordResetRequests(): Promise<ServiceResponse<PasswordResetRequest[]>> {
    return safeCall<PasswordResetRequest[]>(
      apiClient.get<PasswordResetRequest[]>('/admin/password-resets')
    );
  },

  /**
   * Approve request (or proactively issue one-time code for teacher/student)
   */
  async approvePasswordReset(payload: { id?: string; user_id?: string }): Promise<ServiceResponse<ApprovedResetCodeResponse>> {
    return safeCall<ApprovedResetCodeResponse>(
      apiClient.post<ApprovedResetCodeResponse>('/admin/password-resets', {
        action: 'approve',
        ...payload,
      })
    );
  },

  /**
   * Reject a pending password recovery request
   */
  async rejectPasswordReset(id: string): Promise<ServiceResponse<{ id: string; status: string }>> {
    return safeCall<{ id: string; status: string }>(
      apiClient.post<{ id: string; status: string }>('/admin/password-resets', {
        action: 'reject',
        id,
      })
    );
  }
};
