import { useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Briefcase,
  Camera,
  ClipboardList,
  Home,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  Moon,
  PawPrint,
  ShieldCheck,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { useUiStore } from '../stores/uiStore';
import { FloatingBottomNav, type BottomNavItem } from './ui/FloatingBottomNav';
import { LanguageToggle } from './ui/LanguageToggle';
import { getRoleHomePath, hasSeenWelcome } from '../lib/navigation';

interface NavRouteItem {
  to: string;
  label: string;
  icon: ReactNode;
}

export function Layout({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { user, role, signOut } = useAuth();
  const { theme, toggleTheme } = useUiStore();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  // Full-bleed dark mobile onboarding renders without top/bottom chrome
  const isFirstLaunchSplash =
    location.pathname === '/' && !user && !hasSeenWelcome();
  if (location.pathname === '/welcome' || isFirstLaunchSplash) {
    return <>{children}</>;
  }

  const closeMenu = () => setMenuOpen(false);

  const isAdmin = role === 'admin';
  const isVerifiedVolunteer = role === 'volunteer' || role === 'organization';
  const brandTarget = user ? getRoleHomePath(role, user) : '/home';

  const roleNavItems: NavRouteItem[] = isAdmin
    ? [
        {
          to: '/admin',
          label: t('nav.adminHome'),
          icon: <ShieldCheck size={18} strokeWidth={2.1} aria-hidden="true" />,
        },
        {
          to: '/map',
          label: t('nav.liveMap'),
          icon: <MapPin size={18} strokeWidth={2.1} aria-hidden="true" />,
        },
        {
          to: '/volunteer',
          label: t('nav.volunteerDashboard'),
          icon: <Users size={18} strokeWidth={2.1} aria-hidden="true" />,
        },
      ]
    : isVerifiedVolunteer
      ? [
          {
            to: '/volunteer',
            label: t('nav.volunteerHome'),
            icon: <Home size={18} strokeWidth={2.1} aria-hidden="true" />,
          },
          {
            to: '/map',
            label: t('nav.liveMap'),
            icon: <MapPin size={18} strokeWidth={2.1} aria-hidden="true" />,
          },
          {
            to: '/my-cases',
            label: t('nav.myCases'),
            icon: <Briefcase size={18} strokeWidth={2.1} aria-hidden="true" />,
          },
          {
            to: '/report',
            label: t('nav.reportAnimal'),
            icon: <Camera size={18} strokeWidth={2.1} aria-hidden="true" />,
          },
        ]
      : [
          {
            to: '/home',
            label: t('nav.home'),
            icon: <Home size={18} strokeWidth={2.1} aria-hidden="true" />,
          },
          {
            to: '/report',
            label: t('nav.reportAnimal'),
            icon: <Camera size={18} strokeWidth={2.1} aria-hidden="true" />,
          },
          {
            to: '/map',
            label: t('nav.liveMap'),
            icon: <MapPin size={18} strokeWidth={2.1} aria-hidden="true" />,
          },
          {
            to: '/my-reports',
            label: t('nav.myReports'),
            icon: <ClipboardList size={18} strokeWidth={2.1} aria-hidden="true" />,
          },
        ];

  const bottomNavItems: BottomNavItem[] = roleNavItems.map((item) => ({
    id: item.to,
    label: item.label,
    icon: item.icon,
    active:
      location.pathname === item.to ||
      (item.to !== '/home' && location.pathname.startsWith(`${item.to}/`)),
    onClick: () => {
      closeMenu();
      navigate(item.to);
    },
  }));

  const handleHowItWorks = () => {
    closeMenu();
    if (location.pathname !== '/home') {
      navigate('/home#how-it-works');
      window.setTimeout(() => {
        document
          .getElementById('how-it-works')
          ?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
      return;
    }
    document
      .getElementById('how-it-works')
      ?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-pastel-canvas text-[#0F0F0F] dark:text-[#FAFAFA]">
      <a className="skip-link" href="#main-content">
        {t('nav.skipToContent')}
      </a>

      <header className="sticky top-0 z-40 bg-white/80 dark:bg-[#0F0F0F]/85 backdrop-blur-xl border-b border-[#E5E5E5]/80 dark:border-[#2E2E2E]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <Link
            to={brandTarget}
            onClick={closeMenu}
            className="inline-flex items-center gap-2.5 min-h-[44px] font-extrabold text-lg tracking-tight text-[#0F0F0F] dark:text-white"
          >
            <span
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[#FFD60A] text-[#0F0F0F] shadow-xs"
              aria-hidden="true"
            >
              <PawPrint size={20} strokeWidth={2.2} />
            </span>
            <span>{t('app.name')}</span>
          </Link>

          {/* Desktop nav */}
          <nav
            aria-label={t('nav.ariaLabel')}
            className="hidden md:flex items-center gap-1"
          >
            {roleNavItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `px-3.5 py-2 rounded-full text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#0F0F0F] text-white dark:bg-white dark:text-[#0F0F0F]'
                      : 'text-[#5C5C5C] hover:text-[#0F0F0F] hover:bg-black/5 dark:text-[#A3A3A3] dark:hover:text-white dark:hover:bg-white/10'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}

            {!isAdmin && !isVerifiedVolunteer && (
              <Link
                to="/home#how-it-works"
                onClick={handleHowItWorks}
                className="px-3.5 py-2 rounded-full text-sm font-medium text-[#5C5C5C] hover:text-[#0F0F0F] hover:bg-black/5 dark:text-[#A3A3A3] dark:hover:text-white dark:hover:bg-white/10 transition-colors"
              >
                {t('nav.howItWorks')}
              </Link>
            )}
          </nav>

          {/* Right controls */}
          <div className="flex items-center gap-2">
            <LanguageToggle />

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={t('nav.themeToggle')}
              className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] text-[#0F0F0F] dark:text-white hover:bg-[#F4F4F4] dark:hover:bg-[#262626] cursor-pointer transition-colors"
            >
              {theme === 'dark' ? (
                <Sun size={18} strokeWidth={2} />
              ) : (
                <Moon size={18} strokeWidth={2} />
              )}
            </button>

            {!isAdmin && (
              <Link
                to="/report"
                className="hidden sm:inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full bg-[#FFD60A] hover:bg-[#EAC300] text-[#0F0F0F] text-sm font-bold tracking-tight shadow-xs transition-colors"
              >
                <Camera size={16} strokeWidth={2.2} aria-hidden="true" />
                <span>{t('nav.reportAnimal')}</span>
              </Link>
            )}

            {user ? (
              <button
                type="button"
                onClick={() => void signOut()}
                aria-label={t('nav.signOut')}
                className="hidden md:inline-flex items-center justify-center w-11 h-11 rounded-full bg-[#F4F4F4] dark:bg-[#262626] text-[#0F0F0F] dark:text-white cursor-pointer"
              >
                <LogOut size={17} strokeWidth={2} />
              </button>
            ) : (
              <Link
                to="/auth"
                aria-label={t('nav.signIn')}
                className="hidden md:inline-flex items-center justify-center w-11 h-11 rounded-full bg-[#0F0F0F] text-white dark:bg-white dark:text-[#0F0F0F] hover:opacity-90 transition-opacity"
              >
                <LogIn size={17} strokeWidth={2} />
              </Link>
            )}

            <button
              type="button"
              className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-full bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] cursor-pointer"
              aria-expanded={menuOpen}
              aria-controls="mobile-navigation"
              aria-label={menuOpen ? t('nav.menuClose') : t('nav.menuOpen')}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              {menuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>

        {/* Mobile menu drawer */}
        {menuOpen && (
          <nav
            id="mobile-navigation"
            aria-label={t('nav.ariaLabel')}
            className="md:hidden border-t border-[#E5E5E5] dark:border-[#2E2E2E] bg-white dark:bg-[#0F0F0F] px-4 py-4 space-y-2"
          >
            {roleNavItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={closeMenu}
                className="flex items-center gap-2.5 px-4 min-h-[44px] rounded-full text-sm font-semibold hover:bg-[#F4F4F4] dark:hover:bg-[#1C1C1C]"
              >
                {item.icon}
                <span>{item.label}</span>
              </NavLink>
            ))}

            <NavLink
              to="/welcome"
              onClick={closeMenu}
              className="flex items-center px-4 min-h-[44px] rounded-full text-sm font-semibold hover:bg-[#F4F4F4] dark:hover:bg-[#1C1C1C]"
            >
              {t('nav.welcome')}
            </NavLink>

            {user ? (
              <button
                type="button"
                onClick={() => {
                  closeMenu();
                  void signOut();
                }}
                className="flex items-center gap-2 w-full px-4 min-h-[44px] rounded-full text-sm font-semibold text-left hover:bg-[#F4F4F4] dark:hover:bg-[#1C1C1C] cursor-pointer"
              >
                <LogOut size={16} aria-hidden="true" />
                <span>{t('nav.signOut')}</span>
              </button>
            ) : (
              <NavLink
                to="/auth"
                onClick={closeMenu}
                className="flex items-center gap-2 px-4 min-h-[44px] rounded-full text-sm font-semibold hover:bg-[#F4F4F4] dark:hover:bg-[#1C1C1C]"
              >
                <LogIn size={16} aria-hidden="true" />
                <span>{t('nav.signIn')}</span>
              </NavLink>
            )}
          </nav>
        )}
      </header>

      <main id="main-content" className="flex-1 pb-24 md:pb-0" tabIndex={-1}>
        {children}
      </main>

      {/* Mobile FloatingBottomNav */}
      <div className="md:hidden fixed bottom-4 left-1/2 -translate-x-1/2 z-40">
        <FloatingBottomNav
          items={bottomNavItems}
          ariaLabel={t('nav.mobileNavLabel')}
        />
      </div>

      <footer className="border-t border-[#E5E5E5]/80 dark:border-[#2E2E2E] bg-white/60 dark:bg-[#0F0F0F]/80 backdrop-blur-md pb-20 md:pb-0">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
          <p>{t('footer.copyright')}</p>
          <div className="flex items-center gap-4">
            <Link to="/welcome" className="hover:text-[#0F0F0F] dark:hover:text-white">
              {t('nav.welcome')}
            </Link>
            <a
              href="https://github.com/Ravan-99/Paw_Rescue"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#0F0F0F] dark:hover:text-white"
            >
              {t('nav.github')}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
