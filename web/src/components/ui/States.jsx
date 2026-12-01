import React, { useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { AlertCircle, CheckCircle2, Info, Inbox, RefreshCw, X } from 'lucide-react';
import { Button } from './Button';
import { dismissToast } from '../../store/uiSlice';
import { cn } from '../../lib/format';

export function Skeleton({ className = '' }) {
  return <div className={cn('animate-pulse rounded-md bg-[#E5E2DC]/80', className)} aria-hidden="true" />;
}

export function PageLoader({ label = 'Loading shop workspace...' }) {
  return (
    <div className="flex min-h-[45vh] flex-col items-center justify-center gap-3 p-8 text-center">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#E5E2DC] border-t-[#0F6B4E]" />
      <p className="text-sm font-medium text-[#525866]">{label}</p>
    </div>
  );
}

export function EmptyState({
  icon: Icon = Inbox,
  title = 'No records found',
  description = 'Try clearing your active filters or create your first entry.',
  actionLabel = '',
  onAction = null,
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#CFCAC0] bg-[#F8F7F4]/60 px-6 py-10 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#E6F4EE] text-[#0F6B4E]">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </div>
      <h4 className="mt-3 font-display text-base font-semibold text-[#14181F]">{title}</h4>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-[#525866]">{description}</p>
      {actionLabel && onAction ? (
        <div className="mt-4">
          <Button size="sm" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function ErrorState({
  title = 'Could not load data',
  message = 'Check your network or server status and retry.',
  onRetry = null,
}) {
  return (
    <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/45 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#B91C1C]" aria-hidden="true" />
          <div>
            <h4 className="text-sm font-semibold text-[#991B1B]">{title}</h4>
            <p className="mt-1 text-xs text-[#7F1D1D]">{message}</p>
          </div>
        </div>
        {onRetry ? (
          <Button variant="outline" size="sm" leftIcon={RefreshCw} onClick={onRetry}>
            Retry
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function ToastViewport() {
  const toasts = useSelector((state) => state.ui.toasts);
  const dispatch = useDispatch();

  useEffect(() => {
    if (!toasts.length) return undefined;
    const timers = toasts.map((t) => setTimeout(() => dispatch(dismissToast(t.id)), 4500));
    return () => timers.forEach(clearTimeout);
  }, [toasts, dispatch]);

  if (!toasts.length) return null;

  const iconMap = {
    success: <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0" />,
    error: <AlertCircle className="h-4 w-4 text-[#B91C1C] shrink-0" />,
    warning: <AlertCircle className="h-4 w-4 text-[#B45309] shrink-0" />,
    info: <Info className="h-4 w-4 text-[#1D4ED8] shrink-0" />,
  };

  return (
    <div className="fixed right-4 bottom-20 md:bottom-5 z-[90] flex w-full max-w-sm flex-col gap-2 pointer-events-none px-4 sm:px-0">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className="pointer-events-auto flex items-start gap-3 rounded-lg border border-[#E5E2DC] bg-white p-3.5 shadow-lg"
        >
          <div className="mt-0.5">{iconMap[toast.type] || iconMap.info}</div>
          <div className="flex-1 min-w-0">
            {toast.title ? <p className="text-sm font-semibold text-[#14181F]">{toast.title}</p> : null}
            {toast.message ? <p className="text-xs text-[#525866] mt-0.5">{toast.message}</p> : null}
          </div>
          <button
            type="button"
            onClick={() => dispatch(dismissToast(toast.id))}
            aria-label="Dismiss notification"
            className="rounded p-1 text-[#6E7687] hover:bg-[#F2EFE9] hover:text-[#14181F] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
