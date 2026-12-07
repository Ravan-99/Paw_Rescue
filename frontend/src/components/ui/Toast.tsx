import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { useUiStore, type ToastItem } from '../../stores/uiStore';

const VARIANT_STYLES: Record<
  NonNullable<ToastItem['variant']>,
  { container: string; Icon: typeof Info }
> = {
  default: {
    container:
      'bg-[#0F0F0F] text-white border-[#2E2E2E] dark:bg-white dark:text-[#0F0F0F]',
    Icon: Info,
  },
  success: {
    container: 'bg-[#0F766E] text-white border-[#0F766E]',
    Icon: CheckCircle2,
  },
  warning: {
    container: 'bg-[#FFD60A] text-[#0F0F0F] border-[#EAC300]',
    Icon: AlertTriangle,
  },
  error: {
    container: 'bg-[#DC2626] text-white border-[#B91C1C]',
    Icon: AlertTriangle,
  },
};

export function ToastViewport() {
  const { toasts, dismissToast } = useUiStore();
  const prefersReducedMotion = useReducedMotion();

  return (
    <div
      aria-live="polite"
      className="fixed bottom-20 md:bottom-6 right-4 z-50 flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
    >
      <AnimatePresence>
        {toasts.map((toast) => {
          const variant = toast.variant ?? 'default';
          const { container, Icon } = VARIANT_STYLES[variant];
          return (
            <motion.div
              key={toast.id}
              role="status"
              initial={
                prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 16, scale: 0.96 }
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={
                prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }
              }
              transition={{ duration: 0.2 }}
              className={cn(
                'pointer-events-auto flex items-start gap-3 rounded-2xl p-4 border shadow-lg',
                container,
              )}
            >
              <Icon size={18} strokeWidth={2} className="shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold leading-snug">{toast.title}</p>
                {toast.description && (
                  <p className="text-xs opacity-90 mt-0.5">{toast.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="inline-flex items-center justify-center w-8 h-8 rounded-full hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer shrink-0"
              >
                <X size={15} strokeWidth={2} />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
