import { useRef, useState } from 'react';
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  type PanInfo,
} from 'framer-motion';
import { Check, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface SlideToAcceptProps {
  label?: string;
  acceptedLabel?: string;
  onAccept: () => void | Promise<void>;
  disabled?: boolean;
  accepted?: boolean;
  className?: string;
}

const HANDLE_SIZE = 44;
const TRACK_PADDING = 4;

export function SlideToAccept({
  label = 'Slide to accept',
  acceptedLabel = 'Accepted',
  onAccept,
  disabled = false,
  accepted = false,
  className,
}: SlideToAcceptProps) {
  const prefersReducedMotion = useReducedMotion();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const x = useMotionValue(0);
  const [isCompleted, setIsCompleted] = useState(accepted);
  const [isBusy, setIsBusy] = useState(false);

  const done = accepted || isCompleted;

  async function triggerAccept() {
    if (disabled || done || isBusy) {
      return;
    }
    setIsBusy(true);
    try {
      await onAccept();
      setIsCompleted(true);
    } catch {
      if (prefersReducedMotion) {
        x.set(0);
      } else {
        animate(x, 0, { type: 'spring', stiffness: 420, damping: 30 });
      }
    } finally {
      setIsBusy(false);
    }
  }

  function getMaxDrag(): number {
    const width = trackRef.current?.offsetWidth ?? 210;
    return Math.max(80, width - HANDLE_SIZE - TRACK_PADDING * 2);
  }

  function handleDragEnd(
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo,
  ) {
    if (disabled || done || isBusy) {
      return;
    }
    const maxDrag = getMaxDrag();
    if (info.offset.x >= maxDrag * 0.65 || x.get() >= maxDrag * 0.65) {
      if (prefersReducedMotion) {
        x.set(maxDrag);
      } else {
        animate(x, maxDrag, { type: 'spring', stiffness: 360, damping: 28 });
      }
      void triggerAccept();
    } else if (prefersReducedMotion) {
      x.set(0);
    } else {
      animate(x, 0, { type: 'spring', stiffness: 420, damping: 30 });
    }
  }

  return (
    <div
      ref={trackRef}
      className={cn(
        'relative flex items-center h-[52px] min-w-[196px] rounded-full p-1 select-none overflow-hidden border transition-colors',
        done
          ? 'bg-[#0F766E] border-[#0F766E] text-white'
          : 'bg-[#F4F4F4] border-[#E5E5E5] text-[#0F0F0F] dark:bg-[#262626] dark:border-[#3A3A3A] dark:text-white',
        disabled && 'opacity-50 pointer-events-none',
        className,
      )}
    >
      {/* Draggable yellow pill handle */}
      <motion.div
        drag={disabled || done || isBusy ? false : 'x'}
        dragConstraints={{ left: 0, right: getMaxDrag() }}
        dragElastic={0.05}
        onDragEnd={handleDragEnd}
        style={{ x: done ? 0 : x }}
        aria-hidden="true"
        className={cn(
          'z-10 flex items-center justify-center w-11 h-11 rounded-full shrink-0 shadow-sm cursor-grab active:cursor-grabbing',
          done ? 'bg-white text-[#0F766E]' : 'bg-[#FFD60A] text-[#0F0F0F]',
        )}
      >
        {done ? (
          <Check size={18} strokeWidth={2.5} />
        ) : (
          <ChevronRight size={20} strokeWidth={2.5} />
        )}
      </motion.div>

      {/* Keyboard / screen-reader / tap accessible trigger */}
      <button
        type="button"
        onClick={() => void triggerAccept()}
        disabled={disabled || done || isBusy}
        aria-label={done ? acceptedLabel : label}
        className={cn(
          'flex-1 flex items-center justify-center gap-1.5 pr-3 pl-2 h-full text-sm font-semibold tracking-tight bg-transparent border-0 cursor-pointer',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F0F0F] dark:focus-visible:outline-[#FFD60A] rounded-full',
          done ? 'text-white' : 'text-[#0F0F0F] dark:text-white',
        )}
      >
        <span>{done ? acceptedLabel : isBusy ? '...' : label}</span>
        {!done && (
          <span
            className="inline-flex items-center text-[#5C5C5C] dark:text-[#A3A3A3]"
            aria-hidden="true"
          >
            <ChevronRight size={14} strokeWidth={2} />
            <ChevronRight size={14} strokeWidth={2} className="-ml-2" />
          </span>
        )}
      </button>
    </div>
  );
}
