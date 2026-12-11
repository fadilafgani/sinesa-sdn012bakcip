import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuthStore } from '@/features/auth/stores/auth-store';
import type { UserRole } from '@/types';

interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: UserRole[];
  allowGuest?: boolean;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, allowedRoles, allowGuest }) => {
  const { user, profile, loading } = useAuthStore();

  if (loading) {
    return (
      <div className="flex h-dvh w-full items-center justify-center bg-mesh">
        <div className="flex flex-col items-center gap-4">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-primary border-t-transparent"></div>
          <p className="text-sm font-medium text-muted-foreground">Memuat data kuis SINESA...</p>
        </div>
      </div>
    );
  }

  // Redirect to login if user is not authenticated, unless route explicitly allows guest
  if (!user || !profile) {
    if (allowGuest) {
      return <>{children}</>;
    }
    return <Navigate to="/login" replace />;
  }

  // Check role authorizations
  if (allowedRoles && !allowedRoles.includes(profile.role)) {
    // Redirect to respective dashboard if unauthorized
    if (profile.role === 'admin') {
      return <Navigate to="/admin/dashboard" replace />;
    } else if (profile.role === 'teacher') {
      return <Navigate to="/teacher/dashboard" replace />;
    } else {
      return <Navigate to="/student/dashboard" replace />;
    }
  }

  return <>{children}</>;
};
