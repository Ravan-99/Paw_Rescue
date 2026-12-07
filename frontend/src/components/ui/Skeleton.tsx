import { cn } from '../../lib/cn';

export interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-pulse rounded-2xl bg-[#E5E5E5]/80 dark:bg-[#262626]',
        className,
      )}
    />
  );
}

export function CaseCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="rounded-[30px] bg-white dark:bg-[#1C1C1C] p-5 border border-[#E5E5E5] dark:border-[#2E2E2E] space-y-4"
    >
      <div className="flex items-center justify-between">
        <div className="flex gap-2">
          <Skeleton className="h-6 w-20 rounded-full" />
          <Skeleton className="h-6 w-16 rounded-full" />
        </div>
        <Skeleton className="h-11 w-11 rounded-full" />
      </div>
      <Skeleton className="h-4 w-44" />
      <div className="flex items-center justify-between gap-4">
        <Skeleton className="h-14 flex-1" />
        <Skeleton className="h-24 w-24 rounded-2xl shrink-0" />
      </div>
      <div className="flex items-center gap-3">
        <Skeleton className="h-[52px] flex-1 rounded-full" />
        <Skeleton className="h-[52px] w-20 rounded-full shrink-0" />
      </div>
    </div>
  );
}
