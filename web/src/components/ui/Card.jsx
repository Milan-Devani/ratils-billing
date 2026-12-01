import React from 'react';
import { ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { cn } from '../../lib/format';

const BADGE_STYLES = {
  success: 'bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]',
  warning: 'bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]',
  danger: 'bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]',
  info: 'bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]',
  brand: 'bg-[#E6F4EE] text-[#0F6B4E] border-[#B7E2D0]',
  neutral: 'bg-[#F2EFE9] text-[#525866] border-[#E5E2DC]',
};

export function Badge({ variant = 'neutral', className = '', children }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium',
        BADGE_STYLES[variant] || BADGE_STYLES.neutral,
        className
      )}
    >
      {children}
    </span>
  );
}

export function Card({ className = '', children, ...props }) {
  return (
    <div
      className={cn('rounded-lg border border-[#E5E2DC] bg-white shadow-[0_1px_2px_rgba(20,24,31,0.03)]', className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, action = null, className = '' }) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E2DC] px-5 py-4', className)}>
      <div>
        <h3 className="font-display text-base font-semibold text-[#14181F]">{title}</h3>
        {subtitle ? <p className="mt-0.5 text-xs text-[#525866]">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex items-center gap-2">{action}</div> : null}
    </div>
  );
}

export function CardBody({ className = '', children }) {
  return <div className={cn('p-5', className)}>{children}</div>;
}

export function StatCard({ label, value, subtext = '', deltaPercent = null, icon: Icon = null, accent = 'emerald' }) {
  const accentClasses = {
    emerald: 'bg-[#E6F4EE] text-[#0F6B4E]',
    amber: 'bg-[#FEF3C7] text-[#B45309]',
    crimson: 'bg-[#FEE2E2] text-[#B91C1C]',
    blue: 'bg-[#DBEAFE] text-[#1D4ED8]',
  };

  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium uppercase tracking-wider text-[#525866]">{label}</span>
        {Icon ? (
          <div className={cn('flex h-9 w-9 items-center justify-center rounded-lg', accentClasses[accent] || accentClasses.emerald)}>
            <Icon className="h-4 w-4" aria-hidden="true" />
          </div>
        ) : null}
      </div>
      <div className="mt-2.5 font-mono-num text-2xl font-semibold text-[#14181F]">{value}</div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        {deltaPercent !== null && deltaPercent !== undefined ? (
          <span
            className={cn(
              'inline-flex items-center gap-0.5 font-medium font-mono-num',
              deltaPercent >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
            )}
          >
            {deltaPercent >= 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
            {Math.abs(deltaPercent).toFixed(1)}% vs prior
          </span>
        ) : null}
        {subtext ? <span className="text-[#525866]">{subtext}</span> : null}
      </div>
    </Card>
  );
}
