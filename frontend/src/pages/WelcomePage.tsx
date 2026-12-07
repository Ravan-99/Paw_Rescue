import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowUpRight, Camera, PawPrint, X } from 'lucide-react';
import { SPRING_SNAPPY } from '../components/motion/motionPresets';
import { markWelcomeSeen } from '../lib/navigation';
import { cn } from '../lib/cn';

type LegalDocType = 'terms' | 'privacy' | null;

export function WelcomePage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const prefersReducedMotion = useReducedMotion();
  const [activeLegalDoc, setActiveLegalDoc] = useState<LegalDocType>(null);
  const isBangla = i18n.language.startsWith('bn');

  useEffect(() => {
    if (!activeLegalDoc) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setActiveLegalDoc(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeLegalDoc]);

  function setLanguage(lang: 'en' | 'bn') {
    void i18n.changeLanguage(lang);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }

  function handleReportClick() {
    markWelcomeSeen();
    navigate('/report');
  }

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#0F0F0F] text-white flex flex-col justify-between">
      {/* Full-bleed Dhaka street dog photo across entire viewport (mobile & web) */}
      <motion.img
        src="/images/welcome-dhaka-dog.jpg"
        alt=""
        aria-hidden="true"
        initial={prefersReducedMotion ? undefined : { scale: 1.05, opacity: 0.88 }}
        animate={prefersReducedMotion ? undefined : { scale: 1, opacity: 1 }}
        transition={{ duration: 0.9, ease: 'easeOut' }}
        className="absolute inset-0 w-full h-full object-cover object-[center_45%]"
      />

      {/* Top gradient scrim only — keeps middle ~40% over the dog bright & uncovered */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[40%] bg-gradient-to-b from-[#0F0F0F]/95 via-[#0F0F0F]/72 to-transparent"
      />

      {/* Bottom gradient scrim only — keeps middle ~40% over the dog bright & uncovered */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[42%] bg-gradient-to-t from-[#0F0F0F]/95 via-[#0F0F0F]/75 to-transparent"
      />

      {/* Top bar + Centered headline */}
      <header className="relative z-10 w-full max-w-5xl mx-auto px-5 pt-5 md:px-8 md:pt-7">
        <div className="flex items-center justify-between gap-3">
          <Link
            to="/home"
            onClick={markWelcomeSeen}
            className="inline-flex items-center gap-2.5 min-h-[44px] py-1 pr-2 rounded-full text-sm md:text-base font-extrabold tracking-tight text-white hover:text-[#FFD60A] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD60A]"
          >
            <span className="inline-flex items-center justify-center w-8 h-8 md:w-9 md:h-9 rounded-full bg-[#FFD60A] text-[#0F0F0F]">
              <PawPrint size={17} strokeWidth={2.2} aria-hidden="true" />
            </span>
            <span>PawRescue</span>
          </Link>

          <div
            role="group"
            aria-label={t('language.groupLabel')}
            className="inline-flex items-center gap-1 rounded-full bg-black/55 border border-white/25 p-1 backdrop-blur-sm"
          >
            <button
              type="button"
              onClick={() => setLanguage('en')}
              aria-pressed={!isBangla}
              aria-label={t('language.switchToEn')}
              className={cn(
                'min-h-[34px] px-3 rounded-full text-xs font-extrabold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD60A]',
                !isBangla
                  ? 'bg-[#FFD60A] text-[#0F0F0F]'
                  : 'text-white hover:text-[#FFD60A]',
              )}
            >
              {t('language.en')}
            </button>
            <button
              type="button"
              onClick={() => setLanguage('bn')}
              aria-pressed={isBangla}
              aria-label={t('language.switchToBn')}
              className={cn(
                'min-h-[34px] px-3 rounded-full text-xs font-extrabold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD60A]',
                isBangla
                  ? 'bg-[#FFD60A] text-[#0F0F0F]'
                  : 'text-white hover:text-[#FFD60A]',
              )}
            >
              {t('language.bn')}
            </button>
          </div>
        </div>

        <motion.div
          initial={prefersReducedMotion ? undefined : { opacity: 0, y: 14 }}
          animate={prefersReducedMotion ? undefined : { opacity: 1, y: 0 }}
          transition={{ ...SPRING_SNAPPY, delay: 0.08 }}
          className="mt-3 md:mt-4 text-center max-w-xl mx-auto"
        >
          <h1 className="heading-display text-[32px] sm:text-[40px] md:text-[46px] font-extrabold leading-[1.06] tracking-tight text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
            {t('welcome.headline')}
          </h1>
          <p className="mt-2 text-[15px] md:text-base leading-snug text-neutral-100 max-w-md mx-auto drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
            {t('welcome.subtitle')}
          </p>
          <p className="mt-2 inline-block px-3.5 py-1 rounded-full bg-black/50 text-base md:text-lg font-bold text-[#FFD60A] drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]">
            {t('welcome.banglaLine')}
          </p>
        </motion.div>
      </header>

      {/* Empty middle ~40% so the dog's face and body stay completely visible */}
      <div className="flex-1 min-h-[38vh]" aria-hidden="true" />

      {/* Bottom action stack (3 pill items, min-h 56px) + readable 13px footer */}
      <main className="relative z-10 w-full max-w-md md:max-w-lg mx-auto px-5 pb-6 md:pb-8">
        <motion.div
          initial={prefersReducedMotion ? undefined : { opacity: 0, y: 16 }}
          animate={prefersReducedMotion ? undefined : { opacity: 1, y: 0 }}
          transition={{ ...SPRING_SNAPPY, delay: 0.16 }}
          className="flex flex-col gap-3"
        >
          <button
            type="button"
            onClick={handleReportClick}
            className="w-full min-h-[56px] px-6 rounded-full bg-[#FFD60A] text-[#0F0F0F] hover:bg-[#ffe03d] active:scale-[0.99] font-extrabold text-base tracking-tight flex items-center justify-between shadow-[0_0_28px_rgba(255,214,10,0.35)] transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FFD60A]"
          >
            <span className="inline-flex items-center gap-2.5">
              <Camera size={20} strokeWidth={2.2} aria-hidden="true" />
              <span>{t('welcome.reportAnimal')}</span>
            </span>
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#0F0F0F] text-[#FFD60A]">
              <ArrowUpRight size={18} strokeWidth={2.4} aria-hidden="true" />
            </span>
          </button>

          <div className="flex flex-col md:flex-row gap-3">
            <Link
              to="/auth?mode=signup&role=volunteer"
              onClick={markWelcomeSeen}
              className="w-full md:flex-1 min-h-[56px] px-6 rounded-full border border-white/55 bg-black/45 hover:bg-white/15 text-white font-bold text-base flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FFD60A]"
            >
              {t('welcome.volunteerCta')}
            </Link>

            <Link
              to="/map"
              onClick={markWelcomeSeen}
              className="w-full md:flex-1 min-h-[56px] px-6 rounded-full text-white hover:text-[#FFD60A] font-semibold text-[15px] flex items-center justify-center underline underline-offset-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD60A]"
            >
              {t('welcome.browseMap')}
            </Link>
          </div>
        </motion.div>

        <footer className="mt-3 text-center">
          <p className="text-[13px] leading-relaxed text-neutral-200">
            {t('welcome.termsPrefix')}{' '}
            <button
              type="button"
              onClick={() => setActiveLegalDoc('terms')}
              className="font-semibold text-white underline underline-offset-2 hover:text-[#FFD60A] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD60A]"
            >
              {t('welcome.termsLink')}
            </button>{' '}
            {t('welcome.termsAnd')}{' '}
            <button
              type="button"
              onClick={() => setActiveLegalDoc('privacy')}
              className="font-semibold text-white underline underline-offset-2 hover:text-[#FFD60A] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD60A]"
            >
              {t('welcome.privacyLink')}
            </button>
            .
          </p>
        </footer>
      </main>

      {/* Terms / Privacy modal */}
      {activeLegalDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="welcome-legal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setActiveLegalDoc(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-[#181818] border border-white/20 p-6 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <h2
                id="welcome-legal-title"
                className="text-lg font-extrabold text-[#FFD60A]"
              >
                {activeLegalDoc === 'terms'
                  ? t('welcome.termsTitle')
                  : t('welcome.privacyTitle')}
              </h2>
              <button
                type="button"
                onClick={() => setActiveLegalDoc(null)}
                aria-label={t('welcome.closeModal')}
                className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-neutral-200">
              {activeLegalDoc === 'terms'
                ? t('welcome.termsBody')
                : t('welcome.privacyBody')}
            </p>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setActiveLegalDoc(null)}
                className="min-h-[44px] px-5 rounded-full bg-[#FFD60A] text-[#0F0F0F] font-bold text-sm cursor-pointer hover:bg-[#ffe03d]"
              >
                {t('welcome.closeModal')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
