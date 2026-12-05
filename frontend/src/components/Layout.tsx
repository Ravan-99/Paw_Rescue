import { useState, type ReactNode } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  HeartHandshake,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  PawPrint,
  PlusCircle,
  ShieldAlert,
  X,
} from 'lucide-react';
import { persistLanguage } from '../i18n';
import { useAuth } from '../context/useAuth';

export function Layout({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation();
  const { user, isVolunteerOrAbove, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const currentLang = i18n.language.startsWith('bn') ? 'bn' : 'en';

  const handleLanguageChange = (lang: 'en' | 'bn') => {
    void i18n.changeLanguage(lang);
    persistLanguage(lang);
  };

  const closeMenu = () => setMenuOpen(false);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        {t('nav.skipToContent')}
      </a>

      <header className="site-header">
        <div className="header-inner">
          <Link to="/" className="brand-link" onClick={closeMenu}>
            <span className="brand-badge" aria-hidden="true">
              <PawPrint size={22} />
            </span>
            <span>{t('app.name')}</span>
          </Link>

          <div className="header-controls">
            <div
              className="lang-switcher"
              role="group"
              aria-label={t('language.groupLabel')}
            >
              <button
                type="button"
                className="lang-btn"
                aria-pressed={currentLang === 'en'}
                aria-label={t('language.switchToEn')}
                onClick={() => handleLanguageChange('en')}
              >
                {t('language.en')}
              </button>
              <button
                type="button"
                className="lang-btn"
                aria-pressed={currentLang === 'bn'}
                aria-label={t('language.switchToBn')}
                onClick={() => handleLanguageChange('bn')}
              >
                {t('language.bn')}
              </button>
            </div>

            <button
              type="button"
              className="menu-toggle"
              aria-expanded={menuOpen}
              aria-controls="primary-navigation"
              aria-label={menuOpen ? t('nav.menuClose') : t('nav.menuOpen')}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              {menuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>

          <nav
            id="primary-navigation"
            className={`primary-nav${menuOpen ? ' open' : ''}`}
            aria-label={t('nav.ariaLabel')}
          >
            <NavLink
              to="/report"
              className={({ isActive }) =>
                `nav-link${isActive ? ' active' : ''}`
              }
              onClick={closeMenu}
            >
              <PlusCircle size={18} aria-hidden="true" />
              <span>{t('nav.reportAnimal')}</span>
            </NavLink>

            <NavLink
              to="/map"
              className={({ isActive }) =>
                `nav-link${isActive ? ' active' : ''}`
              }
              onClick={closeMenu}
            >
              <MapPin size={18} aria-hidden="true" />
              <span>{t('nav.liveMap')}</span>
            </NavLink>

            <NavLink
              to="/volunteer"
              className={({ isActive }) =>
                `nav-link${isActive ? ' active' : ''}`
              }
              onClick={closeMenu}
            >
              {isVolunteerOrAbove ? (
                <HeartHandshake size={18} aria-hidden="true" />
              ) : (
                <ShieldAlert size={18} aria-hidden="true" />
              )}
              <span>{t('nav.volunteerDashboard')}</span>
            </NavLink>

            {user ? (
              <button
                type="button"
                className="nav-action-btn"
                onClick={async () => {
                  closeMenu();
                  setSignOutError(null);
                  const { error } = await signOut();
                  if (error) {
                    setSignOutError(t('auth.signOutFailed'));
                  }
                }}
              >
                <LogOut size={18} aria-hidden="true" />
                <span>{t('nav.signOut')}</span>
              </button>
            ) : (
              <NavLink
                to="/auth"
                className={({ isActive }) =>
                  `nav-link${isActive ? ' active' : ''}`
                }
                onClick={closeMenu}
              >
                <LogIn size={18} aria-hidden="true" />
                <span>{t('nav.signIn')}</span>
              </NavLink>
            )}
          </nav>
        </div>
      </header>

      <main id="main-content" className="main-content" tabIndex={-1}>
        {signOutError && (
          <div className="notice-box" role="alert" style={{ marginBottom: '1rem' }}>
            <span>{signOutError}</span>
          </div>
        )}
        {children}
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <span>{t('footer.mission')}</span>
          <span>{t('footer.status')}</span>
        </div>
      </footer>
    </div>
  );
}
