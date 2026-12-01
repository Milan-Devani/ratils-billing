import React, { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { User, Mail, Phone, Lock, KeyRound } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Card';
import { apiClient, setAuthToken } from '../../lib/api';
import { updateUserSnapshot, forceSignedOut } from '../../store/authSlice';
import { pushToast } from '../../store/uiSlice';
import { formatDateIN } from '../../lib/format';

export function MyAccountModal({ open, onClose }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector((state) => state.auth.user);
  const [tab, setTab] = useState('profile');
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [pin, setPin] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  React.useEffect(() => {
    if (open && user) {
      setFullName(user.full_name || '');
      setEmail(user.email || '');
      setPhone(user.phone || '');
      setPin('');
      setError('');
    }
  }, [open, user]);

  if (!user) return null;

  const canHavePin = Boolean(user.permissions?.pos?.approve_restricted || user.role_key === 'owner');

  const saveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await apiClient.patch('/auth/profile', {
        full_name: fullName,
        email,
        phone,
        ...(pin ? { manager_pin: pin } : {}),
      });
      dispatch(updateUserSnapshot(res.data.data));
      dispatch(pushToast({ type: 'success', title: 'Profile Updated', message: 'Your account details were saved.' }));
      onClose?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiClient.patch('/auth/password', { currentPassword, newPassword });
      setAuthToken('');
      dispatch(forceSignedOut());
      dispatch(pushToast({ type: 'success', title: 'Password Updated', message: 'Sign in again with your new password.' }));
      onClose?.();
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="My Staff Profile & Security" description={`@${user.username} • ${user.role_name}`} size="md" preventClose={saving}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F8F7F4] px-3.5 py-2.5 text-xs text-[#525866]">
          <span>Role: <Badge variant="brand">{user.role_name}</Badge></span>
          <span>Last Sign-In: <strong className="text-[#14181F]">{formatDateIN(user.last_login_at, true)}</strong></span>
        </div>

        <div className="flex gap-2 border-b border-[#E5E2DC] pb-2">
          {[['profile', 'Profile Details'], ['password', 'Change Password']].map(([k, lbl]) => (
            <Button key={k} size="sm" variant={tab === k ? 'primary' : 'ghost'} onClick={() => { setTab(k); setError(''); }}>
              {lbl}
            </Button>
          ))}
        </div>

        {error ? <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3 py-2 text-xs font-medium text-[#B91C1C]">{error}</div> : null}

        {tab === 'profile' ? (
          <form onSubmit={saveProfile} className="space-y-3.5">
            <Input id="my-fullname" label="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} required leftIcon={User} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input id="my-email" label="Email Address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} leftIcon={Mail} placeholder="staff@shop.in" />
              <Input id="my-phone" label="Mobile Phone" value={phone} onChange={(e) => setPhone(e.target.value)} leftIcon={Phone} placeholder="9876543210" />
            </div>
            {canHavePin ? (
              <Input id="my-pin" label="Update Manager Approval PIN (Optional)" type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} leftIcon={KeyRound} placeholder={user.has_manager_pin ? '•••• (Leave blank to keep)' : 'Set 4–8 digit PIN'} />
            ) : null}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
              <Button type="submit" loading={saving}>Save Profile</Button>
            </div>
          </form>
        ) : (
          <form onSubmit={changePassword} className="space-y-3.5">
            <Input id="my-cur-pw" label="Current Password" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required leftIcon={Lock} />
            <Input id="my-new-pw" label="New Password (Min 8 chars)" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required leftIcon={Lock} />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
              <Button type="submit" loading={saving}>Update Password</Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
