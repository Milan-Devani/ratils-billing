import React, { useEffect, useState } from 'react';
import { Edit3, KeyRound, ShieldCheck, Clock, Laptop } from 'lucide-react';
import { Drawer } from '../../components/ui/Modal';
import { Badge, Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Skeleton, ErrorState } from '../../components/ui/States';
import { apiClient } from '../../lib/api';
import { formatDateIN } from '../../lib/format';

export function StaffDetailDrawer({ staffId, open, onClose, canWrite = false, onEdit, onResetPassword }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !staffId) return undefined;
    let active = true;
    setLoading(true);
    setError('');
    apiClient
      .get(`/staff/${staffId}`)
      .then((res) => { if (active) setDetail(res.data.data); })
      .catch((err) => { if (active) setError(err.message || 'Could not load staff details.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, staffId]);

  return renderStaffDetailDrawer({ open, onClose, detail, loading, error, canWrite, onEdit, onResetPassword });
}

function renderStaffDetailDrawer({ open, onClose, detail, loading, error, canWrite, onEdit, onResetPassword }) {
  const enabledModules = detail?.effective_permissions
    ? Object.entries(detail.effective_permissions).filter(([, acts]) => acts && Object.values(acts).some(Boolean)).map(([m]) => m)
    : [];

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={detail?.full_name || 'Staff Profile'}
      subtitle={detail ? `@${detail.username} • ${detail.role_name}` : ''}
      footer={
        canWrite && detail ? (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" leftIcon={Edit3} className="flex-1" onClick={() => onEdit?.(detail)}>Edit Details</Button>
            <Button variant="secondary" size="sm" leftIcon={KeyRound} className="flex-1" onClick={() => onResetPassword?.(detail)}>Reset Password</Button>
          </div>
        ) : null
      }
    >
      {loading ? (
        <div className="space-y-3"><Skeleton className="h-28 w-full" /><Skeleton className="h-36 w-full" /></div>
      ) : error ? (
        <ErrorState message={error} />
      ) : detail ? (
        <div className="space-y-4">
          <Card className="p-4 bg-[#F8F7F4]/70 space-y-2 text-xs">
            <div className="flex items-center justify-between"><span className="text-[#525866]">Status</span><Badge variant={detail.is_active ? 'success' : 'danger'}>{detail.is_active ? 'Active' : 'Deactivated'}</Badge></div>
            <div className="flex items-center justify-between"><span className="text-[#525866]">Role</span><Badge variant="brand">{detail.role_name}</Badge></div>
            <div className="flex items-center justify-between"><span className="text-[#525866]">Email / Mobile</span><span className="font-medium text-[#14181F]">{detail.email || '—'} / {detail.phone || '—'}</span></div>
            <div className="flex items-center justify-between"><span className="text-[#525866]">Created</span><span className="font-mono-num text-[#14181F]">{formatDateIN(detail.created_at, true)}</span></div>
            <div className="flex items-center justify-between"><span className="text-[#525866]">Last Login</span><span className="font-mono-num text-[#14181F]">{detail.last_login_at ? formatDateIN(detail.last_login_at, true) : 'Never signed in'}</span></div>
            <div className="flex items-center justify-between"><span className="text-[#525866]">Manager PIN</span><span className="font-medium text-[#14181F]">{detail.has_manager_pin ? 'Configured' : 'Not set'}</span></div>
          </Card>

          <div>
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#525866]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#0F6B4E]" /><span>Authorized Modules ({enabledModules.length})</span>
            </h4>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {enabledModules.map((m) => <Badge key={m} variant="neutral" className="uppercase">{m}</Badge>)}
            </div>
          </div>

          <div>
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#525866]">
              <Laptop className="h-3.5 w-3.5 text-[#0F6B4E]" /><span>Active Sessions ({detail.active_sessions?.length || 0})</span>
            </h4>
            <div className="mt-2 space-y-1.5">
              {(detail.active_sessions || []).length === 0 ? <p className="text-xs text-[#6E7687]">No active sessions.</p> : detail.active_sessions.map((s) => (
                <div key={s.id} className="rounded-lg border border-[#E5E2DC] p-2.5 text-xs">
                  <div className="font-mono-num text-[#14181F]">{s.ip_address || 'Counter'} • {formatDateIN(s.created_at, true)}</div>
                  <div className="truncate text-[11px] text-[#6E7687]">{s.user_agent || 'Browser session'}</div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#525866]">
              <Clock className="h-3.5 w-3.5 text-[#0F6B4E]" /><span>Recent Audit Activity</span>
            </h4>
            <div className="mt-2 divide-y divide-[#E5E2DC] rounded-lg border border-[#E5E2DC]">
              {(detail.recent_activity || []).length === 0 ? <p className="p-3 text-xs text-[#6E7687]">No recorded events yet.</p> : detail.recent_activity.slice(0, 8).map((ev) => (
                <div key={ev.id} className="p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2"><Badge variant="neutral">{ev.action}</Badge><span className="font-mono-num text-[11px] text-[#6E7687]">{formatDateIN(ev.created_at, true)}</span></div>
                  <p className="mt-1 text-[#14181F]">{ev.summary}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </Drawer>
  );
}

