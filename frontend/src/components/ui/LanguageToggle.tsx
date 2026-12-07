import { useTranslation } from 'react-i18next';
import { motion, useReducedMotion } from 'framer-motion';
import { cn } from '../../lib/cn';

export interface LanguageToggleProps {
  className?: string;
}

export function LanguageToggle({ className }: LanguageToggleProps) {
  const { i18n, t } = useTranslation();
  const prefersReducedMotion = useReducedMotion();
  const isBangla = i18n.language.startsWith('bn');

  function setLanguage(lang: 'en' | 'bn') {
    void i18n.changeLanguage(lang);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }

  return (
    <div
      role="group"
      aria-label={t('language.groupLabel')}
      className={cn(
        'inline-flex items-center p-1 rounded-full bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] shadow-xs',
        className,
      )}
    >
      <button
        type="button"
        onClick={() => setLanguage('en')}
        aria-pressed={!isBangla}
        aria-label={t('language.switchToEn')}
        className={cn(
          'relative min-h-[36px] px-3.5 rounded-full text-xs font-bold transition-colors cursor-pointer',
          !isBangla
            ? 'text-white dark:text-[#0F0F0F]'
            : 'text-[#5C5C5C] hover:text-[#0F0F0F] dark:text-[#A3A3A3] dark:hover:text-white',
        )}
      >
        {!isBangla && (
          <motion.span
            layoutId="lang-toggle-pill"
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { type: 'spring', stiffness: 450, damping: 32 }
            }
            className="absolute inset-0 rounded-full bg-[#0F0F0F] dark:bg-[#FFD60A]"
            aria-hidden="true"
          />
        )}
        <span className="relative z-10">{t('language.en')}</span>
      </button>

      <button
        type="button"
        onClick={() => setLanguage('bn')}
        aria-pressed={isBangla}
        aria-label={t('language.switchToBn')}
        className={cn(
          'relative min-h-[36px] px-3.5 rounded-full text-xs font-bold transition-colors cursor-pointer',
          isBangla
            ? 'text-white dark:text-[#0F0F0F]'
            : 'text-[#5C5C5C] hover:text-[#0F0F0F] dark:text-[#A3A3A3] dark:hover:text-white',
        )}
      >
        {isBangla && (
          <motion.span
            layoutId="lang-toggle-pill"
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { type: 'spring', stiffness: 450, damping: 32 }
            }
            className="absolute inset-0 rounded-full bg-[#0F0F0F] dark:bg-[#FFD60A]"
            aria-hidden="true"
          />
        )}
        <span className="relative z-10">{t('language.bn')}</span>
      </button>
    </div>
  );
}
