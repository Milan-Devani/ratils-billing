import React, { useState } from 'react';
import { Lock, Copy, CheckCircle2 } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { apiClient } from '../../lib/api';

export function ResetStaffPasswordModal({ open, onClose, staffMember = null, onResetDone }) {
  const [newPassword, setNewPassword] = useState('');
  const [generateLink, setGenerateLink] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resetResult, setResetResult] = useState(null);
  const [copied, setCopied] = useState(false);

  React.useEffect(() => {
    if (open) {
      setNewPassword('');
      setGenerateLink(true);
      setError('');
      setResetResult(null);
      setCopied(false);
    }
  }, [open]);

  if (!staffMember) return null;

  const handleReset = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await apiClient.post(`/staff/${staffMember.id}/reset-password`, {
        new_password: newPassword || undefined,
        generate_reset_link: generateLink,
      });
      setResetResult(res.data.data);
      onResetDone?.();
    } catch (err) {
      setError(err.message || 'Password reset failed.');
    } finally {
      setLoading(false);
    }
  };

  const resetUrl = resetResult?.reset_token
    ? `${window.location.origin}/reset-password?token=${encodeURIComponent(resetResult.reset_token)}`
    : '';

  const copyLink = async () => {
    if (!resetUrl) return;
    await navigator.clipboard.writeText(resetUrl);
    setCopied(true);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Reset Password — ${staffMember.full_name}`}
      description={`@${staffMember.username} • Revokes all active sessions immediately`}
      size="md"
      preventClose={loading}
    >
      {resetResult ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-lg border border-[#BBF7D0] bg-[#DCFCE7]/50 p-3.5 text-xs text-[#15803D]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold text-[#14181F]">Credentials Reset & Sessions Revoked</p>
              <p className="mt-0.5 text-[#525866]">Previous devices signed in as @{staffMember.username} have been logged out.</p>
            </div>
          </div>

          {resetUrl ? (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#14181F]">One-Time 30-Minute Reset Link</label>
              <div className="flex gap-2">
                <input readOnly value={resetUrl} className="w-full rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] px-3 py-2 font-mono-num text-xs text-[#14181F]" />
                <Button size="sm" variant="outline" leftIcon={Copy} onClick={copyLink}>
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>
            </div>
          ) : null}

          <div className="flex justify-end">
            <Button onClick={onClose}>Done</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleReset} className="space-y-4">
          {error ? <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3 py-2 text-xs font-medium text-[#B91C1C]">{error}</div> : null}

          <Input
            id="rst-staff-pw"
            label="Temporary Password (Optional if issuing link)"
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Minimum 8 characters"
            leftIcon={Lock}
          />

          <label className="flex items-center gap-2.5 rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] px-3.5 py-2.5 text-xs font-medium text-[#14181F] cursor-pointer">
            <input type="checkbox" checked={generateLink} onChange={(e) => setGenerateLink(e.target.checked)} className="h-4 w-4 accent-[#0F6B4E]" />
            <span>Generate single-use 30-minute self-reset link</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={onClose} disabled={loading}>Cancel</Button>
            <Button type="submit" loading={loading}>Reset Credentials</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
