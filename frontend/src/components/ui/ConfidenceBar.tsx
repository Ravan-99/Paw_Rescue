import { Sparkles } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { cn } from '../../lib/cn';

export interface ConfidenceBarProps {
  label: string;
  value: number; // 0..1
  badgeText?: string;
  helperText?: string;
  className?: string;
}

export function ConfidenceBar({
  label,
  value,
  badgeText = 'AI suggestion',
  helperText,
  className,
}: ConfidenceBarProps) {
  const prefersReducedMotion = useReducedMotion();
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const percent = Math.round(clamped * 100);

  return (
    <div
      className={cn(
        'rounded-2xl bg-[#F4F4F4] dark:bg-[#262626] p-3.5 border border-[#E5E5E5] dark:border-[#2E2E2E]',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#5C5C5C] dark:text-[#A3A3A3]">
          <Sparkles size={13} strokeWidth={2} aria-hidden="true" />
          {badgeText}
        </span>
        <span className="text-sm font-bold text-[#0F0F0F] dark:text-white tabular-nums">
          {percent}%
        </span>
      </div>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-sm font-semibold text-[#0F0F0F] dark:text-white">
          {label}
        </span>
      </div>
      <div
        className="h-2 w-full rounded-full bg-[#E5E5E5] dark:bg-[#1C1C1C] overflow-hidden"
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${label}: ${percent}%`}
      >
        <motion.div
          className="h-full rounded-full bg-[#FFD60A]"
          initial={prefersReducedMotion ? { width: `${percent}%` } : { width: 0 }}
          animate={{ width: `${percent}%` }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 0.6, ease: 'easeOut' }
          }
        />
      </div>
      {helperText && (
        <p className="mt-1.5 text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
          {helperText}
        </p>
      )}
    </div>
  );
}
