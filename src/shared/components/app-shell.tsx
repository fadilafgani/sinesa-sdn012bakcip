import React, { useEffect, useState } from 'react';
import { LogOut, Menu, X } from 'lucide-react';
import { ThemeToggle } from '@/shared/components/theme-toggle';
import { LazyImage } from '@/shared/components/lazy-image';
import { useSettingsStore } from '@/features/settings';
import { getSafeMediaUrl } from '@/shared/utils/media';
import type { AppNavItem } from '@/shared/utils/module-nav';

export type { AppNavItem };

export interface AppShellProps {
  roleLabel: 'Admin' | 'Guru' | 'Siswa';
  roleFullLabel: 'Administrator' | 'Guru' | 'Siswa';
  pageTitle: string;
  pageDescription?: string;
  navItems: AppNavItem[];
  onLogout: () => void;
  headerActions?: React.ReactNode;
  brandLogoTestId?: string;
  brandNameTestId?: string;
  isMock?: boolean;
  userName?: string;
  userAvatarUrl?: string | null;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  roleLabel,
  roleFullLabel,
  pageTitle,
  pageDescription,
  navItems,
  onLogout,
  headerActions,
  brandLogoTestId,
  brandNameTestId,
  isMock,
  userName,
  userAvatarUrl,
  children,
}) => {
  const settings = useSettingsStore((s) => s.settings);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  useEffect(() => {
    const appName = settings.app_name || 'SINESA';
    document.title = pageTitle ? `${pageTitle} — ${appName}` : appName;
  }, [pageTitle, settings.app_name]);

  const handleToggleSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setIsMobileSidebarOpen((prev) => !prev);
    } else {
      setIsSidebarCollapsed((prev) => !prev);
    }
  };

  const handleNavClick = (item: AppNavItem) => {
    item.onClick();
    setIsMobileSidebarOpen(false);
  };

  const displayName = userName || `${roleLabel} SINESA`;
  const avatarSrc =
    getSafeMediaUrl(userAvatarUrl) ||
    `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(displayName)}`;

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

      {/* 1. UNIFIED SIDEBAR NAVIGATION */}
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
                <img
                  data-testid={brandLogoTestId}
                  src={settings.app_logo || '/logo-sdn012.png'}
                  alt={`Logo ${settings.school_name || 'SINESA'}`}
                  className="h-8 w-8 object-contain"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = '/logo-sdn012.png';
                  }}
                />
              </div>
              <div className="min-w-0">
                <h1
                  data-testid={brandNameTestId}
                  className="font-extrabold text-base tracking-tight leading-none text-foreground truncate"
                >
                  {settings.app_name || 'SINESA'} {roleLabel}
                </h1>
                <span className="text-[9px] text-muted-foreground font-black uppercase tracking-wider block mt-1 truncate max-w-[140px]">
                  {settings.school_name || 'Portal Pembelajaran'}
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
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={item.testId}
                onClick={() => handleNavClick(item)}
                className={`w-full flex items-center gap-3 px-4 py-3 min-h-[44px] rounded-2xl text-sm font-semibold transition active:scale-[0.98] cursor-pointer text-left ${
                  item.active
                    ? 'bg-primary text-primary-foreground shadow-md shadow-primary/20'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
                }`}
              >
                <span className="shrink-0">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        {/* Sidebar Footer Account */}
        <div className="p-4 border-t border-border bg-muted/20 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <LazyImage
                src={avatarSrc}
                alt={displayName}
                containerClassName="h-9 w-9 rounded-xl border bg-background shrink-0"
                className="h-full w-full object-cover"
              />
              <div className="text-left min-w-0">
                <p className="text-xs font-black text-foreground max-w-[110px] truncate leading-tight">
                  {displayName}
                </p>
                <span className="text-[9px] font-black text-muted-foreground uppercase">
                  {roleFullLabel}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onLogout}
              className="p-2 rounded-xl text-destructive hover:bg-destructive/10 border border-transparent hover:border-destructive/20 active:scale-95 transition shrink-0 cursor-pointer"
              title="Keluar"
              aria-label="Keluar"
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
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={handleToggleSidebar}
              className="p-2 -ml-1 sm:-ml-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/50 transition active:scale-95 shrink-0 cursor-pointer"
              title="Buka / Tutup Menu"
              aria-label="Buka / Tutup Menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-base sm:text-lg font-black text-foreground tracking-tight truncate">
                  {pageTitle}
                </h2>
                {isMock && (
                  <span className="rounded bg-amber-500/10 border border-amber-500/30 px-1.5 py-0.5 text-[8px] font-bold text-amber-500 uppercase tracking-widest shrink-0">
                    Demo Mode
                  </span>
                )}
              </div>
              {pageDescription && (
                <p
                  data-testid="page-description"
                  className="text-[11px] sm:text-xs text-muted-foreground leading-snug line-clamp-2 sm:line-clamp-1 mt-0.5"
                >
                  {pageDescription}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {headerActions}
            <ThemeToggle />
          </div>
        </header>

        {/* Active Page Body */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
};
export default AppShell;
