import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion, useReducedMotion, type PanInfo } from 'framer-motion';
import { ArrowLeft, ChevronUp, LogIn, PawPrint } from 'lucide-react';
import { LanguageToggle } from '../components/ui';
import { SPRING_SNAPPY } from '../components/motion/motionPresets';
import { markWelcomeSeen } from '../lib/navigation';

export function WelcomePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const prefersReducedMotion = useReducedMotion();

  function goToReport() {
    markWelcomeSeen();
    navigate('/report');
  }

  function goToHome() {
    markWelcomeSeen();
    navigate('/home');
  }

  function handleSwipeEnd(
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo,
  ) {
    if (info.offset.y <= -42) {
      goToReport();
    }
  }

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#0F0F0F] text-white flex flex-col justify-between">
      {/* Full-bleed atmospheric Dhaka street dog photo */}
      <motion.img
        src="/images/welcome-dhaka-dog.jpg"
        alt=""
        aria-hidden="true"
        initial={prefersReducedMotion ? undefined : { scale: 1.07, opacity: 0.7 }}
        animate={prefersReducedMotion ? undefined : { scale: 1, opacity: 0.9 }}
        transition={{ duration: 1.2, ease: 'easeOut' }}
        className="absolute inset-0 w-full h-full object-cover object-center"
      />

      {/* Cinematic vignette & yellow-accent road glow */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-b from-[#0F0F0F]/85 via-[#0F0F0F]/55 to-[#0F0F0F]/95"
      />

      {/* Top bar */}
      <header className="relative z-10 flex items-center justify-between gap-3 px-5 pt-5 max-w-2xl w-full mx-auto">
        <Link
          to="/home"
          onClick={markWelcomeSeen}
          className="inline-flex items-center gap-2 min-h-[44px] px-3.5 rounded-full bg-white/10 backdrop-blur-md border border-white/15 text-sm font-semibold text-white hover:bg-white/20 transition-colors"
        >
          <ArrowLeft size={16} strokeWidth={2} aria-hidden="true" />
          <PawPrint size={16} strokeWidth={2} className="text-[#FFD60A]" aria-hidden="true" />
          <span>PawRescue</span>
        </Link>

        <LanguageToggle />
      </header>

      {/* Center hero typography */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-between px-6 pt-4 pb-6 max-w-md w-full mx-auto text-center">
        <motion.div
          initial={prefersReducedMotion ? undefined : { opacity: 0, y: 20 }}
          animate={prefersReducedMotion ? undefined : { opacity: 1, y: 0 }}
          transition={{ ...SPRING_SNAPPY, delay: 0.1 }}
          className="space-y-3 mt-2"
        >
          <h1 className="heading-display text-4xl sm:text-5xl leading-[1.05] text-white">
            {t('welcome.headline')}
          </h1>
          <p className="text-sm sm:text-base text-neutral-300 max-w-xs mx-auto">
            {t('welcome.subtitle')}
          </p>
          <p className="text-base sm:text-lg font-bold text-[#FFD60A]">
            {t('welcome.banglaLine')}
          </p>
        </motion.div>

        {/* Triply-inspired vertical glass track + pulsing chevrons + yellow REPORT orb */}
        <motion.div
          initial={prefersReducedMotion ? undefined : { opacity: 0, y: 26 }}
          animate={prefersReducedMotion ? undefined : { opacity: 1, y: 0 }}
          transition={{ ...SPRING_SNAPPY, delay: 0.25 }}
          className="flex flex-col items-center gap-4 mt-auto mb-4"
        >
          <div className="relative flex flex-col items-center justify-end w-24 h-44 rounded-full p-2 bg-white/10 backdrop-blur-xl border border-white/20 shadow-2xl">
            {/* Animated upward chevrons */}
            <div
              aria-hidden="true"
              className="flex flex-col items-center mb-3 -space-y-2.5 text-white/80"
            >
              {[0, 1, 2].map((idx) => (
                <motion.span
                  key={idx}
                  animate={
                    prefersReducedMotion
                      ? undefined
                      : { opacity: [0.25, 1, 0.25], y: [2, -2, 2] }
                  }
                  transition={{
                    duration: 1.5,
                    repeat: Infinity,
                    delay: (2 - idx) * 0.2,
                  }}
                >
                  <ChevronUp size={18} strokeWidth={2.2} />
                </motion.span>
              ))}
            </div>

            <motion.button
              type="button"
              drag={prefersReducedMotion ? false : 'y'}
              dragConstraints={{ top: -72, bottom: 0 }}
              dragElastic={0.12}
              onDragEnd={handleSwipeEnd}
              whileHover={prefersReducedMotion ? undefined : { scale: 1.05 }}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.94 }}
              onClick={goToReport}
              aria-label={t('welcome.reportButton')}
              className="w-20 h-20 rounded-full bg-[#FFD60A] text-[#0F0F0F] font-extrabold text-sm tracking-tight shadow-[0_0_32px_rgba(255,214,10,0.45)] flex items-center justify-center cursor-pointer border-4 border-white/25 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FFD60A]"
            >
              {t('welcome.reportButton')}
            </motion.button>
          </div>

          <span className="text-xs font-medium text-neutral-300">
            {t('welcome.swipeHint')}
          </span>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={goToHome}
              className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-full bg-white text-[#0F0F0F] hover:bg-neutral-200 text-xs font-bold transition-colors cursor-pointer"
            >
              {t('welcome.getStarted')}
            </button>
            <Link
              to="/map"
              onClick={markWelcomeSeen}
              className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white border border-white/15 transition-colors"
            >
              {t('welcome.exploreMap')}
            </Link>
            <Link
              to="/auth?mode=signup&role=volunteer"
              onClick={markWelcomeSeen}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-[#FFD60A] border border-[#FFD60A]/30 transition-colors"
            >
              <LogIn size={14} aria-hidden="true" />
              <span>{t('welcome.signInVolunteer')}</span>
            </Link>
          </div>
        </motion.div>

        <p className="text-[11px] text-neutral-400 max-w-xs leading-relaxed">
          {t('welcome.termsNotice')}
        </p>
      </main>
    </div>
  );
}
