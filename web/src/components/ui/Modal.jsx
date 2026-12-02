import React, { useEffect } from 'react';
import { X, AlertTriangle } from 'lucide-react';
import { Button } from './Button';
import { cn } from '../../lib/format';

export function Modal({
  open,
  onClose,
  title,
  description = '',
  size = 'md',
  preventClose = false,
  footer = null,
  children,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !preventClose) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, preventClose]);

  if (!open) return null;

  const widths = {
    sm: 'max-w-md',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#14181F]/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !preventClose) onClose?.();
      }}
    >
      <div className={cn('w-full rounded-xl border border-[#E5E2DC] bg-white shadow-xl', widths[size] || widths.md)}>
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E2DC] px-5 py-4">
          <div>
            <h2 id="modal-title" className="font-display text-lg font-semibold text-[#14181F]">
              {title}
            </h2>
            {description ? <p className="mt-1 text-xs text-[#525866]">{description}</p> : null}
          </div>
          <button
            type="button"
            disabled={preventClose}
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#525866] hover:bg-[#F2EFE9] hover:text-[#14181F] disabled:opacity-40 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[75dvh] overflow-y-auto px-5 py-4">{children}</div>
        {footer ? (
          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#E5E2DC] bg-[#F8F7F4] px-5 py-3.5 rounded-b-xl">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title = 'Confirm Action',
  description = 'Are you sure you want to proceed?',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  loading = false,
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      preventClose={loading}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={variant} loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#FEE2E2] text-[#B91C1C]">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </div>
        <p className="text-sm leading-relaxed text-[#525866]">{description}</p>
      </div>
    </Modal>
  );
}

export function Drawer({ open, onClose, title, subtitle = '', description = '', width = 'max-w-md', side = 'right', footer = null, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  const sub = subtitle || description;

  return (
    <div
      className="fixed inset-0 z-50 flex bg-[#14181F]/45"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className={cn(
          'flex h-[100dvh] w-full flex-col bg-white shadow-2xl border-[#E5E2DC]',
          width,
          side === 'right' ? 'ml-auto border-l' : 'mr-auto border-r'
        )}
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#E5E2DC] px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#14181F]">{title}</h2>
            {sub ? <p className="mt-0.5 text-xs text-[#525866]">{sub}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[#525866] hover:bg-[#F2EFE9] hover:text-[#14181F] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
        {footer ? <div className="border-t border-[#E5E2DC] bg-[#F8F7F4] p-4">{footer}</div> : null}
      </div>
    </div>
  );
}
