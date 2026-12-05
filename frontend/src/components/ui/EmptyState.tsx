import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface EmptyStateProps {
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center rounded-[28px] bg-white dark:bg-[#1C1C1C] p-8 border border-[#E5E5E5] dark:border-[#2E2E2E]',
        className,
      )}
    >
      {/* Custom PawRescue vector illustration (no emoji) */}
      <svg
        width="88"
        height="88"
        viewBox="0 0 88 88"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="mb-4"
      >
        <circle cx="44" cy="44" r="40" fill="#FFF7CC" />
        <circle cx="31" cy="34" r="5" fill="#0F0F0F" />
        <circle cx="44" cy="28" r="5.5" fill="#0F0F0F" />
        <circle cx="57" cy="34" r="5" fill="#0F0F0F" />
        <path
          d="M28 52C28 44.268 35.1634 38 44 38C52.8366 38 60 44.268 60 52C60 57.5228 54.6274 61 48 61C45.9 61 44 60 44 60C44 60 42.1 61 40 61C33.3726 61 28 57.5228 28 52Z"
          fill="#FFD60A"
          stroke="#0F0F0F"
          strokeWidth="2.5"
        />
      </svg>

      <h3 className="heading-display text-xl text-[#0F0F0F] dark:text-white mb-1.5">
        {title}
      </h3>
      <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3] max-w-sm mb-5">
        {description}
      </p>
      {action}
    </div>
  );
}
