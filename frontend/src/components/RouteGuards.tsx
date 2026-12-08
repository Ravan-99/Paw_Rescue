import { useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Clock, LogOut, MapPin, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  getRoleHomePath,
  hasSeenWelcome,
  isPendingVolunteerUser,
} from '../lib/navigation';
import { useAuth } from '../context/useAuth';
import type { UserRole } from '../context/auth-context';
import { PillButton, Skeleton } from './ui';
import { WelcomePage } from '../pages/WelcomePage';

function GuardLoadingState() {
  const { t } = useTranslation();
  return (
    <div
      className="max-w-xl mx-auto px-4 py-12 space-y-4"
      role="status"
      aria-live="polite"
      aria-label={t('guards.checkingAuth')}
    >
      <Skeleton className="h-8 w-48 rounded-xl" />
      <Skeleton className="h-32 w-full rounded-[24px]" />
    </div>
  );
}

export function PendingVerificationScreen() {
  const { t } = useTranslation();
  const { signOut, refreshSession } = useAuth();
  const [refreshing, setRefreshing] = useState(false);

  return (
    <div className="max-w-lg mx-auto px-4 py-10">
      <section
        className="rounded-[30px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 sm:p-8 shadow-sm space-y-5"
        aria-labelledby="pending-verif-heading"
      >
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FEF3C7] text-[#92400E] text-xs font-bold">
          <Clock size={14} aria-hidden="true" />
          <span>{t('guards.pendingBadge')}</span>
        </div>

        <h1
          id="pending-verif-heading"
          className="text-2xl font-extrabold tracking-tight text-[#0F0F0F] dark:text-white"
        >
          {t('guards.pendingTitle')}
        </h1>

        <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3] leading-relaxed">
          {t('guards.pendingBody')}
        </p>

        <ul className="space-y-2 text-xs text-[#5C5C5C] dark:text-[#A3A3A3] bg-[#F7F7F7] dark:bg-[#141414] rounded-2xl p-4">
          <li className="flex items-start gap-2">
            <ShieldAlert size={14} className="mt-0.5 shrink-0 text-[#FFD60A]" aria-hidden="true" />
            <span>{t('guards.pendingChecklist1')}</span>
          </li>
          <li className="flex items-start gap-2">
            <MapPin size={14} className="mt-0.5 shrink-0 text-[#0F766E]" aria-hidden="true" />
            <span>{t('guards.pendingChecklist2')}</span>
          </li>
        </ul>

        <div className="flex flex-wrap gap-3 pt-2">
          <PillButton
            variant="yellow"
            disabled={refreshing}
            onClick={async () => {
              setRefreshing(true);
              try {
                await refreshSession?.();
              } finally {
                setRefreshing(false);
              }
            }}
          >
            <RefreshCw
              size={16}
              className={refreshing ? 'animate-spin' : undefined}
              aria-hidden="true"
            />
            <span>{t('guards.pendingRefresh')}</span>
          </PillButton>
          <Link to="/map">
            <PillButton variant="white">
              <MapPin size={16} aria-hidden="true" />
              <span>{t('nav.liveMap')}</span>
            </PillButton>
          </Link>
          <PillButton variant="white" onClick={() => void signOut()}>
            <LogOut size={16} aria-hidden="true" />
            <span>{t('guards.pendingSignOut')}</span>
          </PillButton>
        </div>
      </section>
    </div>
  );
}

export function EntryGate() {
  const { user, role, loading } = useAuth();

  if (loading) {
    return <GuardLoadingState />;
  }

  if (user) {
    return <Navigate to={getRoleHomePath(role, user)} replace />;
  }

  if (hasSeenWelcome()) {
    return <Navigate to="/home" replace />;
  }

  return <WelcomePage />;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <GuardLoadingState />;
  }

  if (!user) {
    return <Navigate to="/auth" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
}

export function RequireRole({
  roles,
  children,
}: {
  roles: UserRole[];
  children: ReactNode;
}) {
  const { user, role, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <GuardLoadingState />;
  }

  if (!user) {
    return <Navigate to="/auth" state={{ from: location.pathname }} replace />;
  }

  if (!roles.includes(role)) {
    const isVolunteerRoute =
      roles.includes('volunteer') || roles.includes('organization');
    if (isVolunteerRoute && isPendingVolunteerUser(user, role)) {
      return <PendingVerificationScreen />;
    }
    return <Navigate to="/home" replace />;
  }

  return <>{children}</>;
}
