import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Users, ShieldCheck, UserCheck, Laptop, Plus, RefreshCw } from 'lucide-react';
import { StatCard } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { apiClient } from '../../lib/api';
import { hasUserPermission } from '../../config/navigation';
import { pushToast } from '../../store/uiSlice';
import { restoreSession } from '../../store/authSlice';
import { cn } from '../../lib/format';
import { StaffDirectoryTab } from './StaffDirectoryTab';
import { StaffFormModal } from './StaffFormModal';
import { StaffDetailDrawer } from './StaffDetailDrawer';
import { ResetStaffPasswordModal } from './ResetStaffPasswordModal';
import { RolesPermissionsTab } from './RolesPermissionsTab';
import { SecurityAuditTab } from './SecurityAuditTab';

export function StaffPage() {
  const dispatch = useDispatch();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentUser = useSelector((state) => state.auth.user);
  const isOwner = currentUser?.role_key === 'owner';
  const canWriteStaff = hasUserPermission(currentUser, 'staff', 'write');

  const activeTab = searchParams.get('tab') || 'staff';
  const [staff, setStaff] = useState([]);
  const [roles, setRoles] = useState([]);
  const [schema, setSchema] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState(null);
  const [detailId, setDetailId] = useState('');
  const [resetTarget, setResetTarget] = useState(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [staffRes, rolesRes, schemaRes] = await Promise.all([
        apiClient.get('/staff', { params: { search: search || undefined, role_id: roleFilter || undefined, status: statusFilter } }),
        apiClient.get('/roles'),
        apiClient.get('/roles/schema'),
      ]);
      setStaff(staffRes.data?.data || []);
      setRoles(rolesRes.data?.data || []);
      setSchema(schemaRes.data?.data || []);
    } catch (err) {
      setError(err.message || 'Could not load staff and role records.');
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, statusFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (searchParams.get('action') === 'new-staff' && canWriteStaff && roles.length > 0) {
      setEditingStaff(null);
      setFormOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('action');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, canWriteStaff, roles.length, setSearchParams]);

  const handleToggleStatus = async (member, nextActive) => {
    try {
      await apiClient.patch(`/staff/${member.id}/status`, { is_active: nextActive });
      dispatch(pushToast({ type: 'success', title: nextActive ? 'Account Activated' : 'Account Deactivated', message: `${member.full_name} updated.` }));
      await loadAll();
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Action Blocked', message: err.message }));
    }
  };

  return renderStaffWorkspace({
    activeTab, setSearchParams, staff, roles, schema, loading, error, loadAll,
    search, setSearch, roleFilter, setRoleFilter, statusFilter, setStatusFilter,
    currentUser, isOwner, canWriteStaff, formOpen, setFormOpen, editingStaff, setEditingStaff,
    detailId, setDetailId, resetTarget, setResetTarget, handleToggleStatus, dispatch, restoreSession,
  });
}

function renderStaffWorkspace({
  activeTab, setSearchParams, staff, roles, schema, loading, error, loadAll,
  search, setSearch, roleFilter, setRoleFilter, statusFilter, setStatusFilter,
  currentUser, isOwner, canWriteStaff, formOpen, setFormOpen, editingStaff, setEditingStaff,
  detailId, setDetailId, resetTarget, setResetTarget, handleToggleStatus, dispatch, restoreSession,
}) {
  const activeCount = staff.filter((s) => s.is_active).length;
  const totalOnline = staff.reduce((acc, s) => acc + (Number(s.active_sessions_count) || 0), 0);

  const tabs = [
    { key: 'staff', label: 'Staff Accounts' },
    { key: 'roles', label: 'Roles & Permissions' },
    { key: 'audit', label: 'Security Audit Trail' },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#14181F]">Staff, Roles & Access Control</h1>
          <p className="mt-0.5 text-xs sm:text-sm text-[#525866]">
            Manage counter staff accounts, password resets, 14-category role permissions, and security audit logs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="md" leftIcon={RefreshCw} loading={loading} onClick={loadAll}>
            Refresh
          </Button>
          {canWriteStaff ? (
            <Button
              size="md"
              leftIcon={Plus}
              onClick={() => {
                setEditingStaff(null);
                setFormOpen(true);
              }}
            >
              Add Staff Member
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total Staff Accounts" value={String(staff.length)} subtext="Registered shop users" icon={Users} />
        <StatCard label="Active Staff" value={String(activeCount)} subtext={`${staff.length - activeCount} deactivated`} icon={UserCheck} accent="emerald" />
        <StatCard label="Configured Roles" value={String(roles.length)} subtext="4 default + custom roles" icon={ShieldCheck} accent="blue" />
        <StatCard label="Active Sessions" value={String(totalOnline)} subtext="Signed-in counter devices" icon={Laptop} accent="amber" />
      </div>

      <div className="flex flex-wrap gap-2 border-b border-[#E5E2DC] pb-2" role="tablist" aria-label="Staff management sections">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={activeTab === t.key}
            onClick={() => setSearchParams({ tab: t.key })}
            className={cn(
              'min-h-11 rounded-lg px-4 py-2 text-sm font-medium transition-colors cursor-pointer',
              activeTab === t.key ? 'bg-[#0F6B4E] text-white' : 'bg-white border border-[#E5E2DC] text-[#525866] hover:bg-[#F2EFE9] hover:text-[#14181F]'
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'staff' ? (
        <StaffDirectoryTab
          staff={staff}
          roles={roles}
          loading={loading}
          error={error}
          onRetry={loadAll}
          search={search}
          onSearchChange={setSearch}
          roleFilter={roleFilter}
          onRoleFilterChange={setRoleFilter}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          currentUserId={currentUser?.id}
          isActorOwner={isOwner}
          canWrite={canWriteStaff}
          onAddStaff={() => { setEditingStaff(null); setFormOpen(true); }}
          onViewStaff={(id) => setDetailId(id)}
          onEditStaff={(row) => { setEditingStaff(row); setFormOpen(true); }}
          onResetPassword={(row) => setResetTarget(row)}
          onToggleStatus={handleToggleStatus}
        />
      ) : activeTab === 'roles' ? (
        <RolesPermissionsTab
          roles={roles}
          schema={schema}
          isOwner={isOwner}
          onRolesChanged={async () => {
            await loadAll();
            dispatch(restoreSession());
          }}
          notify={(t) => dispatch(pushToast(t))}
        />
      ) : (
        <SecurityAuditTab />
      )}

      <StaffFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editingStaff={editingStaff}
        roles={roles}
        isActorOwner={isOwner}
        onSaved={async () => {
          dispatch(pushToast({ type: 'success', title: editingStaff ? 'Staff Updated' : 'Staff Created', message: 'Changes saved to shop database.' }));
          await loadAll();
        }}
      />

      <StaffDetailDrawer
        staffId={detailId}
        open={Boolean(detailId)}
        onClose={() => setDetailId('')}
        canWrite={canWriteStaff}
        onEdit={(det) => {
          setDetailId('');
          setEditingStaff(det);
          setFormOpen(true);
        }}
        onResetPassword={(det) => {
          setDetailId('');
          setResetTarget(det);
        }}
      />

      <ResetStaffPasswordModal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        staffMember={resetTarget}
        onResetDone={loadAll}
      />
    </div>
  );
}

