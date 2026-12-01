import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { User, Mail, Phone, Lock, KeyRound } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Input, Select } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { apiClient } from '../../lib/api';

const staffSchema = z.object({
  full_name: z.string().trim().min(1, 'Staff full name is required'),
  username: z.string().trim().min(3, 'Username must be at least 3 characters'),
  email: z.string().trim().email('Enter a valid email address').or(z.literal('')),
  phone: z.string().trim().max(30).optional(),
  role_id: z.string().min(1, 'Select a role'),
  password: z.string().optional(),
  manager_pin: z.string().trim().optional().refine((v) => !v || /^\d{4,8}$/.test(v), 'PIN must be 4 to 8 digits'),
  max_discount_override: z.string().optional(),
  is_active: z.boolean().default(true),
});

export function StaffFormModal({ open, onClose, editingStaff = null, roles = [], isActorOwner = false, onSaved }) {
  const isEdit = Boolean(editingStaff);
  const [serverError, setServerError] = useState('');

  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(staffSchema),
    defaultValues: { full_name: '', username: '', email: '', phone: '', role_id: '', password: '', manager_pin: '', max_discount_override: '', is_active: true },
  });

  useEffect(() => {
    if (!open) return;
    setServerError('');
    const allowed = roles.filter((r) => isActorOwner || r.role_key !== 'owner');
    const defRole = editingStaff?.role_id || allowed.find((r) => r.role_key === 'sales_staff')?.id || allowed[0]?.id || '';
    reset({
      full_name: editingStaff?.full_name || '',
      username: editingStaff?.username || '',
      email: editingStaff?.email || '',
      phone: editingStaff?.phone || '',
      role_id: defRole,
      password: '',
      manager_pin: '',
      max_discount_override: editingStaff?.max_discount_override != null ? String(editingStaff.max_discount_override) : '',
      is_active: editingStaff ? Boolean(editingStaff.is_active) : true,
    });
  }, [open, editingStaff, roles, isActorOwner, reset]);

  const onSubmit = async (values) => {
    setServerError('');
    if (!isEdit && (!values.password || values.password.length < 8)) {
      setServerError('Initial password must be at least 8 characters long.');
      return;
    }
    try {
      const payload = {
        full_name: values.full_name,
        username: values.username,
        email: values.email || null,
        phone: values.phone || null,
        role_id: values.role_id,
        is_active: values.is_active,
        max_discount_override: values.max_discount_override === '' ? null : Number(values.max_discount_override),
      };
      if (!isEdit) payload.password = values.password;
      if (values.manager_pin) payload.manager_pin = values.manager_pin;
      if (isEdit) await apiClient.put(`/staff/${editingStaff.id}`, payload);
      else await apiClient.post('/staff', payload);
      onSaved?.();
      onClose?.();
    } catch (err) {
      setServerError(err.message || 'Failed to save staff account.');
    }
  };

  return renderStaffFormModal({ open, onClose, isEdit, editingStaff, roles, isActorOwner, serverError, register, handleSubmit, onSubmit, errors, isSubmitting });
}

function renderStaffFormModal({ open, onClose, isEdit, editingStaff, roles, isActorOwner, serverError, register, handleSubmit, onSubmit, errors, isSubmitting }) {
  const roleOptions = roles.filter((r) => isActorOwner || r.role_key !== 'owner').map((r) => ({ value: r.id, label: r.name }));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? `Edit Staff — ${editingStaff.full_name}` : 'Add Staff Account'}
      description="Backend-enforced role assignment and counter credentials."
      size="lg"
      preventClose={isSubmitting}
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-3.5">
        {serverError ? (
          <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">
            {serverError}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input id="st-fullname" label="Full Name" placeholder="e.g., Meera Sharma" required leftIcon={User} error={errors.full_name?.message} {...register('full_name')} />
          <Input id="st-username" label="Username" placeholder="e.g., meera_counter" required disabled={isEdit} leftIcon={User} error={errors.username?.message} {...register('username')} />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input id="st-email" label="Email Address" type="email" placeholder="meera@shop.in" leftIcon={Mail} error={errors.email?.message} {...register('email')} />
          <Input id="st-phone" label="Mobile Phone" placeholder="9876543210" leftIcon={Phone} error={errors.phone?.message} {...register('phone')} />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select id="st-role" label="Assigned Role" required options={roleOptions} error={errors.role_id?.message} {...register('role_id')} />
          <Input id="st-disc" label="Max Discount Cap % (Optional)" type="number" min="0" max="100" step="0.5" placeholder="Uses shop default if blank" {...register('max_discount_override')} />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {!isEdit ? <Input id="st-password" label="Initial Password" type="password" placeholder="Min 8 characters" required leftIcon={Lock} {...register('password')} /> : null}
          <Input
            id="st-pin"
            label={isEdit ? 'New Approval PIN (Blank = keep)' : 'Approval PIN (Optional 4–8 digits)'}
            type="password"
            inputMode="numeric"
            placeholder="e.g., 2580"
            leftIcon={KeyRound}
            error={errors.manager_pin?.message}
            {...register('manager_pin')}
          />
        </div>

        <label className="flex items-center gap-2.5 rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] px-3.5 py-2.5 text-xs font-medium text-[#14181F] cursor-pointer">
          <input type="checkbox" className="h-4 w-4 accent-[#0F6B4E]" {...register('is_active')} />
          <span>Account Active (Uncheck to block counter sign-in and revoke sessions)</span>
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>Cancel</Button>
          <Button type="submit" loading={isSubmitting}>{isEdit ? 'Save Changes' : 'Create Staff Account'}</Button>
        </div>
      </form>
    </Modal>
  );
}

