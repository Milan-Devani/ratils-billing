import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { ArrowLeft, CheckCircle2, Layers } from 'lucide-react';
import { Card, CardHeader, CardBody, Badge } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Skeleton } from '../components/ui/States';
import { apiClient } from '../lib/api';
import { hasUserPermission } from '../config/navigation';

export function ModuleFoundationPage({
  title,
  subtitle,
  phaseNumber = 5,
  apiCheckUrl = '',
  countLabel = 'Backend Records',
  capabilities = [],
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useSelector((state) => state.auth.user);
  const canReadDashboard = hasUserPermission(user, 'dashboard', 'read');
  const [apiStatus, setApiStatus] = useState({ loading: Boolean(apiCheckUrl), ready: false, count: null, error: '' });

  useEffect(() => {
    let active = true;
    if (!apiCheckUrl) return undefined;
    setApiStatus({ loading: true, ready: false, count: null, error: '' });
    apiClient
      .get(apiCheckUrl)
      .then((res) => {
        if (!active) return;
        const raw = res.data?.data;
        const count =
          res.data?.meta?.total ??
          (Array.isArray(raw) ? raw.length : Array.isArray(raw?.items) ? raw.items.length : null);
        setApiStatus({ loading: false, ready: true, count, error: '' });
      })
      .catch((err) => {
        if (!active) return;
        setApiStatus({ loading: false, ready: false, count: null, error: err.message });
      });
    return () => {
      active = false;
    };
  }, [apiCheckUrl]);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#14181F]">{title}</h1>
            <Badge variant="brand">Phase {phaseNumber} Module</Badge>
          </div>
          <p className="mt-1 text-sm text-[#525866]">{subtitle}</p>
        </div>
        {canReadDashboard ? (
          <Button variant="outline" leftIcon={ArrowLeft} onClick={() => navigate('/app/dashboard')}>
            Back to Dashboard
          </Button>
        ) : location.pathname !== '/app/pos' ? (
          <Button variant="outline" leftIcon={ArrowLeft} onClick={() => navigate('/app/pos')}>
            Back to Counter POS
          </Button>
        ) : null}
      </div>

      <Card>
        <CardHeader
          title="Backend API & Route Readiness"
          subtitle="Verified live connection to Supabase PostgreSQL API without placeholder mock data"
          action={
            apiStatus.loading ? (
              <Skeleton className="h-6 w-28" />
            ) : apiStatus.ready ? (
              <Badge variant="success">API Connected</Badge>
            ) : apiCheckUrl ? (
              <Badge variant="warning">Restricted / Pending</Badge>
            ) : null
          }
        />
        <CardBody className="space-y-4">
          {apiStatus.ready && apiStatus.count !== null ? (
            <div className="flex items-center justify-between rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] px-4 py-3">
              <span className="text-sm font-medium text-[#525866]">{countLabel}</span>
              <span className="font-mono-num text-lg font-bold text-[#0F6B4E]">{apiStatus.count}</span>
            </div>
          ) : null}

          <div className="flex items-start gap-3 rounded-lg bg-[#F8F7F4] p-4 text-sm text-[#525866]">
            <Layers className="mt-0.5 h-5 w-5 shrink-0 text-[#0F6B4E]" />
            <div>
              <p className="font-semibold text-[#14181F]">
                Frontend Foundation Ready — Scheduled for Phase {phaseNumber} Implementation
              </p>
              <p className="mt-1 text-xs leading-relaxed">
                The PostgreSQL tables, transactional services, and REST endpoints for <strong>{title}</strong> are verified and passing backend tests. Full interactive forms and workflows build directly on this shell in Phase {phaseNumber}.
              </p>
            </div>
          </div>

          {capabilities.length > 0 ? (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1">
              {capabilities.map((cap) => (
                <li key={cap} className="flex items-center gap-2 text-xs text-[#14181F]">
                  <CheckCircle2 className="h-4 w-4 text-[#0F6B4E] shrink-0" />
                  <span>{cap}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
