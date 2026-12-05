import { useEffect, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  className?: string;
}

export function BottomSheet({
  open,
  onClose,
  title,
  children,
  className,
}: BottomSheetProps) {
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center md:justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
            aria-hidden="true"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title ?? 'Details'}
            initial={
              prefersReducedMotion ? { opacity: 1 } : { y: '100%', opacity: 0.9 }
            }
            animate={{ y: 0, opacity: 1 }}
            exit={
              prefersReducedMotion ? { opacity: 0 } : { y: '100%', opacity: 0.9 }
            }
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            className={cn(
              'relative z-10 w-full md:max-w-md md:h-full md:rounded-l-[32px] md:rounded-tr-none',
              'rounded-t-[32px] bg-white dark:bg-[#1C1C1C] text-[#0F0F0F] dark:text-white',
              'p-5 pb-7 shadow-[0_-12px_40px_rgba(15,15,15,0.18)] border-t md:border-l border-[#E5E5E5] dark:border-[#2E2E2E]',
              'max-h-[88vh] md:max-h-screen overflow-y-auto',
              className,
            )}
          >
            <div className="flex justify-center md:hidden mb-3" aria-hidden="true">
              <span className="w-10 h-1.5 rounded-full bg-[#E5E5E5] dark:bg-[#3A3A3A]" />
            </div>

            <div className="flex items-center justify-between gap-3 mb-4">
              {title ? (
                <h2 className="heading-display text-xl text-[#0F0F0F] dark:text-white">
                  {title}
                </h2>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close panel"
                className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-[#F4F4F4] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-[#262626] dark:text-white dark:hover:bg-[#3A3A3A] cursor-pointer"
              >
                <X size={18} strokeWidth={2} />
              </button>
            </div>

            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
