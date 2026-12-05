import { useTranslation } from 'react-i18next';
import { Camera } from 'lucide-react';

export function ReportPage() {
  const { t } = useTranslation();

  return (
    <section className="card" aria-labelledby="report-heading">
      <div className="card-icon" aria-hidden="true">
        <Camera size={20} />
      </div>
      <h1 id="report-heading">{t('report.title')}</h1>
      <p>{t('report.subtitle')}</p>

      <div className="notice-box info" role="status">
        <span>{t('report.phaseBadge')}</span>
      </div>

      <h2>{t('report.stepsHeading')}</h2>
      <ul className="checklist">
        <li>{t('report.step1')}</li>
        <li>{t('report.step2')}</li>
        <li>{t('report.step3')}</li>
        <li>{t('report.step4')}</li>
      </ul>
    </section>
  );
}
