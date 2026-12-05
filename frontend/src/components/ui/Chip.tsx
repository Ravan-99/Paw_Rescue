import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  icon?: ReactNode;
  children: ReactNode;
}

export function Chip({
  active = false,
  icon,
  children,
  className,
  ...rest
}: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        'inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-full text-sm font-semibold transition-all cursor-pointer select-none whitespace-nowrap',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F0F0F] dark:focus-visible:outline-[#FFD60A]',
        active
          ? 'bg-[#FFD60A] text-[#0F0F0F] shadow-sm border border-[#EAC300]/50'
          : 'bg-white text-[#0F0F0F] hover:bg-[#F4F4F4] border border-[#E5E5E5] dark:bg-[#1C1C1C] dark:text-[#FAFAFA] dark:border-[#2E2E2E] dark:hover:bg-[#262626]',
        className,
      )}
      {...rest}
    >
      {icon && <span className="shrink-0">{icon}</span>}
      <span>{children}</span>
    </button>
  );
}
