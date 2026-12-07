import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
} from 'lucide-react';
import type { SeverityLevel } from '../../design/tokens';
import { cn } from '../../lib/cn';

export interface SeverityChipProps {
  severity: SeverityLevel;
  label?: string;
  className?: string;
}

const SEVERITY_CONFIG: Record<
  SeverityLevel,
  {
    defaultLabel: string;
    classes: string;
    dotClass: string;
    Icon: typeof AlertTriangle;
  }
> = {
  critical: {
    defaultLabel: 'Critical',
    classes:
      'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA] dark:bg-[#450A0A] dark:text-[#FCA5A5] dark:border-[#7F1D1D]',
    dotClass: 'bg-[#DC2626]',
    Icon: ShieldAlert,
  },
  high: {
    defaultLabel: 'High',
    classes:
      'bg-[#FFEDD5] text-[#9A3412] border-[#FED7AA] dark:bg-[#431407] dark:text-[#FDBA74] dark:border-[#7C2D12]',
    dotClass: 'bg-[#EA580C]',
    Icon: AlertTriangle,
  },
  moderate: {
    defaultLabel: 'Moderate',
    classes:
      'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A] dark:bg-[#451A03] dark:text-[#FCD34D] dark:border-[#78350F]',
    dotClass: 'bg-[#F59E0B]',
    Icon: AlertCircle,
  },
  low: {
    defaultLabel: 'Low',
    classes:
      'bg-[#DCFCE7] text-[#166534] border-[#BBF7D0] dark:bg-[#052E16] dark:text-[#86EFAC] dark:border-[#14532D]',
    dotClass: 'bg-[#16A34A]',
    Icon: CheckCircle2,
  },
};

export function SeverityChip({
  severity,
  label,
  className,
}: SeverityChipProps) {
  const config = SEVERITY_CONFIG[severity];
  const { Icon } = config;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border',
        config.classes,
        className,
      )}
    >
      <span
        className={cn('w-2 h-2 rounded-full shrink-0', config.dotClass)}
        aria-hidden="true"
      />
      <Icon size={13} strokeWidth={2} aria-hidden="true" />
      <span>{label ?? config.defaultLabel}</span>
    </span>
  );
}
