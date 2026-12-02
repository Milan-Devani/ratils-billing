import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Save, Store, ReceiptIndianRupee, Shield, MessageSquare, Database, Plus } from 'lucide-react';
import { Card, CardBody, CardHeader, Badge } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Skeleton } from '../../components/ui/States';
import { apiClient, apiRequest } from '../../lib/api';
import { hasUserPermission } from '../../config/navigation';
import { pushToast } from '../../store/uiSlice';
import { restoreSession } from '../../store/authSlice';
import { WhatsappSettingsTab, BackupsSettingsTab } from './WhatsappAndBackupsTabs';

export function SettingsPage() {
  const dispatch = useDispatch();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useSelector((state) => state.auth.user);
  const isOwner = user?.role_key === 'owner';
  const canWrite = hasUserPermission(user, 'settings', 'write');
  const canReadWa = hasUserPermission(user, 'whatsapp', 'read') || isOwner;
  const canConfigWa = hasUserPermission(user, 'whatsapp', 'configure') || isOwner;
  const canSendWa = hasUserPermission(user, 'whatsapp', 'send') || isOwner;

  const activeTab = searchParams.get('tab') || 'profile';
  const [form, setForm] = useState(null);
  const [lookups, setLookups] = useState({ taxSlabs: [], paymentMethods: [], indianStates: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [newTaxName, setNewTaxName] = useState('');
  const [newTaxRate, setNewTaxRate] = useState('');
  const [newPayName, setNewPayName] = useState('');
  const [newPayType, setNewPayType] = useState('other');

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const [setRes, lookRes] = await Promise.all([
        apiRequest('/settings'),
        apiRequest('/settings/lookups'),
      ]);
      setForm(setRes.data || {});
      setLookups(lookRes.data || { taxSlabs: [], paymentMethods: [], indianStates: [] });
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Settings Load Error', message: err.message }));
    } finally {
      setLoading(false);
    }
  }, [dispatch]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSaveShop = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest('/settings', { method: 'PUT', body: form });
      setForm(res.data);
      dispatch(restoreSession());
      dispatch(pushToast({ type: 'success', title: 'Settings Saved', message: 'Shop configuration updated.' }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Save Failed', message: err.message }));
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await apiClient.post('/uploads', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setForm((prev) => ({ ...prev, logo_url: res.data?.data?.url || '' }));
      dispatch(pushToast({ type: 'success', title: 'Logo Uploaded', message: 'Click Save Settings to publish.' }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Upload Error', message: err.message }));
    }
  };

  const addTaxSlab = async (e) => {
    e.preventDefault();
    if (!newTaxName.trim()) return;
    try {
      await apiRequest('/settings/tax-slabs', { method: 'POST', body: { name: newTaxName, rate: Number(newTaxRate) } });
      setNewTaxName('');
      setNewTaxRate('');
      loadSettings();
      dispatch(pushToast({ type: 'success', title: 'Tax Slab Saved', message: newTaxName }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Error', message: err.message }));
    }
  };

  const addPaymentMethod = async (e) => {
    e.preventDefault();
    if (!newPayName.trim()) return;
    try {
      await apiRequest('/settings/payment-methods', { method: 'POST', body: { name: newPayName, method_type: newPayType } });
      setNewPayName('');
      loadSettings();
      dispatch(pushToast({ type: 'success', title: 'Payment Mode Saved', message: newPayName }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Error', message: err.message }));
    }
  };

  if (loading || !form) return <Skeleton className="h-80 w-full" />;

  const tabs = [
    { key: 'profile', label: 'Shop Profile', icon: Store },
    { key: 'tax-billing', label: 'GST & Billing', icon: ReceiptIndianRupee },
    { key: 'pos-rules', label: 'POS Guardrails', icon: Shield },
    ...(canReadWa ? [{ key: 'whatsapp', label: 'WhatsApp & Birthdays', icon: MessageSquare }] : []),
    ...(isOwner ? [{ key: 'backups', label: 'Backups & Restore', icon: Database }] : []),
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-[#14181F]">Shop Settings & Administration</h1>
        <p className="mt-0.5 text-xs sm:text-sm text-[#525866]">
          Configure shop branding, GSTIN, invoice templates, counter discount guardrails, WhatsApp Cloud API, and backups.
        </p>
      </div>

      <div className="flex gap-1.5 overflow-x-auto border-b border-[#E5E2DC] pb-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setSearchParams({ tab: t.key })}
              className={`inline-flex shrink-0 min-h-10 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold cursor-pointer ${activeTab === t.key ? 'bg-[#0F6B4E] text-white' : 'bg-white text-[#525866] border border-[#E5E2DC] hover:bg-[#F8F7F4]'}`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'profile' ? (
        <Card>
          <CardHeader title="Shop Identity & Contact Details" subtitle="Printed on A4 GST Tax Invoices, 80mm thermal receipts, and public landing header." />
          <CardBody>
            <form onSubmit={handleSaveShop} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input id="set-shop-name" required label="Shop Display Name" disabled={!canWrite} value={form.shop_name || ''} onChange={(e) => setForm({ ...form, shop_name: e.target.value })} />
                <Input id="set-legal-name" label="Legal / Firm Name" disabled={!canWrite} value={form.legal_name || ''} onChange={(e) => setForm({ ...form, legal_name: e.target.value })} />
                <Input id="set-tagline" label="Shop Tagline" disabled={!canWrite} value={form.tagline || ''} onChange={(e) => setForm({ ...form, tagline: e.target.value })} />
                <Input id="set-phone" label="Primary Phone" disabled={!canWrite} value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                <Input id="set-email" type="email" label="Shop Email" disabled={!canWrite} value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                <Input id="set-addr1" label="Address Line 1" disabled={!canWrite} value={form.address_line1 || ''} onChange={(e) => setForm({ ...form, address_line1: e.target.value })} />
                <Input id="set-city" label="City" disabled={!canWrite} value={form.city || ''} onChange={(e) => setForm({ ...form, city: e.target.value })} />
                <Select id="set-state" label="State (Place of Origin)" disabled={!canWrite} value={form.state || ''} onChange={(e) => setForm({ ...form, state: e.target.value })}>
                  {(lookups.indianStates || []).map((st) => <option key={st.code} value={st.name}>{st.name} ({st.code})</option>)}
                </Select>
                <Input id="set-pincode" label="Pincode" disabled={!canWrite} value={form.pincode || ''} onChange={(e) => setForm({ ...form, pincode: e.target.value })} />
                <div>
                  <label htmlFor="set-logo-file" className="block text-sm font-medium text-[#14181F] mb-1.5">Shop Logo</label>
                  <input id="set-logo-file" type="file" accept="image/*" disabled={!canWrite} onChange={handleLogoUpload} className="block w-full text-xs text-[#525866]" />
                </div>
              </div>
              {canWrite ? <div className="flex justify-end"><Button type="submit" loading={saving} leftIcon={Save}>Save Shop Profile</Button></div> : null}
            </form>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

