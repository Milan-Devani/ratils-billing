import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, KeyRound, Lock, Eye, EyeOff } from 'lucide-react';
import { BrandMark } from '../components/layout/BrandMark';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { apiClient, setAuthToken } from '../lib/api';
import { forceSignedOut } from '../store/authSlice';
import { pushToast } from '../store/uiSlice';

const resetSchema = z
  .object({
    token: z.string().trim().min(24, 'Paste a valid password reset token'),
    new_password: z.string().min(8, 'New password must be at least 8 characters'),
    confirm_password: z.string().min(8, 'Confirm your new password'),
  })
  .refine((v) => v.new_password === v.confirm_password, {
    path: ['confirm_password'],
    message: 'Passwords do not match',
  });

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const [serverError, setServerError] = useState('');
  const [showPw, setShowPw] = useState(false);

  const initialToken = searchParams.get('token') || '';

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(resetSchema),
    defaultValues: { token: initialToken, new_password: '', confirm_password: '' },
  });

  const onSubmit = async (values) => {
    setServerError('');
    try {
      await apiClient.post('/auth/reset-password', {
        token: values.token,
        new_password: values.new_password,
      });
      setAuthToken('');
      dispatch(forceSignedOut());
      dispatch(
        pushToast({
          type: 'success',
          title: 'Password Reset Complete',
          message: 'Sign in with your new password.',
        })
      );
      navigate('/login', { replace: true });
    } catch (err) {
      setServerError(err.message || 'Invalid or expired reset token.');
    }
  };

  return (
    <div className="flex min-h-[100dvh] flex-col justify-between bg-[#F8F7F4] px-4 py-8 sm:px-6">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <Link to="/login" className="inline-flex items-center gap-2 text-sm font-medium text-[#525866] hover:text-[#14181F]">
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Sign In</span>
        </Link>
      </div>

      <div className="mx-auto my-8 w-full max-w-md">
        <div className="mb-6 text-center">
          <BrandMark className="justify-center" subtitle="Set New Password" />
          <h1 className="mt-4 font-display text-2xl font-bold text-[#14181F]">Create a new password</h1>
          <p className="mt-1 text-sm text-[#525866]">
            Resetting your password immediately signs out all previous active sessions.
          </p>
        </div>

        <Card className="p-6 sm:p-7">
          {serverError ? (
            <div role="alert" className="mb-4 rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">
              {serverError}
            </div>
          ) : null}

          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            <Input
              id="reset-token"
              label="Single-Use Reset Token"
              placeholder="Paste reset token"
              required
              leftIcon={KeyRound}
              error={errors.token?.message}
              {...register('token')}
            />

            <Input
              id="reset-new-password"
              label="New Password"
              type={showPw ? 'text' : 'password'}
              placeholder="Minimum 8 characters"
              autoComplete="new-password"
              required
              leftIcon={Lock}
              error={errors.new_password?.message}
              rightElement={
                <button
                  type="button"
                  onClick={() => setShowPw((p) => !p)}
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                  className="flex h-8 w-8 items-center justify-center rounded text-[#6E7687] hover:bg-[#F2EFE9] cursor-pointer"
                >
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              }
              {...register('new_password')}
            />

            <Input
              id="reset-confirm-password"
              label="Confirm New Password"
              type={showPw ? 'text' : 'password'}
              placeholder="Re-enter new password"
              autoComplete="new-password"
              required
              leftIcon={Lock}
              error={errors.confirm_password?.message}
              {...register('confirm_password')}
            />

            <Button type="submit" size="lg" loading={isSubmitting} className="w-full">
              Save New Password
            </Button>
          </form>
        </Card>
      </div>

      <footer className="text-center text-xs text-[#6E7687]">
        VyaparDesk Retail Management System • Single-Use Token Protection
      </footer>
    </div>
  );
}
