import { apiClient } from '@/core/api-client';
import type { ServiceResponse } from '@/shared/services/base.service';
import { clearQueryCache } from '@/shared/services/base.service';
import type { Profile } from '@/types';
import { useAuthStore } from '../stores/auth-store';

export const AuthService = {
  async signIn(email: string, password: string, role?: string): Promise<ServiceResponse<any>> {
    console.log('[SYNC] AuthService.signIn', { email, role });
    clearQueryCache();
    const payload = role ? { email, password, role } : { email, password };
    const res = await apiClient.post<any>('/auth/login', payload);

    if (!res.success || !res.data) {
      const msg = typeof res.error === 'string' ? res.error : (res.error?.message || 'Email atau kata sandi tidak valid.');
      return {
        success: false,
        data: null,
        error: { message: msg },
      };
    }

    const { access_token, user, profile } = res.data;

    if (role && profile?.role && profile.role !== role) {
      return {
        success: false,
        data: null,
        error: { message: 'Peran yang dipilih tidak sesuai dengan akun Anda. Silakan pilih peran yang benar.' },
      };
    }

    if (access_token) {
      apiClient.setAccessToken(access_token);
    }

    // Sync to Zustand Auth Store immediately
    useAuthStore.getState().setUserAndProfile(user, profile);

    return {
      success: true,
      data: {
        access_token,
        user,
        profile,
        session: {
          access_token,
          user,
        },
      },
      error: null,
    };
  },

  async signUp(email: string, password: string, role: string, fullName: string): Promise<ServiceResponse<any>> {
    console.log('[SYNC] AuthService.signUp', { email, role, fullName });
    const res = await apiClient.post<any>('/auth/register', {
      email,
      password,
      role,
      full_name: fullName,
    });

    if (!res.success || !res.data) {
      const msg = typeof res.error === 'string' ? res.error : (res.error?.message || 'Gagal mendaftarkan akun pengguna.');
      return {
        success: false,
        data: null,
        error: { message: msg },
      };
    }

    const { user, profile } = res.data;

    return {
      success: true,
      data: {
        user,
        profile,
        session: null,
      },
      error: null,
    };
  },

  async signOut(): Promise<ServiceResponse<void>> {
    console.log('[SYNC] AuthService.signOut');
    clearQueryCache();
    try {
      await apiClient.post('/auth/logout');
    } catch (err) {
      console.warn('[AUTH] Error during backend logout:', err);
    } finally {
      apiClient.setAccessToken(null);
      useAuthStore.getState().setUserAndProfile(null, null);
      clearQueryCache();
    }

    return { success: true, data: undefined, error: null };
  },

  async getSession(): Promise<ServiceResponse<any>> {
    // 1. If access token is already available in memory, fetch profile via /auth/me
    if (apiClient.getAccessToken()) {
      const meRes = await apiClient.get<any>('/auth/me');
      if (meRes.success && meRes.data?.user) {
        return {
          success: true,
          data: {
            session: {
              access_token: apiClient.getAccessToken(),
              user: meRes.data.user,
            },
            user: meRes.data.user,
            profile: meRes.data.profile,
          },
          error: null,
        };
      }
    }

    // 2. Otherwise (e.g. browser refresh/reload), recover session using secure HttpOnly cookie
    if (typeof performance !== 'undefined' && performance.mark) {
      performance.mark('sinesa_refresh_token_start');
    }
    const token = await apiClient.refreshTokens();
    if (typeof performance !== 'undefined' && performance.mark) {
      performance.mark('sinesa_refresh_token_end');
    }
    if (token) {
      const meRes = await apiClient.get<any>('/auth/me');
      if (meRes.success && meRes.data?.user) {
        return {
          success: true,
          data: {
            session: {
              access_token: token,
              user: meRes.data.user,
            },
            user: meRes.data.user,
            profile: meRes.data.profile,
          },
          error: null,
        };
      }
    }

    return {
      success: false,
      data: null,
      error: 'Tidak ada sesi aktif.',
    };
  },

  async refreshSession(): Promise<ServiceResponse<any>> {
    const refreshRes = await apiClient.post<any>('/auth/refresh');
    if (refreshRes.success && refreshRes.data?.access_token) {
      const { access_token, user, profile } = refreshRes.data;
      apiClient.setAccessToken(access_token);
      useAuthStore.getState().setUserAndProfile(user, profile);

      return {
        success: true,
        data: {
          session: {
            access_token,
            user,
          },
          user,
          profile,
        },
        error: null,
      };
    }

    return {
      success: false,
      data: null,
      error: refreshRes.error || 'Gagal memperbarui sesi autentikasi.',
    };
  },

  async requestPasswordReset(email: string): Promise<ServiceResponse<{ message: string }>> {
    const res = await apiClient.post<{ message: string }>('/auth/password-reset', {
      action: 'request',
      email,
    }, { skipAuth: true });
    if (!res.success || !res.data) {
      const msg = typeof res.error === 'string' ? res.error : (res.error?.message || 'Gagal mengajukan pemulihan kata sandi.');
      return { success: false, data: null, error: { message: msg } };
    }
    return { success: true, data: res.data, error: null };
  },

  async confirmPasswordReset(email: string, code: string, newPassword: string): Promise<ServiceResponse<{ message: string }>> {
    const res = await apiClient.post<{ message: string }>('/auth/password-reset', {
      action: 'confirm',
      email,
      code,
      new_password: newPassword,
    }, { skipAuth: true });
    if (!res.success || !res.data) {
      const msg = typeof res.error === 'string' ? res.error : (res.error?.message || 'Gagal mengatur ulang kata sandi.');
      return { success: false, data: null, error: { message: msg } };
    }
    return { success: true, data: res.data, error: null };
  },

  async changeOwnPassword(userId: string, currentPassword: string, newPassword: string): Promise<ServiceResponse<Profile>> {
    const res = await apiClient.put<Profile>(
      '/profile',
      { current_password: currentPassword, password: newPassword },
      { params: { id: userId } }
    );
    if (!res.success || !res.data) {
      const msg = typeof res.error === 'string' ? res.error : (res.error?.message || 'Gagal mengubah kata sandi.');
      return { success: false, data: null, error: { message: msg } };
    }
    return { success: true, data: res.data, error: null };
  },

  async resetPassword(email: string): Promise<ServiceResponse<any>> {
    return this.requestPasswordReset(email);
  },

  async getOrCreateProfile(user: any): Promise<ServiceResponse<Profile>> {
    console.log('[SYNC] AuthService.getOrCreateProfile', { userId: user?.id });
    try {
      // Try loading user profile from PHP REST API
      const meRes = await apiClient.get<any>('/auth/me');
      if (meRes.success && meRes.data?.profile) {
        return { success: true, data: meRes.data.profile as Profile, error: null };
      }

      // Safe fallback profile from user metadata if me endpoint didn't return profile
      const userRole = (user?.user_metadata?.role || user?.role || 'student') as any;
      const fullName = user?.user_metadata?.full_name || user?.full_name || user?.email?.split('@')[0] || 'Pengguna Sinesa';

      const fallbackProfile: Profile = {
        id: user?.id || 'unknown',
        role: userRole,
        full_name: fullName,
        avatar_url: user?.avatar_url || `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(fullName)}`,
        created_at: user?.created_at || new Date().toISOString(),
        email: user?.email,
      };

      return { success: true, data: fallbackProfile, error: null };
    } catch (err) {
      return { success: false, data: null, error: err };
    }
  },

  async updateProfile(userId: string, updates: Partial<Profile>): Promise<ServiceResponse<Profile>> {
    console.log('[SYNC] AuthService.updateProfile', { userId, updates });
    const res = await apiClient.put<any>('/auth/me', updates);
    if (res.success && res.data) {
      const updatedProfile = res.data.profile || res.data;
      useAuthStore.getState().setProfile(updatedProfile);
      return { success: true, data: updatedProfile as Profile, error: null };
    }
    return {
      success: false,
      data: null,
      error: res.error || 'Gagal memperbarui profil pengguna.',
    };
  },
};
