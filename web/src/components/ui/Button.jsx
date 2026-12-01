import React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/format';

const VARIANT_CLASSES = {
  primary:
    'bg-[#0F6B4E] text-white border border-[#0F6B4E] hover:bg-[#0B533C] hover:border-[#0B533C] active:translate-y-[0.5px] shadow-xs',
  secondary:
    'bg-[#F2EFE9] text-[#14181F] border border-[#E5E2DC] hover:bg-[#E7E3DA] active:translate-y-[0.5px]',
  outline:
    'bg-white text-[#14181F] border border-[#CFCAC0] hover:bg-[#F8F7F4] active:translate-y-[0.5px]',
  ghost:
    'bg-transparent text-[#525866] border border-transparent hover:bg-[#F2EFE9] hover:text-[#14181F]',
  danger:
    'bg-[#B91C1C] text-white border border-[#B91C1C] hover:bg-[#991B1B] hover:border-[#991B1B] active:translate-y-[0.5px]',
};

const SIZE_CLASSES = {
  sm: 'min-h-9 px-3 py-1.5 text-xs gap-1.5',
  md: 'min-h-11 px-4 py-2.5 text-sm gap-2',
  lg: 'min-h-12 px-5 py-3 text-base gap-2.5',
};

export const Button = React.forwardRef(function Button(
  {
    variant = 'primary',
    size = 'md',
    loading = false,
    disabled = false,
    leftIcon: LeftIcon = null,
    rightIcon: RightIcon = null,
    className = '',
    type = 'button',
    children,
    ...props
  },
  ref
) {
  const isDisabled = disabled || loading;

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center rounded-lg font-medium transition-colors duration-150 select-none cursor-pointer',
        'disabled:opacity-55 disabled:cursor-not-allowed disabled:transform-none',
        VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary,
        SIZE_CLASSES[size] || SIZE_CLASSES.md,
        className
      )}
      {...props}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
      ) : LeftIcon ? (
        <LeftIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
      ) : null}
      <span>{children}</span>
      {!loading && RightIcon ? <RightIcon className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
    </button>
  );
});
