import React from 'react';
import { cn } from '../../lib/format';

export function BrandMark({ compact = false, subtitle = 'Retail POS & Ledger', className = '' }) {
  return (
    <div className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0F6B4E] text-white shadow-xs">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="2.5" />
          <path d="M7 8v8M10.5 8v8M14 8v5M17 8v5M14 16h3" strokeLinecap="round" />
        </svg>
      </div>
      {!compact ? (
        <div className="min-w-0 leading-tight">
          <div className="font-display text-base font-bold tracking-tight text-[#14181F]">VyaparDesk</div>
          {subtitle ? <div className="truncate max-w-[165px] text-[11px] font-medium text-[#525866]">{subtitle}</div> : null}
        </div>
      ) : null}
    </div>
  );
}
