import { createContext, useContext, type ReactNode } from 'react';
import type { EffectiveTheme } from '../lib/theme';
import type { UserProfile } from '../types';
import { Logo } from './Logo';
import { ThemeToggle } from './ThemeToggle';
import {
  AdminIcon,
  AppliedIcon,
  Button,
  FeedbackIcon,
  MoonIcon,
  PlusIcon,
  ProfileIcon,
  SunIcon,
  TrackerIcon,
} from './ui';

export type AppShellNavKey = 'tracker' | 'applied' | 'profile' | 'add' | 'admin';

export const AppShellExtrasContext = createContext<{
  onOpenFeedback?: () => void;
  onOpenAdmin?: () => void;
  isAdmin?: boolean;
}>({});

export interface AppShellProps {
  activeNav: AppShellNavKey;
  onNavigate: (nav: 'tracker' | 'applied' | 'profile') => void;
  onOpenAdd: () => void;
  onOpenFeedback?: () => void;
  onOpenAdmin?: () => void;
  trackerCount?: number;
  appliedCount?: number;
  profile: UserProfile | null;
  effectiveTheme: EffectiveTheme;
  onToggleTheme: () => void;
  /** Hide mobile bottom nav on Detail and Check-and-save screens (they show their own action bar). */
  hideMobileBottomNav?: boolean;
  children: ReactNode;
}

