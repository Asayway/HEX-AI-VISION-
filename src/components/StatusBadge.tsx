import { AlertTriangle, CheckCircle2, Info, PauseCircle, XCircle } from 'lucide-react';
import type {
  ChecklistItemStatus,
  CountingStatus,
  InspectionStatus,
  ReadinessSummaryStatus,
} from '../types/vision';

type AnyStatus =
  | InspectionStatus
  | CountingStatus
  | ChecklistItemStatus
  | ReadinessSummaryStatus
  | 'INFO';

export function StatusBadge({
  status,
  size = 'md',
}: {
  status: AnyStatus;
  size?: 'sm' | 'md' | 'lg';
}) {
  const sizeClass =
    size === 'lg'
      ? 'px-3.5 py-2 text-sm font-semibold gap-2'
      : size === 'sm'
      ? 'px-2 py-0.5 text-xs font-medium gap-1'
      : 'px-2.5 py-1 text-xs font-semibold gap-1.5';

  if (status === 'OK' || status === 'MATCH' || status === 'PASS' || status === 'READY FOR TRIAL') {
    return (
      <span
        className={`inline-flex items-center rounded-md border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 whitespace-nowrap shrink-0 ${sizeClass}`}
      >
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{status}</span>
      </span>
    );
  }

  if (
    status === 'NG' ||
    status === 'SHORTAGE' ||
    status === 'EXCESS' ||
    status === 'FAIL' ||
    status === 'NOT READY' ||
    status === 'ERROR'
  ) {
    return (
      <span
        className={`inline-flex items-center rounded-md border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-300 whitespace-nowrap shrink-0 ${sizeClass}`}
      >
        <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{status}</span>
      </span>
    );
  }

  if (status === 'REVIEW' || status === 'PENDING' || status === 'REQUIRES REVIEW') {
    return (
      <span
        className={`inline-flex items-center rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 whitespace-nowrap shrink-0 ${sizeClass}`}
      >
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{status}</span>
      </span>
    );
  }

  if (status === 'HOLD') {
    return (
      <span
        className={`inline-flex items-center rounded-md border border-amber-400 dark:border-amber-600 bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200 whitespace-nowrap shrink-0 ${sizeClass}`}
      >
        <PauseCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>HOLD</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 whitespace-nowrap shrink-0 ${sizeClass}`}
    >
      <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
}
