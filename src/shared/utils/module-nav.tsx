import React from 'react';
import {
  BookOpen,
  FileText,
  History,
  KeyRound,
  LayoutDashboard,
  Plus,
  Settings,
  User,
  Users,
} from 'lucide-react';
import type { UserRole } from '@/types';

export interface AppNavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  active?: boolean;
  onClick: () => void;
  testId?: string;
}

export function buildModuleNavItems({
  role,
  activeId,
  navigate,
  isMock,
  onOpenChangePassword,
}: {
  role: UserRole;
  activeId: string;
  navigate: (to: string) => void;
  isMock?: boolean;
  onOpenChangePassword?: () => void;
}): AppNavItem[] {
  if (role === 'admin') {
    return [
      {
        id: 'dashboard',
        label: 'Dashboard',
        icon: <LayoutDashboard className="h-4.5 w-4.5" />,
        active: activeId === 'dashboard',
        onClick: () => navigate('/admin/dashboard'),
        testId: 'tab-dashboard',
      },
      {
        id: 'users',
        label: 'Kelola Pengguna',
        icon: <Users className="h-4.5 w-4.5" />,
        active: activeId === 'users',
        onClick: () => navigate('/admin/users'),
        testId: 'tab-users',
      },
      {
        id: 'quizzes',
        label: 'Kelola Kuis',
        icon: <BookOpen className="h-4.5 w-4.5" />,
        active: activeId === 'quizzes',
        onClick: () => navigate('/admin/quizzes'),
        testId: 'tab-quizzes',
      },
      {
        id: 'logs',
        label: 'Log Aktivitas',
        icon: <FileText className="h-4.5 w-4.5" />,
        active: activeId === 'logs',
        onClick: () => navigate('/admin/logs'),
        testId: 'tab-logs',
      },
      {
        id: 'settings',
        label: 'Pengaturan Sistem',
        icon: <Settings className="h-4.5 w-4.5" />,
        active: activeId === 'settings',
        onClick: () => navigate('/admin/settings'),
        testId: 'tab-settings',
      },
    ];
  }

  if (role === 'teacher') {
    return [
      {
        id: 'quizzes',
        label: 'Dashboard',
        icon: <LayoutDashboard className="h-4.5 w-4.5" />,
        active: activeId === 'quizzes',
        onClick: () => navigate('/teacher/dashboard'),
        testId: 'tab-teacher-quizzes',
      },
      {
        id: 'history',
        label: 'Riwayat Siswa',
        icon: <History className="h-4.5 w-4.5" />,
        active: activeId === 'history',
        onClick: () => navigate('/teacher/history'),
        testId: 'tab-teacher-history',
      },
      {
        id: 'create-quiz',
        label: 'Buat Kuis',
        icon: <Plus className="h-4.5 w-4.5" />,
        active: activeId === 'create-quiz',
        onClick: () => navigate('/teacher/quiz-editor?new=true'),
      },
      ...(!isMock
        ? [
            {
              id: 'change-password',
              label: 'Ubah Kata Sandi',
              icon: <KeyRound className="h-4.5 w-4.5" />,
              active: activeId === 'change-password',
              onClick: () => {
                if (onOpenChangePassword) {
                  onOpenChangePassword();
                } else {
                  navigate('/teacher/dashboard?changePassword=1');
                }
              },
              testId: 'btn-teacher-change-password',
            },
          ]
        : []),
    ];
  }

  return [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: <LayoutDashboard className="h-4.5 w-4.5" />,
      active: activeId === 'dashboard',
      onClick: () => navigate('/student/dashboard'),
      testId: 'tab-student-dashboard',
    },
    {
      id: 'profile',
      label: 'Profil Saya',
      icon: <User className="h-4.5 w-4.5" />,
      active: activeId === 'profile',
      onClick: () => navigate('/student/profile'),
      testId: 'tab-student-profile',
    },
  ];
}
