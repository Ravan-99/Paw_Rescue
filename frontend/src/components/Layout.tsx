import { type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/useAuth';
import { FloatingBottomNav, type BottomNavItem } from './ui/FloatingBottomNav';
import { Navbar } from './Navbar';
import { renderNavIcon } from './navIcons';
import {
  getMobileBottomNavItems,
  hasSeenWelcome,
  resolveNavRole,
} from '../lib/navigation';

export function Layout({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { user, role } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  // Full-bleed dark mobile onboarding renders without top/bottom chrome
  const isFirstLaunchSplash =
    location.pathname === '/' && !user && !hasSeenWelcome();
  if (location.pathname === '/welcome' || isFirstLaunchSplash) {
    return <>{children}</>;
  }

  const navRole = resolveNavRole(user, role);
  const mobileItems = getMobileBottomNavItems(navRole);

  const bottomNavItems: BottomNavItem[] = mobileItems.map((item) => {
    const basePath = item.to.split('#')[0];
    const isActive =
      !item.isAnchor &&
      (location.pathname === basePath ||
        (basePath !== '/home' &&
          basePath !== '/' &&
          location.pathname.startsWith(`${basePath}/`)));

    return {
      id: item.id,
      label: t(item.labelKey),
      icon: renderNavIcon(item.icon, 18),
      active: isActive,
      disabled: item.disabled,
      disabledReason: item.disabledReasonKey
        ? t(item.disabledReasonKey)
        : undefined,
      prominent: item.prominent,
      onClick: () => {
        navigate(item.to);
      },
    };
  });

  return (
    <div className="min-h-screen flex flex-col bg-pastel-canvas text-[#0F0F0F] dark:text-[#FAFAFA]">
      <a className="skip-link" href="#main-content">
        {t('nav.skipToContent')}
      </a>

      <Navbar />

      <main id="main-content" className="flex-1 pb-24 md:pb-0" tabIndex={-1}>
        {children}
      </main>

      {/* Mobile FloatingBottomNav respecting safe-area insets */}
      <div className="md:hidden fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40">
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
              {t('nav.aboutWelcome')}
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
