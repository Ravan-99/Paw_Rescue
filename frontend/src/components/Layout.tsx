import { useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Camera,
  LogIn,
  LogOut,
  Menu,
  Moon,
  PawPrint,
  Sun,
  X,
} from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { useUiStore } from '../stores/uiStore';
import { LanguageToggle } from './ui/LanguageToggle';

export function Layout({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { user, signOut } = useAuth();
  const { theme, toggleTheme } = useUiStore();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  // Full-bleed dark mobile onboarding renders without top/bottom chrome
  if (location.pathname === '/welcome') {
    return <>{children}</>;
  }

  const closeMenu = () => setMenuOpen(false);

  return (
    <div className="min-h-screen flex flex-col bg-pastel-canvas text-[#0F0F0F] dark:text-[#FAFAFA]">
      <a className="skip-link" href="#main-content">
        {t('nav.skipToContent')}
      </a>

      <header className="sticky top-0 z-40 bg-white/80 dark:bg-[#0F0F0F]/85 backdrop-blur-xl border-b border-[#E5E5E5]/80 dark:border-[#2E2E2E]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <Link
            to="/"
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
            <a
              href="/#how-it-works"
              className="px-3.5 py-2 rounded-full text-sm font-medium text-[#5C5C5C] hover:text-[#0F0F0F] hover:bg-black/5 dark:text-[#A3A3A3] dark:hover:text-white dark:hover:bg-white/10 transition-colors"
            >
              {t('nav.howItWorks')}
            </a>
            <NavLink
              to="/map"
              className={({ isActive }) =>
                `px-3.5 py-2 rounded-full text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-[#0F0F0F] text-white dark:bg-white dark:text-[#0F0F0F]'
                    : 'text-[#5C5C5C] hover:text-[#0F0F0F] hover:bg-black/5 dark:text-[#A3A3A3] dark:hover:text-white dark:hover:bg-white/10'
                }`
              }
            >
              {t('nav.liveMap')}
            </NavLink>
            <NavLink
              to="/volunteer"
              className={({ isActive }) =>
                `px-3.5 py-2 rounded-full text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-[#0F0F0F] text-white dark:bg-white dark:text-[#0F0F0F]'
                    : 'text-[#5C5C5C] hover:text-[#0F0F0F] hover:bg-black/5 dark:text-[#A3A3A3] dark:hover:text-white dark:hover:bg-white/10'
                }`
              }
            >
              {t('nav.volunteerDashboard')}
            </NavLink>
            <NavLink
              to="/welcome"
              className="px-3.5 py-2 rounded-full text-sm font-medium text-[#5C5C5C] hover:text-[#0F0F0F] hover:bg-black/5 dark:text-[#A3A3A3] dark:hover:text-white dark:hover:bg-white/10 transition-colors"
            >
              {t('nav.welcome')}
            </NavLink>
          </nav>

          {/* Right controls */}
          <div className="flex items-center gap-2">
            <LanguageToggle />

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle light and dark mode"
              className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] text-[#0F0F0F] dark:text-white hover:bg-[#F4F4F4] dark:hover:bg-[#262626] cursor-pointer transition-colors"
            >
              {theme === 'dark' ? (
                <Sun size={18} strokeWidth={2} />
              ) : (
                <Moon size={18} strokeWidth={2} />
              )}
            </button>

            <Link
              to="/report"
              className="hidden sm:inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full bg-[#FFD60A] hover:bg-[#EAC300] text-[#0F0F0F] text-sm font-bold tracking-tight shadow-xs transition-colors"
            >
              <Camera size={16} strokeWidth={2.2} aria-hidden="true" />
              <span>{t('nav.reportAnimal')}</span>
            </Link>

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
            <NavLink
              to="/report"
              onClick={closeMenu}
              className="flex items-center justify-center w-full min-h-[46px] rounded-full bg-[#FFD60A] text-[#0F0F0F] font-bold text-sm"
            >
              {t('nav.reportAnimal')}
            </NavLink>
            <NavLink
              to="/map"
              onClick={closeMenu}
              className="flex items-center px-4 min-h-[44px] rounded-full text-sm font-semibold hover:bg-[#F4F4F4] dark:hover:bg-[#1C1C1C]"
            >
              {t('nav.liveMap')}
            </NavLink>
            <NavLink
              to="/volunteer"
              onClick={closeMenu}
              className="flex items-center px-4 min-h-[44px] rounded-full text-sm font-semibold hover:bg-[#F4F4F4] dark:hover:bg-[#1C1C1C]"
            >
              {t('nav.volunteerDashboard')}
            </NavLink>
            <NavLink
              to="/welcome"
              onClick={closeMenu}
              className="flex items-center px-4 min-h-[44px] rounded-full text-sm font-semibold hover:bg-[#F4F4F4] dark:hover:bg-[#1C1C1C]"
            >
              {t('nav.welcome')}
            </NavLink>
            <NavLink
              to="/design"
              onClick={closeMenu}
              className="flex items-center px-4 min-h-[44px] rounded-full text-sm font-semibold hover:bg-[#F4F4F4] dark:hover:bg-[#1C1C1C]"
            >
              {t('nav.designSystem')}
            </NavLink>
            <NavLink
              to="/auth"
              onClick={closeMenu}
              className="flex items-center px-4 min-h-[44px] rounded-full text-sm font-semibold hover:bg-[#F4F4F4] dark:hover:bg-[#1C1C1C]"
            >
              {t('nav.signIn')}
            </NavLink>
          </nav>
        )}
      </header>

      <main id="main-content" className="flex-1" tabIndex={-1}>
        {children}
      </main>

      <footer className="border-t border-[#E5E5E5]/80 dark:border-[#2E2E2E] bg-white/60 dark:bg-[#0F0F0F]/80 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
          <p>© 2026 PawRescue · Cloud Computing (CSE-472), Group 7</p>
          <div className="flex items-center gap-4">
            <Link to="/design" className="hover:text-[#0F0F0F] dark:hover:text-white">
              {t('nav.designSystem')}
            </Link>
            <Link to="/welcome" className="hover:text-[#0F0F0F] dark:hover:text-white">
              {t('nav.welcome')}
            </Link>
            <a
              href="https://github.com/Ravan-99/Paw_Rescue"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#0F0F0F] dark:hover:text-white"
            >
              GitHub
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
