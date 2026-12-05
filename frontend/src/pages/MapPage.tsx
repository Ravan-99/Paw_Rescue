import { useTranslation } from 'react-i18next';
import { MapPin, ShieldCheck } from 'lucide-react';

export function MapPage() {
  const { t } = useTranslation();

  return (
    <section className="card" aria-labelledby="map-heading">
      <div className="card-icon" aria-hidden="true">
        <MapPin size={20} />
      </div>
      <h1 id="map-heading">{t('map.title')}</h1>
      <p>{t('map.subtitle')}</p>

      <div className="notice-box info" role="note">
        <ShieldCheck size={20} aria-hidden="true" />
        <span>{t('map.privacyNotice')}</span>
      </div>

      <div className="notice-box" role="status">
        <span>{t('map.phaseBadge')}</span>
      </div>
    </section>
  );
}
