import React from 'react';
import { AlertCircle } from 'lucide-react';
import { cn } from '../../lib/format';

export function FormField({ id, label, required = false, hint = '', error = '', className = '', children }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      {label ? (
        <label htmlFor={id} className="block text-sm font-medium text-[#14181F]">
          {label}
          {required ? <span className="ml-0.5 text-[#B91C1C]">*</span> : null}
        </label>
      ) : null}
      {children}
      {error ? (
        <p id={id ? `${id}-error` : undefined} role="alert" className="flex items-center gap-1.5 text-xs font-medium text-[#B91C1C]">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p className="text-xs text-[#525866]">{hint}</p>
      ) : null}
    </div>
  );
}

export const Input = React.forwardRef(function Input(
  { id, label, required, hint, error, leftIcon: LeftIcon, rightElement = null, className = '', wrapperClassName = '', ...props },
  ref
) {
  const inputNode = (
    <div className="relative flex items-center">
      {LeftIcon ? (
        <LeftIcon className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#6E7687]" aria-hidden="true" />
      ) : null}
      <input
        ref={ref}
        id={id}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error && id ? `${id}-error` : undefined}
        className={cn(
          'w-full min-h-11 rounded-lg border bg-white px-3.5 py-2 text-sm text-[#14181F] placeholder:text-[#6E7687] transition-colors',
          'hover:border-[#B8B2A6] focus:border-[#0F6B4E] focus:outline-none focus:ring-2 focus:ring-[#0F6B4E]/20',
          'disabled:bg-[#F2EFE9] disabled:text-[#6E7687] disabled:cursor-not-allowed',
          LeftIcon ? 'pl-10' : '',
          rightElement ? 'pr-10' : '',
          error ? 'border-[#B91C1C] focus:border-[#B91C1C] focus:ring-[#B91C1C]/20' : 'border-[#E5E2DC]',
          className
        )}
        {...props}
      />
      {rightElement ? <div className="absolute right-2.5 flex items-center">{rightElement}</div> : null}
    </div>
  );

  if (!label && !hint && !error) return inputNode;
  return (
    <FormField id={id} label={label} required={required} hint={hint} error={error} className={wrapperClassName}>
      {inputNode}
    </FormField>
  );
});

export const Select = React.forwardRef(function Select(
  { id, label, required, hint, error, options = [], className = '', wrapperClassName = '', children, ...props },
  ref
) {
  const selectNode = (
    <select
      ref={ref}
      id={id}
      aria-invalid={Boolean(error) || undefined}
      className={cn(
        'w-full min-h-11 rounded-lg border bg-white px-3.5 py-2 text-sm text-[#14181F] transition-colors',
        'hover:border-[#B8B2A6] focus:border-[#0F6B4E] focus:outline-none focus:ring-2 focus:ring-[#0F6B4E]/20',
        error ? 'border-[#B91C1C]' : 'border-[#E5E2DC]',
        className
      )}
      {...props}
    >
      {children ||
        options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
    </select>
  );

  if (!label && !hint && !error) return selectNode;
  return (
    <FormField id={id} label={label} required={required} hint={hint} error={error} className={wrapperClassName}>
      {selectNode}
    </FormField>
  );
});

export const Textarea = React.forwardRef(function Textarea(
  { id, label, required, hint, error, rows = 3, className = '', wrapperClassName = '', ...props },
  ref
) {
  const node = (
    <textarea
      ref={ref}
      id={id}
      rows={rows}
      aria-invalid={Boolean(error) || undefined}
      className={cn(
        'w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-[#14181F] placeholder:text-[#6E7687] transition-colors',
        'hover:border-[#B8B2A6] focus:border-[#0F6B4E] focus:outline-none focus:ring-2 focus:ring-[#0F6B4E]/20',
        error ? 'border-[#B91C1C]' : 'border-[#E5E2DC]',
        className
      )}
      {...props}
    />
  );

  if (!label && !hint && !error) return node;
  return (
    <FormField id={id} label={label} required={required} hint={hint} error={error} className={wrapperClassName}>
      {node}
    </FormField>
  );
});
