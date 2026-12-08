import { Check, Clock, HeartHandshake, MapPin, Navigation, ShieldCheck } from 'lucide-react';
import { cn } from '../../lib/cn';

export type TimelineStatus =
  | 'Pending'
  | 'Accepted'
  | 'on_the_way'
  | 'arriving'
  | 'arrived'
  | 'In Progress'
  | 'Rescued';

export interface StatusTimelineStep {
  status: TimelineStatus | string;
  label: string;
  description?: string;
  timestamp?: string;
}

export interface StatusTimelineProps {
  currentStatus: string;
  steps?: StatusTimelineStep[];
  orientation?: 'vertical' | 'horizontal';
  className?: string;
}

const DEFAULT_STEPS: StatusTimelineStep[] = [
  { status: 'Pending', label: 'Pending', description: 'Report queued for nearby volunteers' },
  { status: 'Accepted', label: 'Accepted', description: 'Verified volunteer claimed case' },
  { status: 'In Progress', label: 'In Progress', description: 'Rescuer en route / treating' },
  { status: 'Rescued', label: 'Rescued', description: 'Animal safe and cared for' },
];

function getStepIcon(status: string) {
  switch (status) {
    case 'Pending':
      return Clock;
    case 'Accepted':
      return HeartHandshake;
    case 'on_the_way':
    case 'arriving':
    case 'In Progress':
      return Navigation;
    case 'arrived':
      return MapPin;
    case 'Rescued':
      return ShieldCheck;
    default:
      return Clock;
  }
}

function resolveActiveIndex(currentStatus: string, steps: StatusTimelineStep[]): number {
  const normalized = currentStatus === 'arriving' ? 'on_the_way' : currentStatus;
  const direct = steps.findIndex(
    (s) => s.status.toLowerCase() === normalized.toLowerCase(),
  );
  if (direct >= 0) return direct;
  const fallback = steps.findIndex(
    (s) => s.status.toLowerCase() === currentStatus.toLowerCase(),
  );
  return Math.max(0, fallback);
}

export function StatusTimeline({
  currentStatus,
  steps = DEFAULT_STEPS,
  orientation = 'vertical',
  className,
}: StatusTimelineProps) {
  const activeIdx = resolveActiveIndex(currentStatus, steps);
  const lastIndex = Math.max(0, steps.length - 1);

  if (orientation === 'horizontal') {
    const colStyle =
      steps.length === 6
        ? 'grid-cols-6'
        : steps.length === 5
          ? 'grid-cols-5'
          : 'grid-cols-4';
    return (
      <ol
        aria-label="Rescue status timeline"
        className={cn('grid gap-1.5', colStyle, className)}
      >
        {steps.map((step, index) => {
          const isComplete =
            index < activeIdx || (currentStatus === 'Rescued' && index === lastIndex);
          const isActive = index === activeIdx && currentStatus !== 'Rescued';
          const isRescued = step.status === 'Rescued' && currentStatus === 'Rescued';

          return (
            <li key={step.status} className="flex flex-col items-center text-center gap-1.5">
              <div
                className={cn(
                  'w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold border transition-colors',
                  isRescued
                    ? 'bg-[#0F766E] border-[#0F766E] text-white'
                    : isComplete
                      ? 'bg-[#0F0F0F] border-[#0F0F0F] text-white dark:bg-white dark:text-[#0F0F0F]'
                      : isActive
                        ? 'bg-[#FFD60A] border-[#FFD60A] text-[#0F0F0F]'
                        : 'bg-[#F4F4F4] border-[#E5E5E5] text-[#5C5C5C] dark:bg-[#262626] dark:border-[#3A3A3A] dark:text-[#A3A3A3]',
                )}
              >
                {isComplete || isRescued ? (
                  <Check size={14} strokeWidth={2.5} aria-hidden="true" />
                ) : (
                  index + 1
                )}
              </div>
              <span
                className={cn(
                  'text-xs font-semibold leading-tight',
                  isActive || isRescued
                    ? 'text-[#0F0F0F] dark:text-white'
                    : 'text-[#5C5C5C] dark:text-[#A3A3A3]',
                )}
              >
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>
    );
  }

  return (
    <ol aria-label="Rescue status timeline" className={cn('space-y-4', className)}>
      {steps.map((step, index) => {
        const isComplete =
          index < activeIdx || (currentStatus === 'Rescued' && index === lastIndex);
        const isActive = index === activeIdx && currentStatus !== 'Rescued';
        const isRescued = step.status === 'Rescued' && currentStatus === 'Rescued';
        const Icon = getStepIcon(step.status);

        return (
          <li key={step.status} className="relative flex items-start gap-3.5">
            {index < steps.length - 1 && (
              <span
                aria-hidden="true"
                className={cn(
                  'absolute left-[17px] top-9 w-0.5 h-[calc(100%-8px)]',
                  isComplete
                    ? 'bg-[#0F0F0F] dark:bg-white'
                    : 'bg-[#E5E5E5] dark:bg-[#2E2E2E]',
                )}
              />
            )}

            <div
              className={cn(
                'relative z-10 w-9 h-9 rounded-full flex items-center justify-center shrink-0 border transition-colors',
                isRescued
                  ? 'bg-[#0F766E] border-[#0F766E] text-white'
                  : isComplete
                    ? 'bg-[#0F0F0F] border-[#0F0F0F] text-white dark:bg-white dark:text-[#0F0F0F]'
                    : isActive
                      ? 'bg-[#FFD60A] border-[#FFD60A] text-[#0F0F0F]'
                      : 'bg-[#F4F4F4] border-[#E5E5E5] text-[#5C5C5C] dark:bg-[#262626] dark:border-[#3A3A3A] dark:text-[#A3A3A3]',
              )}
            >
              {isComplete && !isRescued ? (
                <Check size={16} strokeWidth={2.5} aria-hidden="true" />
              ) : (
                <Icon size={16} strokeWidth={2} aria-hidden="true" />
              )}
            </div>

            <div className="flex-1 min-w-0 pt-0.5">
              <div className="flex items-center justify-between gap-2">
                <p
                  className={cn(
                    'text-sm font-bold',
                    isRescued
                      ? 'text-[#0F766E] dark:text-[#5EEAD4]'
                      : isActive || isComplete
                        ? 'text-[#0F0F0F] dark:text-white'
                        : 'text-[#5C5C5C] dark:text-[#A3A3A3]',
                  )}
                >
                  {step.label}
                </p>
                {step.timestamp && (
                  <span className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3] tabular-nums">
                    {step.timestamp}
                  </span>
                )}
              </div>
              {step.description && (
                <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3] mt-0.5">
                  {step.description}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
