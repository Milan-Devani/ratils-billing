import React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ShieldAlert, KeyRound } from 'lucide-react';
import { Modal } from './Modal';
import { Input } from './Input';
import { Button } from './Button';
import { apiClient } from '../../lib/api';

const pinSchema = z.object({
  pin: z.string().regex(/^\d{4,8}$/, 'Enter a valid 4 to 8 digit Manager PIN'),
  reason: z.string().max(160).optional(),
});

export function ManagerPinModal({
  open,
  onClose,
  action = 'discount_override',
  title = 'Manager Approval Required',
  description = 'Enter a Manager or Shop Owner PIN to authorize this restricted counter action.',
  onApproved,
}) {
  const [serverError, setServerError] = React.useState('');
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(pinSchema),
    defaultValues: { pin: '', reason: '' },
  });

  const onSubmit = async (values) => {
    setServerError('');
    try {
      const res = await apiClient.post('/auth/verify-manager-pin', {
        pin: values.pin,
        action,
        reason: values.reason || '',
      });
      const data = res.data.data;
      reset();
      onApproved?.(data);
      onClose?.();
    } catch (err) {
      // Preserve form input when request fails
      setServerError(err.message || 'Invalid Manager PIN.');
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={title} description={description} size="sm" preventClose={isSubmitting}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="flex items-center gap-2.5 rounded-lg border border-[#FDE68A] bg-[#FEF3C7]/60 p-3 text-xs text-[#92400E]">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>Requested action: <strong className="font-mono-num">{action}</strong></span>
        </div>

        {serverError ? (
          <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3 py-2 text-xs font-medium text-[#B91C1C]">
            {serverError}
          </div>
        ) : null}

        <Input
          id="manager-pin-input"
          label="Manager / Owner PIN"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          placeholder="••••"
          required
          leftIcon={KeyRound}
          error={errors.pin?.message}
          {...register('pin')}
        />

        <Input
          id="manager-pin-reason"
          label="Note for Audit Log (Optional)"
          placeholder="e.g., Festival loyal customer discount"
          error={errors.reason?.message}
          {...register('reason')}
        />

        <div className="flex justify-end gap-2.5 pt-2">
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" loading={isSubmitting}>
            Verify & Approve
          </Button>
        </div>
      </form>
    </Modal>
  );
}
