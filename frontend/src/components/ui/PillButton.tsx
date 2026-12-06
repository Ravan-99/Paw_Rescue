import { forwardRef, type ReactNode } from 'react';
import { motion, useReducedMotion, type HTMLMotionProps } from 'framer-motion';
import { cn } from '../../lib/cn';

export type PillButtonVariant = 'yellow' | 'black' | 'white' | 'ghost';
export type PillButtonSize = 'sm' | 'md' | 'lg';

export interface PillButtonProps
  extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: PillButtonVariant;
  size?: PillButtonSize;
  children: ReactNode;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<PillButtonVariant, string> = {
  yellow:
    'bg-[#FFD60A] text-[#0F0F0F] hover:bg-[#EAC300] shadow-sm border border-[#EAC300]/40',
  black:
    'bg-[#0F0F0F] text-white hover:bg-[#262626] dark:bg-white dark:text-[#0F0F0F] dark:hover:bg-neutral-200 border border-transparent',
  white:
    'bg-white text-[#0F0F0F] hover:bg-[#F4F4F4] dark:bg-[#1C1C1C] dark:text-white dark:hover:bg-[#262626] border border-[#E5E5E5] dark:border-[#2E2E2E]',
  ghost:
    'bg-transparent text-[#0F0F0F] hover:bg-black/5 dark:text-white dark:hover:bg-white/10 border border-transparent',
};

const SIZE_CLASSES: Record<PillButtonSize, string> = {
  sm: 'min-h-[44px] px-4 text-sm',
  md: 'min-h-[46px] px-5 text-sm',
  lg: 'min-h-[52px] px-7 text-base',
};

export const PillButton = forwardRef<HTMLButtonElement, PillButtonProps>(
  function PillButton(
    {
      variant = 'black',
      size = 'md',
      fullWidth = false,
      type = 'button',
      className,
      children,
      disabled,
      ...rest
    },
    ref,
  ) {
    const prefersReducedMotion = useReducedMotion();

    return (
      <motion.button
        ref={ref}
        type={type}
        whileHover={prefersReducedMotion || disabled ? undefined : { y: -1 }}
        whileTap={prefersReducedMotion || disabled ? undefined : { scale: 0.98 }}
        transition={{ type: 'spring', stiffness: 420, damping: 28 }}
        disabled={disabled}
        className={cn(
          'inline-flex items-center justify-center gap-2 rounded-full font-semibold tracking-tight transition-colors cursor-pointer select-none',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F0F0F] dark:focus-visible:outline-[#FFD60A]',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[size],
          fullWidth && 'w-full',
          className,
        )}
        {...rest}
      >
        {children}
      </motion.button>
    );
  },
);