function getInitials(profile: UserProfile | null): string {
  const source = (profile?.fullName || profile?.firstName || profile?.email || 'OA').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function getProfileSubtitle(profile: UserProfile | null): string {
  if (!profile) return 'View profile';
  const bits = [profile.level, profile.institution].filter(
    (s): s is string => typeof s === 'string' && s.trim().length > 0
  );
  return bits.length > 0 ? bits.join(' · ') : 'View profile';
}

/**
 * Shared responsive application shell:
 * - Desktop (>=900px): sticky 256px left sidebar + max-w-[1120px] content area.
 * - Mobile (<900px): top bar (34px logo + 44px round theme button) + fixed bottom nav
 *   with safe-area-inset-bottom support (hidden when hideMobileBottomNav is true).
 */
export function AppShell({
  activeNav,
  onNavigate,
  onOpenAdd,
  onOpenFeedback,
  onOpenAdmin,
  trackerCount = 0,
  appliedCount = 0,
  profile,
  effectiveTheme,
  onToggleTheme,
  hideMobileBottomNav = false,
  children,
}: AppShellProps) {
  const extras = useContext(AppShellExtrasContext);
  const handleOpenFeedback = onOpenFeedback ?? extras.onOpenFeedback;
  const handleOpenAdmin = onOpenAdmin ?? extras.onOpenAdmin;
  const isAdmin = extras.isAdmin === true && Boolean(handleOpenAdmin);
  const isDark = effectiveTheme === 'dark';
  const navItems: Array<{
    key: 'tracker' | 'applied' | 'profile';
    label: string;
    count?: number;
    icon: ReactNode;
  }> = [
    {
      key: 'tracker',
      label: 'Tracker',
      count: trackerCount,
      icon: <TrackerIcon className="h-5 w-5 shrink-0" />,
    },
    {
      key: 'applied',
      label: 'Applied',
      count: appliedCount,
      icon: <AppliedIcon className="h-5 w-5 shrink-0" />,
    },
    {
      key: 'profile',
      label: 'Profile',
      icon: <ProfileIcon className="h-5 w-5 shrink-0" />,
    },
  ];

  const initials = getInitials(profile);
  const displayName = profile?.fullName || profile?.firstName || 'Student';
  const subtitle = getProfileSubtitle(profile);

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text)] min-[900px]:flex">
      {/* Desktop sticky sidebar (>=900px) */}
      <aside className="hidden min-[900px]:sticky min-[900px]:top-0 min-[900px]:flex min-[900px]:h-dvh min-[900px]:w-[256px] min-[900px]:shrink-0 min-[900px]:flex-col min-[900px]:gap-5 min-[900px]:border-r min-[900px]:border-[var(--border)] min-[900px]:bg-[var(--surface)] min-[900px]:px-4 min-[900px]:py-6">
        <a
          href="/"
          aria-label="Oya Apply tracker"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('tracker');
          }}
          className="inline-flex min-h-[44px] items-center self-start px-2"
        >
          <Logo size="sidebar" />
        </a>

        <Button variant="primary" fullWidth onClick={onOpenAdd}>
          <PlusIcon className="h-5 w-5 shrink-0" />
          <span>Add opportunity</span>
        </Button>

        <nav aria-label="Main navigation" className="flex flex-col gap-1">
          {navItems.map((item) => {
            const active = activeNav === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onNavigate(item.key)}
                className={`flex min-h-[48px] w-full items-center gap-3 rounded-[12px] px-3 text-left text-[17px] font-bold transition-colors duration-150 ${
                  active
                    ? 'border border-[var(--border)] bg-[var(--card)] text-[var(--text)]'
                    : 'border border-transparent text-[var(--text)] hover:bg-[var(--card)]/60'
                }`}
              >
                {item.icon}
                <span className="flex-1 truncate">{item.label}</span>
                {typeof item.count === 'number' && (
                  <span className="text-[15px] font-normal text-[var(--muted)] tabular-nums">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
          {isAdmin && handleOpenAdmin && (
            <button
              type="button"
              aria-current={activeNav === 'admin' ? 'page' : undefined}
              onClick={handleOpenAdmin}
              className={`flex min-h-[48px] w-full items-center gap-3 rounded-[12px] px-3 text-left text-[17px] font-bold transition-colors duration-150 ${
                activeNav === 'admin'
                  ? 'border border-[var(--border)] bg-[var(--card)] text-[var(--text)]'
                  : 'border border-transparent text-[var(--text)] hover:bg-[var(--card)]/60'
              }`}
            >
              <AdminIcon className="h-5 w-5 shrink-0" />
              <span className="flex-1 truncate">Admin</span>
            </button>
          )}
        </nav>

        <div className="mt-auto flex flex-col gap-2">
          {handleOpenFeedback && (
            <button
              type="button"
              onClick={handleOpenFeedback}
              className="flex min-h-[48px] w-full items-center gap-3 rounded-[12px] border border-transparent px-3 text-left text-[17px] font-bold text-[var(--text)] transition-colors duration-150 hover:bg-[var(--card)]/60"
            >
              <FeedbackIcon className="h-5 w-5 shrink-0" />
              <span>Send feedback</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-pressed={isDark}
            className="flex min-h-[48px] w-full items-center gap-3 rounded-[12px] border border-transparent px-3 text-left text-[17px] font-bold text-[var(--text)] transition-colors duration-150 hover:bg-[var(--card)]/60"
          >
            {isDark ? (
              <SunIcon className="h-5 w-5 shrink-0" />
            ) : (
              <MoonIcon className="h-5 w-5 shrink-0" />
            )}
            <span>{isDark ? 'Light mode' : 'Dark mode'}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('profile')}
            aria-current={activeNav === 'profile' ? 'page' : undefined}
            className="flex min-h-[56px] w-full items-center gap-3 rounded-[14px] border border-[var(--border)] bg-[var(--card)] p-2.5 text-left transition-colors duration-150 hover:border-[var(--borderStrong)]"
          >
            <span
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#f5ee9e] font-heading text-[15px] font-extrabold text-[#17253a]"
            >
              {initials}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-bold leading-[1.25] text-[var(--text)]">
                {displayName}
              </span>
              <span className="block truncate text-[13px] font-normal leading-[1.25] text-[var(--muted)]">
                {subtitle}
              </span>
            </span>
          </button>
        </div>
      </aside>

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile top row (<900px) */}
        <header className="flex items-center justify-between gap-4 px-5 pt-4 pb-2 min-[900px]:hidden">
          <a
            href="/"
            aria-label="Oya Apply tracker"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('tracker');
            }}
            className="inline-flex min-h-[44px] items-center"
          >
            <Logo size="topbar" />
          </a>
          <ThemeToggle effectiveTheme={effectiveTheme} onToggle={onToggleTheme} />
        </header>

        <main
          className={`mx-auto w-full max-w-[1120px] flex-1 p-[clamp(20px,3vw,48px)] ${
            hideMobileBottomNav
              ? 'pb-8'
              : 'pb-[calc(88px+env(safe-area-inset-bottom,0px))] min-[900px]:pb-[clamp(24px,3vw,48px)]'
          }`}
        >
          {children}
        </main>
      </div>

      {/* Mobile fixed bottom nav (<900px) */}
      {!hideMobileBottomNav && (
        <nav
          aria-label="Bottom navigation"
          className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-[var(--border)] bg-[var(--bg)] pb-[env(safe-area-inset-bottom,0px)] min-[900px]:hidden"
        >
          <BottomNavItem
            label="Tracker"
            active={activeNav === 'tracker'}
            onClick={() => onNavigate('tracker')}
            icon={<TrackerIcon className="h-5 w-5" />}
          />
          <BottomNavItem
            label="Applied"
            active={activeNav === 'applied'}
            onClick={() => onNavigate('applied')}
            icon={<AppliedIcon className="h-5 w-5" />}
          />
          <button
            type="button"
            aria-current={activeNav === 'add' ? 'page' : undefined}
            onClick={onOpenAdd}
            className={`flex min-h-[64px] flex-col items-center justify-center gap-1 px-1 text-[13px] font-bold leading-none transition-colors duration-150 ${
              activeNav === 'add' ? 'text-[var(--text)]' : 'text-[var(--muted)]'
            }`}
          >
            <span className="flex h-[30px] w-[56px] items-center justify-center rounded-full bg-[#246eb9] text-white">
              <PlusIcon className="h-5 w-5" strokeWidth={2.5} />
            </span>
            <span>Add</span>
          </button>
          <BottomNavItem
            label="Profile"
            active={activeNav === 'profile'}
            onClick={() => onNavigate('profile')}
            icon={<ProfileIcon className="h-5 w-5" />}
          />
        </nav>
      )}
    </div>
  );
}

function BottomNavItem({
  label,
  active,
  onClick,
  icon,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={`flex min-h-[64px] flex-col items-center justify-center gap-1 px-1 text-[13px] font-bold leading-none transition-colors duration-150 ${
        active ? 'text-[var(--text)]' : 'text-[var(--muted)]'
      }`}
    >
      <span
        className={`flex h-[30px] w-[56px] items-center justify-center rounded-full transition-colors duration-150 ${
          active ? 'border border-[var(--borderStrong)] bg-[var(--card)]' : ''
        }`}
      >
        {icon}
      </span>
      <span>{label}</span>
    </button>
  );
}
