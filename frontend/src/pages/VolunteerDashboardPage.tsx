import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { HeartHandshake, Info, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/useAuth';

export function VolunteerDashboardPage() {
  const { t } = useTranslation();
  const { role, isVolunteerOrAbove } = useAuth();

  return (
    <section className="card" aria-labelledby="volunteer-heading">
      <div className="card-icon" aria-hidden="true">
        <HeartHandshake size={20} />
      </div>
      <h1 id="volunteer-heading">{t('volunteer.title')}</h1>
      <p>{t('volunteer.subtitle')}</p>

      <div className="notice-box info" role="note">
        <Info size={20} aria-hidden="true" />
        <span>{t('volunteer.aiDisclaimer')}</span>
      </div>

      {!isVolunteerOrAbove ? (
        <div className="notice-box" role="region" aria-label={t('volunteer.roleNoticeTitle')}>
          <ShieldAlert size={20} aria-hidden="true" />
          <div>
            <strong>{t('volunteer.roleNoticeTitle')}</strong>
            <p>{t('volunteer.roleNoticeBody')}</p>
            <p>
              <small>{t('volunteer.signedInRole', { role })}</small>
            </p>
            <div className="cta-row" style={{ marginTop: '0.75rem' }}>
              <Link to="/auth" className="btn btn-primary">
                {t('volunteer.signInCta')}
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <p className="pill-badge" style={{ marginBottom: '1rem' }}>
          {t('volunteer.signedInRole', { role })}
        </p>
      )}

      <h2>{t('volunteer.queueHeading')}</h2>
      <ul className="checklist">
        <li>
          <strong>{t('volunteer.statusPending')}</strong> — {t('volunteer.sampleUrgent')}
        </li>
        <li>
          <strong>{t('volunteer.statusPending')}</strong> — {t('volunteer.sampleModerate')}
        </li>
      </ul>
    </section>
  );
}
