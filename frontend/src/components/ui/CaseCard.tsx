import { ArrowUpRight, MapPin } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import type { SeverityLevel } from '../../design/tokens';
import { cn } from '../../lib/cn';
import { SeverityChip } from './SeverityChip';
import { SlideToAccept } from './SlideToAccept';

export interface CaseCardProps {
  title: string;
  location: string;
  timeAgo: string;
  severity: SeverityLevel;
  severityLabel?: string;
  distanceLabel?: string;
  etaLabel?: string;
  imageUrl?: string;
  imageAlt?: string;
  accepted?: boolean;
  onAccept?: () => void | Promise<void>;
  onOpen?: () => void;
  slideLabel?: string;
  acceptedLabel?: string;
  className?: string;
}

export function CaseCard({
  title,
  location,
  timeAgo,
  severity,
  severityLabel,
  distanceLabel,
  etaLabel,
  imageUrl,
  imageAlt,
  accepted = false,
  onAccept,
  onOpen,
  slideLabel = 'Slide to accept',
  acceptedLabel = 'Accepted',
  className,
}: CaseCardProps) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <motion.article
      whileHover={prefersReducedMotion ? undefined : { y: -3 }}
      transition={{ type: 'spring', stiffness: 320, damping: 24 }}
      className={cn(
        'relative rounded-[30px] bg-white dark:bg-[#1C1C1C] p-5 border border-[#E5E5E5]/80 dark:border-[#2E2E2E]',
        'shadow-[0_12px_32px_rgba(15,15,15,0.08),0_2px_6px_rgba(15,15,15,0.04)]',
        className,
      )}
    >
      {/* Top row: severity chip, time chip, open button */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 flex-wrap">
          <SeverityChip severity={severity} label={severityLabel} />
          <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-[#F4F4F4] text-[#5C5C5C] dark:bg-[#262626] dark:text-[#A3A3A3]">
            {timeAgo}
          </span>
        </div>

        {onOpen && (
          <button
            type="button"
            onClick={onOpen}
            aria-label={`Open details for ${title}`}
            className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-[#0F0F0F] text-white dark:bg-white dark:text-[#0F0F0F] hover:opacity-90 transition-opacity cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD60A]"
          >
            <ArrowUpRight size={18} strokeWidth={2} />
          </button>
        )}
      </div>

      {/* Location line */}
      <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5C5C5C] dark:text-[#A3A3A3] mb-2">
        <MapPin size={13} strokeWidth={2} aria-hidden="true" />
        <span>{location}</span>
      </p>

      {/* Main row: Title + Animal visual */}
      <div className="flex items-center justify-between gap-4 mb-4">
        <h3 className="heading-display text-2xl sm:text-[28px] leading-[1.1] text-[#0F0F0F] dark:text-white">
          {title}
        </h3>
        {imageUrl && (
          <img
            src={imageUrl}
            alt={imageAlt ?? title}
            loading="lazy"
            className="w-24 h-24 rounded-2xl object-cover shrink-0 border border-[#E5E5E5] dark:border-[#2E2E2E]"
          />
        )}
      </div>

      {/* Bottom action row: SlideToAccept + dark distance/ETA pill */}
      <div className="flex items-center justify-between gap-2.5">
        {onAccept ? (
          <SlideToAccept
            label={slideLabel}
            acceptedLabel={acceptedLabel}
            accepted={accepted}
            onAccept={onAccept}
            className="flex-1"
          />
        ) : (
          <div className="flex-1" />
        )}

        {(distanceLabel || etaLabel) && (
          <div className="flex flex-col items-center justify-center min-w-[74px] h-[52px] px-3.5 rounded-full bg-[#0F0F0F] text-white dark:bg-[#262626] shrink-0">
            {etaLabel && (
              <span className="text-[10px] font-medium text-neutral-300 leading-none mb-0.5">
                {etaLabel}
              </span>
            )}
            {distanceLabel && (
              <span className="text-xs font-bold leading-none tabular-nums">
                {distanceLabel}
              </span>
            )}
          </div>
        )}
      </div>
    </motion.article>
  );
}
