import React, { useCallback, useEffect, useState } from 'react';
import {
  Save, RefreshCw, Download, Upload, ShieldCheck, AlertTriangle, Cake,
} from 'lucide-react';
import { Card, CardBody, CardHeader, Badge } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Input';
import { ConfirmDialog } from '../../components/ui/Modal';
import { apiRequest, getAuthToken } from '../../lib/api';
import { formatDateTime } from '../../lib/format';

export function WhatsappSettingsTab({ shopForm, setShopForm, onSaveShop, canConfigure, canSend, dispatch, pushToast }) {
  const [waStatus, setWaStatus] = useState(null);
  const [logs, setLogs] = useState([]);
  const [creds, setCreds] = useState({
    whatsapp_enabled: false, phone_number_id: '', waba_id: '', api_version: 'v21.0',
    access_token: '', webhook_verify_token: '', app_secret: '',
  });
  const [savingWa, setSavingWa] = useState(false);

  const loadWa = useCallback(async () => {
    try {
      const [stRes, logRes] = await Promise.all([
        apiRequest('/whatsapp/status'),
        apiRequest('/whatsapp/logs?limit=25'),
      ]);
      setWaStatus(stRes.data);
      setLogs(logRes.data || []);
      const pub = stRes.data?.publicConfig || {};
      setCreds((prev) => ({
        ...prev,
        whatsapp_enabled: Boolean(stRes.data?.enabled),
        phone_number_id: pub.phone_number_id || '',
        waba_id: pub.waba_id || '',
        api_version: pub.api_version || 'v21.0',
      }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'WhatsApp Load Error', message: err.message }));
    }
  }, [dispatch, pushToast]);

  useEffect(() => {
    loadWa();
  }, [loadWa]);

  const saveCredentials = async (e) => {
    e.preventDefault();
    setSavingWa(true);
    try {
      await apiRequest('/settings/whatsapp', { method: 'PUT', body: creds });
      dispatch(pushToast({ type: 'success', title: 'WhatsApp Saved', message: 'Meta Cloud API configuration updated.' }));
      setCreds((p) => ({ ...p, access_token: '', webhook_verify_token: '', app_secret: '' }));
      loadWa();
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Save Failed', message: err.message }));
    } finally {
      setSavingWa(false);
    }
  };

  const retryLog = async (id) => {
    try {
      await apiRequest(`/whatsapp/logs/${id}/retry`, { method: 'POST' });
      dispatch(pushToast({ type: 'success', title: 'Retry Processed', message: 'Delivery log updated.' }));
      loadWa();
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Retry Error', message: err.message }));
    }
  };

  const runTodayBirthdays = async () => {
    try {
      const res = await apiRequest('/customers/birthdays/send-today', { method: 'POST' });
      dispatch(pushToast({ type: 'success', title: 'Birthday Run Complete', message: `Processed ${res.data?.processedCount ?? 0} opted-in customer(s).` }));
      loadWa();
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Birthday Dispatch Failed', message: err.message }));
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Meta WhatsApp Cloud API Status"
          subtitle="Official Graph API integration for GST invoice PDFs and opted-in birthday wishes."
          action={waStatus?.configured ? <Badge variant="success">Configured</Badge> : <Badge variant="warning">Unconfigured — Honest Dry Mode</Badge>}
        />
        <CardBody className="space-y-3 text-xs">
          {!waStatus?.configured ? (
            <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-[#92400E] space-y-1">
              <div className="font-semibold flex items-center gap-1.5"><AlertTriangle className="h-4 w-4" /> Meta Cloud API credentials are not configured yet.</div>
              <ul className="list-disc pl-5 space-y-0.5">{(waStatus?.setupInstructions || []).map((s, i) => <li key={i}>{s}</li>)}</ul>
            </div>
          ) : null}

          {canConfigure ? (
            <form onSubmit={saveCredentials} className="space-y-3 pt-1">
              <label className="inline-flex items-center gap-2 text-sm font-medium text-[#14181F]">
                <input type="checkbox" checked={creds.whatsapp_enabled} onChange={(e) => setCreds({ ...creds, whatsapp_enabled: e.target.checked })} />
                <span>Enable WhatsApp Outbound Delivery</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Input id="wa-phone-id" label="Phone Number ID" value={creds.phone_number_id} onChange={(e) => setCreds({ ...creds, phone_number_id: e.target.value })} />
                <Input id="wa-waba-id" label="WABA ID" value={creds.waba_id} onChange={(e) => setCreds({ ...creds, waba_id: e.target.value })} />
                <Input id="wa-api-ver" label="Graph API Version" value={creds.api_version} onChange={(e) => setCreds({ ...creds, api_version: e.target.value })} />
                <Input id="wa-token" type="password" label="Permanent Access Token" value={creds.access_token} onChange={(e) => setCreds({ ...creds, access_token: e.target.value })} placeholder="Blank keeps existing" />
                <Input id="wa-verify" type="password" label="Webhook Verify Token" value={creds.webhook_verify_token} onChange={(e) => setCreds({ ...creds, webhook_verify_token: e.target.value })} placeholder="Blank keeps existing" />
                <Input id="wa-secret" type="password" label="Meta App Secret" value={creds.app_secret} onChange={(e) => setCreds({ ...creds, app_secret: e.target.value })} placeholder="HMAC check" />
              </div>
              <div className="flex justify-end"><Button type="submit" loading={savingWa} leftIcon={Save}>Save WhatsApp Credentials</Button></div>
            </form>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Optional Customer Birthday Greetings" subtitle="Defaults off. Sends only to active customers with DOB and explicit WhatsApp consent." action={canSend ? <Button size="sm" variant="outline" leftIcon={Cake} onClick={runTodayBirthdays}>Run Today's Wishes</Button> : null} />
        <CardBody className="space-y-3">
          <label className="inline-flex items-center gap-2 text-sm font-medium text-[#14181F]">
            <input type="checkbox" checked={Boolean(shopForm.birthday_automation_enabled)} onChange={(e) => setShopForm({ ...shopForm, birthday_automation_enabled: e.target.checked })} />
            <span>Enable Daily Scheduled Birthday Greetings</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input id="bday-hour" type="number" min="0" max="23" label="Send Hour (IST)" value={shopForm.birthday_send_hour ?? 9} onChange={(e) => setShopForm({ ...shopForm, birthday_send_hour: e.target.value })} />
            <Input id="bday-tpl" label="Template Name" value={shopForm.birthday_template_name || ''} onChange={(e) => setShopForm({ ...shopForm, birthday_template_name: e.target.value })} />
            <Input id="bday-note" label="Greeting Note" value={shopForm.birthday_discount_note || ''} onChange={(e) => setShopForm({ ...shopForm, birthday_discount_note: e.target.value })} />
          </div>
          {canConfigure ? <div className="flex justify-end"><Button size="sm" leftIcon={Save} onClick={onSaveShop}>Save Birthday Settings</Button></div> : null}
        </CardBody>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader title="WhatsApp Delivery & Audit Logs" subtitle="Recent outbound invoices and greetings." />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8F7F4] text-[#525866] border-b border-[#E5E2DC]">
              <tr><th className="px-4 py-2.5">Date</th><th className="px-4 py-2.5">Recipient</th><th className="px-4 py-2.5">Purpose</th><th className="px-4 py-2.5">Status</th><th className="px-4 py-2.5 text-right">Action</th></tr>
            </thead>
            <tbody className="divide-y divide-[#E5E2DC]">
              {logs.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-[#6E7687]">No WhatsApp messages logged yet.</td></tr>
              ) : logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2.5">{formatDateTime(l.created_at)}</td>
                  <td className="px-4 py-2.5"><div className="font-medium text-[#14181F]">{l.recipient_name || 'Customer'}</div><div className="font-mono-num text-[11px] text-[#6E7687]">{l.recipient_phone}</div></td>
                  <td className="px-4 py-2.5 uppercase">{l.purpose}</td>
                  <td className="px-4 py-2.5"><Badge variant={l.status === 'sent' || l.status === 'delivered' ? 'success' : l.status.startsWith('skipped') ? 'warning' : 'danger'}>{l.status}</Badge></td>
                  <td className="px-4 py-2.5 text-right">{canSend && !['sent', 'delivered', 'read'].includes(l.status) ? <Button size="sm" variant="outline" leftIcon={RefreshCw} onClick={() => retryLog(l.id)}>Retry</Button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}


