import { motion, useReducedMotion } from 'framer-motion';
import type { SeverityLevel } from '../../design/tokens';
import { cn } from '../../lib/cn';

export interface MapMarkerProps {
  severity: SeverityLevel;
  selected?: boolean;
  label?: string;
  onClick?: () => void;
  className?: string;
}

const DOT_COLOR: Record<SeverityLevel, string> = {
  critical: 'bg-[#DC2626]',
  high: 'bg-[#EA580C]',
  moderate: 'bg-[#F59E0B]',
  low: 'bg-[#16A34A]',
};

const RING_COLOR: Record<SeverityLevel, string> = {
  critical: 'bg-[#DC2626]/35',
  high: 'bg-[#EA580C]/35',
  moderate: 'bg-[#F59E0B]/35',
  low: 'bg-[#16A34A]/35',
};

export function MapMarker({
  severity,
  selected = false,
  label,
  onClick,
  className,
}: MapMarkerProps) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label ?? `${severity} severity rescue marker`}
      className={cn(
        'relative inline-flex items-center justify-center w-11 h-11 cursor-pointer bg-transparent border-0 p-0',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD60A] rounded-full',
        className,
      )}
    >
      {!prefersReducedMotion && (
        <motion.span
          aria-hidden="true"
          animate={{ scale: [1, 1.85, 1], opacity: [0.65, 0, 0.65] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          className={cn(
            'absolute w-6 h-6 rounded-full',
            selected ? 'bg-[#FFD60A]/45' : RING_COLOR[severity],
          )}
        />
      )}
      <span
        className={cn(
          'relative z-10 w-4 h-4 rounded-full border-2 border-white shadow-md',
          selected ? 'bg-[#FFD60A] ring-4 ring-[#FFD60A]/40' : DOT_COLOR[severity],
        )}
      />
    </button>
  );
}
