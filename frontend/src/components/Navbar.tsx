import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Bell,
  Camera,
  ChevronDown,
  Clock,
  LogIn,
  LogOut,
  Menu,
  Moon,
  PawPrint,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { useUiStore } from '../stores/uiStore';
import { LanguageToggle } from './ui/LanguageToggle';
import {
  getRoleHomePath,
  getRoleNavItems,
  resolveNavRole,
  type RoleNavConfigItem,
} from '../lib/navigation';
import {
  fetchVolunteerAvailability,
  updateVolunteerAvailability,
} from '../lib/api';
import { supabase } from '../lib/supabase';
import { cn } from '../lib/cn';

interface NavAlertItem {
  id: string;
  title: string;
  timestamp: string;
  read: boolean;
  to: string;
}

function getUserInitials(email?: string | null, fullName?: string): string {
  const source = (fullName || email || 'P').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function Navbar({
  onMenuOpenChange,
}: {
  onMenuOpenChange?: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const { user, session, role, loading, signOut } = useAuth();
  const { theme, toggleTheme } = useUiStore();
  const location = useLocation();
  const navigate = useNavigate();

  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [reconnecting, setReconnecting] = useState(false);
  const [onDuty, setOnDuty] = useState(false);
  const [togglingDuty, setTogglingDuty] = useState(false);
  const [alerts, setAlerts] = useState<NavAlertItem[]>([]);

  const notifBtnRef = useRef<HTMLButtonElement>(null);
  const notifMenuRef = useRef<HTMLDivElement>(null);
  const avatarBtnRef = useRef<HTMLButtonElement>(null);
  const avatarMenuRef = useRef<HTMLDivElement>(null);

  const navRole = resolveNavRole(user, role);
  const navItems = useMemo(() => getRoleNavItems(navRole), [navRole]);
  const brandTarget = user ? getRoleHomePath(role, user) : '/home';
  const unreadCount = alerts.filter((a) => !a.read).length;

  useEffect(() => {
    onMenuOpenChange?.(menuOpen);
  }, [menuOpen, onMenuOpenChange]);

  useEffect(() => {
    if (navRole !== 'volunteer' || !session?.access_token) return;
    let active = true;
    void fetchVolunteerAvailability(session.access_token)
      .then((res) => {
        if (active && typeof res.profile?.is_on_duty === 'boolean') {
          setOnDuty(res.profile.is_on_duty);
        }
      })
      .catch(() => {
        // Non-critical initial sync
      });
    return () => {
      active = false;
    };
  }, [navRole, session?.access_token]);

  useEffect(() => {
    function onScroll() {
      setScrolled(window.scrollY > 4);
    }
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    function handleOnline() {
      setIsOnline(true);
      setReconnecting(false);
    }
    function handleOffline() {
      setIsOnline(false);
      setReconnecting(false);
    }
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Live Supabase Realtime alerts for logged-in users
  useEffect(() => {
    if (!user || !supabase) return;
    const channel = supabase
      .channel('navbar-alerts')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'reports' },
        (payload) => {
          const row = payload.new as {
            id?: string;
            species?: string;
            condition?: string;
          };
          if (!row?.id) return;
          setAlerts((prev) => [
            {
              id: `${row.id}-${Date.now()}`,
              title: `${row.species ?? 'Animal'} · ${row.condition ?? 'New alert'}`,
              timestamp: t('nav.justNow'),
              read: false,
              to:
                navRole === 'volunteer' || navRole === 'admin'
                  ? `/cases/${row.id}`
                  : `/track/${row.id}`,
            },
            ...prev.slice(0, 9),
          ]);
        },
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setReconnecting(true);
        } else if (status === 'SUBSCRIBED') {
          setReconnecting(false);
        }
      });

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [user, navRole, t]);

  // Close dropdowns on outside click or Escape
  useEffect(() => {
    if (!notifOpen && !avatarOpen) return;
    function handlePointerDown(e: MouseEvent) {
      const target = e.target as Node;
      if (
        notifOpen &&
        !notifMenuRef.current?.contains(target) &&
        !notifBtnRef.current?.contains(target)
      ) {
        setNotifOpen(false);
      }
      if (
        avatarOpen &&
        !avatarMenuRef.current?.contains(target) &&
        !avatarBtnRef.current?.contains(target)
      ) {
        setAvatarOpen(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (notifOpen) {
          setNotifOpen(false);
          notifBtnRef.current?.focus();
        }
        if (avatarOpen) {
          setAvatarOpen(false);
          avatarBtnRef.current?.focus();
        }
      }
    }
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [notifOpen, avatarOpen]);

  useEffect(() => {
    if (avatarOpen) {
      avatarMenuRef.current
        ?.querySelector<HTMLElement>('[role="menuitem"]')
        ?.focus();
    }
  }, [avatarOpen]);

  useEffect(() => {
    if (notifOpen) {
      notifMenuRef.current
        ?.querySelector<HTMLElement>('[role="menuitem"]')
        ?.focus();
    }
  }, [notifOpen]);

  function handleMenuKeyDown(
    e: ReactKeyboardEvent<HTMLDivElement>,
    containerRef: React.RefObject<HTMLDivElement | null>,
    closeFn: () => void,
    triggerRef: React.RefObject<HTMLButtonElement | null>,
  ) {
    const items = Array.from(
      containerRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ??
        [],
    );
    if (!items.length) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    } else if (e.key === 'Tab') {
      closeFn();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeFn();
      triggerRef.current?.focus();
    }
  }

  async function handleToggleOnDuty() {
    if (!session?.access_token || togglingDuty) return;
    const next = !onDuty;
    setOnDuty(next);
    setTogglingDuty(true);
    try {
      await updateVolunteerAvailability(session.access_token, {
        is_on_duty: next,
      });
    } catch {
      setOnDuty(!next);
    } finally {
      setTogglingDuty(false);
    }
  }

  function handleAnchorNav(item: RoleNavConfigItem) {
    setMenuOpen(false);
    const [basePath, hash] = item.to.split('#');
    if (location.pathname !== basePath) {
      navigate(item.to);
      if (hash) {
        window.setTimeout(() => {
          document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth' });
        }, 120);
      }
      return;
    }
    if (hash) {
      document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth' });
    }
  }

  const connectivityLabel = !isOnline
    ? t('nav.statusOffline')
    : reconnecting
      ? t('nav.statusReconnecting')
      : t('nav.statusOnline');

  const connectivityDotClass = !isOnline
    ? 'bg-red-500'
    : reconnecting
      ? 'bg-amber-400 animate-pulse'
      : 'bg-emerald-500';

  const fullName =
    (user?.user_metadata?.full_name as string | undefined) ?? undefined;
  const initials = getUserInitials(user?.email, fullName);
  const roleBadgeLabel =
    navRole === 'admin'
      ? t('auth.roles.admin')
      : navRole === 'volunteer'
        ? t('auth.roles.volunteer')
        : navRole === 'unverified_volunteer'
          ? t('nav.awaitingVerification')
          : t('auth.roles.public_user');

  return (
    <header
      className={cn(
        'sticky top-0 z-40 bg-white/85 dark:bg-[#0F0F0F]/85 backdrop-blur-xl border-b border-[#E5E5E5]/80 dark:border-[#2E2E2E] transition-shadow duration-200',
        scrolled &&
          'shadow-[0_6px_24px_rgba(15,15,15,0.08)] dark:shadow-[0_6px_24px_rgba(0,0,0,0.45)]',
      )}
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2 lg:gap-4">
        {/* Left: Logo + Wordmark */}
        <Link
          to={brandTarget}
          onClick={() => setMenuOpen(false)}
          className="inline-flex items-center gap-2 min-h-[40px] font-extrabold text-base lg:text-lg tracking-tight text-[#0F0F0F] dark:text-white shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD60A] rounded-lg"
        >
          <span
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[#FFD60A] text-[#0F0F0F] shadow-xs"
            aria-hidden="true"
          >
            <PawPrint size={19} strokeWidth={2.2} />
          </span>
          <span>{t('app.name')}</span>
        </Link>

        {/* Center: Role-based primary links (max 4, subtle 2px yellow underline active indicator) */}
        <nav
          aria-label={t('nav.ariaLabel')}
          className="hidden md:flex flex-1 items-center justify-center gap-0.5 lg:gap-1 min-w-0"
        >
          {navItems.slice(0, 4).map((item) => {
            if (item.disabled) {
              return (
                <span
                  key={item.id}
                  aria-disabled="true"
                  title={t(item.disabledReasonKey ?? 'nav.awaitingVerificationTooltip')}
                  className="inline-flex items-center h-10 px-2 lg:px-3 text-[13px] lg:text-sm font-medium text-[#5C5C5C]/50 dark:text-[#A3A3A3]/50 cursor-not-allowed whitespace-nowrap"
                >
                  {t(item.labelKey)}
                </span>
              );
            }

            if (item.isAnchor) {
              return (
                <Link
                  key={item.id}
                  to={item.to}
                  onClick={(e) => {
                    e.preventDefault();
                    handleAnchorNav(item);
                  }}
                  className="inline-flex items-center h-10 px-2 lg:px-3 text-[13px] lg:text-sm font-medium text-[#5C5C5C] hover:text-[#0F0F0F] dark:text-[#A3A3A3] dark:hover:text-white transition-colors whitespace-nowrap rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD60A]"
                >
                  {t(item.labelKey)}
                </Link>
              );
            }

            return (
              <NavLink
                key={item.id}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    'relative inline-flex items-center h-16 px-2 lg:px-3 text-[13px] lg:text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-[#FFD60A]',
                    isActive
                      ? 'text-[#0F0F0F] dark:text-white font-semibold after:absolute after:inset-x-2 after:bottom-0 after:h-[2px] after:bg-[#FFD60A] after:rounded-full'
                      : 'text-[#5C5C5C] hover:text-[#0F0F0F] dark:text-[#A3A3A3] dark:hover:text-white',
                  )
                }
              >
                {t(item.labelKey)}
              </NavLink>
            );
          })}
        </nav>

        {/* Right Utilities Group */}
        <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
          {/* Unobtrusive connectivity dot */}
          <span
            role="status"
            aria-label={connectivityLabel}
            title={connectivityLabel}
            className="inline-flex items-center justify-center w-5 h-5"
          >
            <span className={cn('w-2 h-2 rounded-full', connectivityDotClass)} />
          </span>

          {/* Desktop language segmented control & 40px theme toggle */}
          <div className="hidden md:flex items-center gap-1.5 lg:gap-2">
            <LanguageToggle />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={t('nav.themeToggle')}
              className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] text-[#0F0F0F] dark:text-white hover:bg-[#F4F4F4] dark:hover:bg-[#262626] cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD60A]"
            >
              {theme === 'dark' ? (
                <Sun size={17} strokeWidth={2} aria-hidden="true" />
              ) : (
                <Moon size={17} strokeWidth={2} aria-hidden="true" />
              )}
            </button>
          </div>

          {loading ? (
            <div
              aria-hidden="true"
              className="w-28 md:w-40 h-10 rounded-full bg-black/10 dark:bg-white/10 animate-pulse"
            />
          ) : (
            <>
              {/* Role-specific primary action on desktop */}
              {(navRole === 'logged_out' || navRole === 'citizen') && (
                <Link
                  to="/report"
                  className="hidden md:inline-flex items-center gap-1.5 lg:gap-2 h-10 px-3 lg:px-4 rounded-full bg-[#FFD60A] hover:bg-[#EAC300] text-[#0F0F0F] text-xs lg:text-sm font-bold tracking-tight shadow-xs transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F0F0F] dark:focus-visible:outline-[#FFD60A]"
                >
                  <Camera size={15} strokeWidth={2.2} aria-hidden="true" />
                  <span>{t('nav.reportAnimal')}</span>
                </Link>
              )}

              {navRole === 'volunteer' && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={onDuty}
                  disabled={togglingDuty}
                  onClick={() => void handleToggleOnDuty()}
                  className={cn(
                    'hidden md:inline-flex items-center gap-2 h-10 px-3.5 rounded-full text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap',
                    onDuty
                      ? 'bg-[#FFD60A] border-[#FFD60A] text-[#0F0F0F]'
                      : 'bg-white dark:bg-[#1C1C1C] border-[#E5E5E5] dark:border-[#2E2E2E] text-[#5C5C5C] dark:text-[#A3A3A3]',
                  )}
                >
                  <span
                    className={cn(
                      'w-2 h-2 rounded-full',
                      onDuty ? 'bg-emerald-600' : 'bg-neutral-400',
                    )}
                  />
                  <span>{onDuty ? t('nav.onDuty') : t('nav.offDuty')}</span>
                </button>
              )}

              {navRole === 'unverified_volunteer' && (
                <span className="hidden md:inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-800 dark:text-amber-300 text-xs font-semibold whitespace-nowrap">
                  <Clock size={13} aria-hidden="true" />
                  <span>{t('nav.awaitingVerification')}</span>
                </span>
              )}

              {user ? (
                <>
                  {/* Notification bell (logged-in users, mobile + desktop) */}
                  <div className="relative">
                    <button
                      ref={notifBtnRef}
                      type="button"
                      aria-label={t('nav.notifications')}
                      aria-expanded={notifOpen}
                      aria-haspopup="menu"
                      onClick={() => {
                        setAvatarOpen(false);
                        setNotifOpen((prev) => !prev);
                      }}
                      className="relative inline-flex items-center justify-center w-10 h-10 rounded-full bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] text-[#0F0F0F] dark:text-white hover:bg-[#F4F4F4] dark:hover:bg-[#262626] cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD60A]"
                    >
                      <Bell size={17} strokeWidth={2} aria-hidden="true" />
                      {unreadCount > 0 && (
                        <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FFD60A] text-[#0F0F0F] text-[10px] font-extrabold flex items-center justify-center">
                          {unreadCount > 9 ? '9+' : unreadCount}
                        </span>
                      )}
                    </button>

                    {notifOpen && (
                      <div
                        ref={notifMenuRef}
                        role="menu"
                        aria-label={t('nav.notifications')}
                        onKeyDown={(e) =>
                          handleMenuKeyDown(
                            e,
                            notifMenuRef,
                            () => setNotifOpen(false),
                            notifBtnRef,
                          )
                        }
                        className="absolute right-0 mt-2 w-72 rounded-2xl bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] shadow-xl p-2 z-50"
                      >
                        <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-[#E5E5E5] dark:border-[#2E2E2E]">
                          <span className="text-xs font-bold text-[#0F0F0F] dark:text-white">
                            {t('nav.notifications')}
                          </span>
                          {unreadCount > 0 && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() =>
                                setAlerts((prev) =>
                                  prev.map((a) => ({ ...a, read: true })),
                                )
                              }
                              className="text-[11px] font-semibold text-[#5C5C5C] hover:text-[#0F0F0F] dark:text-[#A3A3A3] dark:hover:text-white cursor-pointer"
                            >
                              {t('nav.markAllRead')}
                            </button>
                          )}
                        </div>
                        <div className="max-h-64 overflow-y-auto py-1">
                          {alerts.length === 0 ? (
                            <p className="px-3 py-5 text-center text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
                              {t('nav.noNotifications')}
                            </p>
                          ) : (
                            alerts.map((alert) => (
                              <button
                                key={alert.id}
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setAlerts((prev) =>
                                    prev.map((a) =>
                                      a.id === alert.id ? { ...a, read: true } : a,
                                    ),
                                  );
                                  setNotifOpen(false);
                                  navigate(alert.to);
                                }}
                                className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#F4F4F4] dark:hover:bg-[#262626] flex flex-col gap-0.5 cursor-pointer"
                              >
                                <span className="text-xs font-semibold text-[#0F0F0F] dark:text-white">
                                  {alert.title}
                                </span>
                                <span className="text-[11px] text-[#5C5C5C] dark:text-[#A3A3A3]">
                                  {alert.timestamp}
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Avatar menu */}
                  <div className="relative">
                    <button
                      ref={avatarBtnRef}
                      type="button"
                      aria-label={t('nav.accountMenu')}
                      aria-expanded={avatarOpen}
                      aria-haspopup="menu"
                      onClick={() => {
                        setNotifOpen(false);
                        setAvatarOpen((prev) => !prev);
                      }}
                      className="inline-flex items-center gap-1.5 h-10 pl-1.5 pr-2.5 rounded-full bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] hover:bg-[#F4F4F4] dark:hover:bg-[#262626] cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD60A]"
                    >
                      <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#0F0F0F] dark:bg-[#FFD60A] text-white dark:text-[#0F0F0F] text-xs font-extrabold">
                        {initials}
                      </span>
                      <ChevronDown
                        size={14}
                        className="hidden sm:block text-[#5C5C5C] dark:text-[#A3A3A3]"
                        aria-hidden="true"
                      />
                    </button>

                    {avatarOpen && (
                      <div
                        ref={avatarMenuRef}
                        role="menu"
                        aria-label={t('nav.accountMenu')}
                        onKeyDown={(e) =>
                          handleMenuKeyDown(
                            e,
                            avatarMenuRef,
                            () => setAvatarOpen(false),
                            avatarBtnRef,
                          )
                        }
                        className="absolute right-0 mt-2 w-60 rounded-2xl bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] shadow-xl p-2 z-50"
                      >
                        <div className="px-3 py-2 border-b border-[#E5E5E5] dark:border-[#2E2E2E]">
                          <p className="text-xs font-bold text-[#0F0F0F] dark:text-white truncate">
                            {fullName ?? user.email}
                          </p>
                          <span className="mt-1 inline-flex items-center px-2 py-0.5 rounded-full bg-[#FFD60A]/25 text-[#0F0F0F] dark:text-[#FFD60A] text-[10px] font-bold">
                            {roleBadgeLabel}
                          </span>
                        </div>

                        <div className="py-1 space-y-0.5">
                          {navRole === 'volunteer' && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => void handleToggleOnDuty()}
                              className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-[#0F0F0F] dark:text-white hover:bg-[#F4F4F4] dark:hover:bg-[#262626] cursor-pointer"
                            >
                              <span>{onDuty ? t('nav.onDuty') : t('nav.offDuty')}</span>
                              <span
                                className={cn(
                                  'w-2.5 h-2.5 rounded-full',
                                  onDuty ? 'bg-emerald-500' : 'bg-neutral-400',
                                )}
                              />
                            </button>
                          )}

                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setAvatarOpen(false);
                              navigate('/auth');
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-[#0F0F0F] dark:text-white hover:bg-[#F4F4F4] dark:hover:bg-[#262626] cursor-pointer"
                          >
                            <UserIcon size={14} aria-hidden="true" />
                            <span>{t('nav.profile')}</span>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setAvatarOpen(false);
                              navigate('/welcome');
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-[#0F0F0F] dark:text-white hover:bg-[#F4F4F4] dark:hover:bg-[#262626] cursor-pointer"
                          >
                            <PawPrint size={14} aria-hidden="true" />
                            <span>{t('nav.aboutWelcome')}</span>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setAvatarOpen(false);
                              void signOut();
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-[#DC2626] dark:text-[#F87171] hover:bg-[#F4F4F4] dark:hover:bg-[#262626] cursor-pointer"
                          >
                            <LogOut size={14} aria-hidden="true" />
                            <span>{t('nav.signOut')}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <Link
                  to="/auth"
                  className="hidden md:inline-flex items-center gap-1.5 h-10 px-3.5 rounded-full text-sm font-semibold text-[#0F0F0F] dark:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD60A]"
                >
                  <LogIn size={15} strokeWidth={2} aria-hidden="true" />
                  <span>{t('nav.signIn')}</span>
                </Link>
              )}
            </>
          )}

          {/* Mobile 40px Hamburger button */}
          <button
            type="button"
            className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-full bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] text-[#0F0F0F] dark:text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD60A]"
            aria-expanded={menuOpen}
            aria-controls="mobile-navigation"
            aria-label={menuOpen ? t('nav.menuClose') : t('nav.menuOpen')}
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {/* Mobile secondary drawer (language, theme, settings, sign in/out) */}
      {menuOpen && (
        <div
          id="mobile-navigation"
          aria-label={t('nav.ariaLabel')}
          className="md:hidden border-t border-[#E5E5E5] dark:border-[#2E2E2E] bg-white dark:bg-[#0F0F0F] px-4 py-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-3">
            <LanguageToggle />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={t('nav.themeToggle')}
              className="inline-flex items-center gap-2 h-10 px-3.5 rounded-full bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] text-xs font-semibold text-[#0F0F0F] dark:text-white cursor-pointer"
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
              <span>{theme === 'dark' ? t('nav.lightMode') : t('nav.darkMode')}</span>
            </button>
          </div>

          {navRole === 'unverified_volunteer' && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-800 dark:text-amber-300 text-xs font-semibold">
              <Clock size={13} aria-hidden="true" />
              <span>{t('nav.awaitingVerification')}</span>
            </div>
          )}

          {navRole === 'volunteer' && (
            <button
              type="button"
              role="switch"
              aria-checked={onDuty}
              disabled={togglingDuty}
              onClick={() => void handleToggleOnDuty()}
              className="flex items-center justify-between w-full px-4 min-h-[44px] rounded-full border border-[#E5E5E5] dark:border-[#2E2E2E] text-sm font-semibold"
            >
              <span>{onDuty ? t('nav.onDuty') : t('nav.offDuty')}</span>
              <span
                className={cn(
                  'w-2.5 h-2.5 rounded-full',
                  onDuty ? 'bg-emerald-500' : 'bg-neutral-400',
                )}
              />
            </button>
          )}

          <NavLink
            to="/welcome"
            onClick={() => setMenuOpen(false)}
            className="flex items-center gap-2 px-4 min-h-[44px] rounded-full text-sm font-semibold hover:bg-[#F4F4F4] dark:hover:bg-[#1C1C1C]"
          >
            <PawPrint size={16} aria-hidden="true" />
            <span>{t('nav.aboutWelcome')}</span>
          </NavLink>

          {user ? (
            <>
              <NavLink
                to="/auth"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-2 px-4 min-h-[44px] rounded-full text-sm font-semibold hover:bg-[#F4F4F4] dark:hover:bg-[#1C1C1C]"
              >
                <UserIcon size={16} aria-hidden="true" />
                <span>{t('nav.profile')}</span>
              </NavLink>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void signOut();
                }}
                className="flex items-center gap-2 w-full px-4 min-h-[44px] rounded-full text-sm font-semibold text-left text-[#DC2626] dark:text-[#F87171] hover:bg-[#F4F4F4] dark:hover:bg-[#1C1C1C] cursor-pointer"
              >
                <LogOut size={16} aria-hidden="true" />
                <span>{t('nav.signOut')}</span>
              </button>
            </>
          ) : (
            <NavLink
              to="/auth"
              onClick={() => setMenuOpen(false)}
              className="flex items-center gap-2 px-4 min-h-[44px] rounded-full text-sm font-semibold hover:bg-[#F4F4F4] dark:hover:bg-[#1C1C1C]"
            >
              <LogIn size={16} aria-hidden="true" />
              <span>{t('nav.signIn')}</span>
            </NavLink>
          )}
        </div>
      )}
    </header>
  );
}
