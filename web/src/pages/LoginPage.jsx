import React, { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, Lock, User, ArrowLeft, ShieldCheck } from 'lucide-react';
import { BrandMark } from '../components/layout/BrandMark';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { loginUserThunk, clearLoginError } from '../store/authSlice';
import { getDefaultAppRoute } from '../config/navigation';

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Enter your username, email, or phone number'),
  password: z.string().min(1, 'Enter your password'),
});

export function LoginPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { status, user, loginLoading, loginError } = useSelector((state) => state.auth);
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { username: '', password: '' },
  });

  if (status === 'authenticated' && user) {
    const dest = location.state?.from || getDefaultAppRoute(user);
    return <Navigate to={dest} replace />;
  }

  const onSubmit = async (values) => {
    dispatch(clearLoginError());
    const action = await dispatch(loginUserThunk(values));
    if (loginUserThunk.fulfilled.match(action)) {
      const target = location.state?.from || getDefaultAppRoute(action.payload.user);
      navigate(target, { replace: true });
    }
  };

  return (
    <div className="flex min-h-[100dvh] flex-col justify-between bg-[#F8F7F4] px-4 py-8 sm:px-6">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-medium text-[#525866] hover:text-[#14181F]">
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Homepage</span>
        </Link>
      </div>

      <div className="mx-auto my-8 w-full max-w-md">
        <div className="mb-6 text-center">
          <BrandMark className="justify-center" subtitle="Shop Counter & Inventory Sign-In" />
          <h1 className="mt-4 font-display text-2xl font-bold text-[#14181F]">Sign in to your shop</h1>
          <p className="mt-1 text-sm text-[#525866]">
            Use your Owner, Manager, or Sales Staff credentials.
          </p>
        </div>

        <Card className="p-6 sm:p-7">
          {loginError ? (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]"
            >
              {loginError}
            </div>
          ) : null}

          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            <Input
              id="login-username"
              label="Email, Username, or Mobile"
              placeholder="e.g., owner@shop.local or owner"
              autoComplete="username"
              required
              leftIcon={User}
              error={errors.username?.message}
              {...register('username')}
            />

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="login-password" className="block text-sm font-medium text-[#14181F]">
                  Password<span className="ml-0.5 text-[#B91C1C]">*</span>
                </label>
                <Link
                  to="/forgot-password"
                  className="text-xs font-medium text-[#0F6B4E] hover:text-[#0B533C] hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <Input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                placeholder="Enter your password"
                autoComplete="current-password"
                leftIcon={Lock}
                error={errors.password?.message}
                rightElement={
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="flex h-8 w-8 items-center justify-center rounded text-[#6E7687] hover:bg-[#F2EFE9] hover:text-[#14181F] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                }
                {...register('password')}
              />
            </div>

            <Button type="submit" size="lg" loading={loginLoading} className="w-full mt-2">
              Open Counter Session
            </Button>
          </form>

          <div className="mt-5 flex items-start gap-2.5 rounded-lg bg-[#F8F7F4] p-3 text-xs text-[#525866]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0F6B4E]" />
            <span>
              Protected by per-shop session isolation and role-based permissions. Purchase costs and profits are hidden from counter sales staff.
            </span>
          </div>
        </Card>
      </div>

      <footer className="text-center text-xs text-[#6E7687]">
        VyaparDesk Retail Management System • Dedicated Single-Shop Installation
      </footer>
    </div>
  );
}
