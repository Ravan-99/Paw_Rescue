import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { cn } from '../../lib/cn';

export interface BottomNavItem {
  id: string;
  label: string;
  icon: ReactNode;
  active?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  prominent?: boolean;
  onClick: () => void;
}

export interface FloatingBottomNavProps {
  items: BottomNavItem[];
  ariaLabel?: string;
  className?: string;
}

export function FloatingBottomNav({
  items,
  ariaLabel = 'Primary mobile navigation',
  className,
}: FloatingBottomNavProps) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <nav
      aria-label={ariaLabel}
      className={cn(
        'inline-flex items-center gap-1.5 p-1.5 rounded-full bg-white/95 dark:bg-[#1C1C1C]/95 backdrop-blur-xl',
        'border border-[#E5E5E5]/90 dark:border-[#2E2E2E]',
        'shadow-[0_14px_36px_rgba(15,15,15,0.16),0_2px_8px_rgba(15,15,15,0.08)]',
        className,
      )}
    >
      {items.map((item) => {
        const isDisabled = Boolean(item.disabled);
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              if (!isDisabled) item.onClick();
            }}
            aria-label={item.label}
            aria-current={item.active ? 'page' : undefined}
            aria-disabled={isDisabled ? 'true' : undefined}
            title={isDisabled ? item.disabledReason : item.label}
            className={cn(
              'relative flex items-center justify-center h-11 rounded-full transition-colors',
              item.prominent && !item.active ? 'px-4 gap-1.5 bg-[#FFD60A] text-[#0F0F0F] font-bold text-xs shadow-xs' : 'w-12',
              isDisabled
                ? 'opacity-40 cursor-not-allowed text-[#5C5C5C] dark:text-[#A3A3A3]'
                : 'cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F0F0F] dark:focus-visible:outline-[#FFD60A]',
              !isDisabled && item.active
                ? 'text-[#0F0F0F]'
                : !isDisabled && !item.prominent
                  ? 'text-[#5C5C5C] hover:text-[#0F0F0F] dark:text-[#A3A3A3] dark:hover:text-white'
                  : '',
            )}
          >
            {item.active && (
              <motion.span
                layoutId="floating-nav-pill"
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 450, damping: 34 }
                }
                className="absolute inset-0 rounded-full bg-[#FFD60A]"
                aria-hidden="true"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {item.icon}
              {item.prominent && !item.active && (
                <span className="whitespace-nowrap">{item.label}</span>
              )}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
