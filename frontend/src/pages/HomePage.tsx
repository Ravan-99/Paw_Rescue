import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Camera,
  HeartHandshake,
  MapPin,
  PlusCircle,
  ShieldCheck,
  Sparkles,
  WifiOff,
} from 'lucide-react';

export function HomePage() {
  const { t } = useTranslation();

  return (
    <div>
      <section className="hero-card" aria-labelledby="hero-heading">
        <span className="pill-badge">
          <WifiOff size={15} aria-hidden="true" />
          <span>{t('home.badge')}</span>
        </span>

        <h1 id="hero-heading" className="hero-title">
          {t('home.title')}
        </h1>

        <p className="hero-subtitle">{t('home.subtitle')}</p>

        <div className="cta-row">
          <Link to="/report" className="btn btn-primary">
            <PlusCircle size={18} aria-hidden="true" />
            <span>{t('home.reportCta')}</span>
          </Link>
          <Link to="/map" className="btn btn-secondary">
            <MapPin size={18} aria-hidden="true" />
            <span>{t('home.mapCta')}</span>
          </Link>
        </div>

        <p className="offline-banner">
          <ShieldCheck size={17} aria-hidden="true" />
          <span>{t('home.offlineStatus')}</span>
        </p>
      </section>

      <section aria-labelledby="features-heading">
        <h2 id="features-heading" className="section-heading">
          {t('home.featuresHeading')}
        </h2>

        <div className="card-grid">
          <article className="card">
            <div className="card-icon" aria-hidden="true">
              <Camera size={20} />
            </div>
            <h3>{t('home.features.reportingTitle')}</h3>
            <p>{t('home.features.reportingDesc')}</p>
          </article>

          <article className="card">
            <div className="card-icon" aria-hidden="true">
              <Sparkles size={20} />
            </div>
            <h3>{t('home.features.aiTitle')}</h3>
            <p>{t('home.features.aiDesc')}</p>
          </article>

          <article className="card">
            <div className="card-icon" aria-hidden="true">
              <MapPin size={20} />
            </div>
            <h3>{t('home.features.privacyTitle')}</h3>
            <p>{t('home.features.privacyDesc')}</p>
          </article>

          <article className="card">
            <div className="card-icon" aria-hidden="true">
              <HeartHandshake size={20} />
            </div>
            <h3>{t('home.features.coordinationTitle')}</h3>
            <p>{t('home.features.coordinationDesc')}</p>
          </article>
        </div>
      </section>
    </div>
  );
}
