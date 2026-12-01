import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, Mail, KeyRound, CheckCircle2, ArrowRight } from 'lucide-react';
import { BrandMark } from '../components/layout/BrandMark';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { apiClient } from '../lib/api';

const forgotSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your registered email, username, or mobile number'),
  owner_pin: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\d{4,8}$/.test(v), 'Owner PIN must be 4 to 8 digits'),
});

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [serverError, setServerError] = useState('');
  const [result, setResult] = useState(null);
  const [useOwnerPin, setUseOwnerPin] = useState(false);

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(forgotSchema),
    defaultValues: { identifier: '', owner_pin: '' },
  });

  const onSubmit = async (values) => {
    setServerError('');
    setResult(null);
    try {
      const res = await apiClient.post('/auth/forgot-password', {
        identifier: values.identifier,
        owner_pin: useOwnerPin ? values.owner_pin : '',
      });
      setResult(res.data?.data || { accepted: true });
    } catch (err) {
      setServerError(err.message || 'Unable to process password recovery request.');
    }
  };

  return (
    <div className="flex min-h-[100dvh] flex-col justify-between bg-[#F8F7F4] px-4 py-8 sm:px-6">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <Link to="/login" className="inline-flex items-center gap-2 text-sm font-medium text-[#525866] hover:text-[#14181F]">
          <ArrowLeft className="h-4 w-4" /><span>Back to Sign In</span>
        </Link>
      </div>

      <div className="mx-auto my-8 w-full max-w-md">
        <div className="mb-6 text-center">
          <BrandMark className="justify-center" subtitle="Account Recovery" />
          <h1 className="mt-4 font-display text-2xl font-bold text-[#14181F]">Forgot your password?</h1>
          <p className="mt-1 text-sm text-[#525866]">
            Request a single-use 30-minute reset token or ask the Shop Owner to reset your password.
          </p>
        </div>

        <Card className="p-6 sm:p-7">
          {serverError ? (
            <div role="alert" className="mb-4 rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">
              {serverError}
            </div>
          ) : null}

          {result ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-lg border border-[#BBF7D0] bg-[#DCFCE7]/50 p-4 text-xs text-[#15803D]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold text-sm text-[#14181F]">Recovery Request Recorded</p>
                  <p className="mt-1 text-[#525866]">
                    {result.reset_token
                      ? 'Your single-use 30-minute reset token is ready. Proceed to set a new password now.'
                      : 'If an active account matches your entry, reset instructions have been prepared.'}
                  </p>
                </div>
              </div>

              {result.reset_token ? (
                <Button size="lg" rightIcon={ArrowRight} className="w-full" onClick={() => navigate(`/reset-password?token=${encodeURIComponent(result.reset_token)}`)}>
                  Continue to Reset Password
                </Button>
              ) : (
                <Link to="/reset-password" className="block">
                  <Button variant="outline" size="md" className="w-full">Enter Reset Token Manually</Button>
                </Link>
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
              <Input
                id="forgot-identifier"
                label="Email, Username, or Mobile"
                placeholder="e.g., owner@shop.local or cashier1"
                required
                leftIcon={Mail}
                error={errors.identifier?.message}
                {...register('identifier')}
              />

              <div className="rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] p-3">
                <label className="flex items-center gap-2 text-xs font-medium text-[#14181F] cursor-pointer">
                  <input type="checkbox" checked={useOwnerPin} onChange={(e) => setUseOwnerPin(e.target.checked)} className="h-4 w-4 accent-[#0F6B4E]" />
                  <span>Verify with Shop Owner PIN (offline counter recovery)</span>
                </label>
                {useOwnerPin ? (
                  <div className="mt-3">
                    <Input id="forgot-owner-pin" label="Shop Owner PIN" type="password" inputMode="numeric" placeholder="4 to 8 digit PIN" leftIcon={KeyRound} error={errors.owner_pin?.message} {...register('owner_pin')} />
                  </div>
                ) : null}
              </div>

              <Button type="submit" size="lg" loading={isSubmitting} className="w-full">Request Password Reset</Button>
            </form>
          )}
        </Card>
      </div>

      <footer className="text-center text-xs text-[#6E7687]">VyaparDesk Retail Management System • Single-Shop Security</footer>
    </div>
  );
}
