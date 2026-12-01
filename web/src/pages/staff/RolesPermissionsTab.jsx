import React, { useEffect, useState } from 'react';
import { Lock, Plus, Save, Shield, Trash2 } from 'lucide-react';
import { Card, CardHeader, CardBody, Badge } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Modal, ConfirmDialog } from '../../components/ui/Modal';
import { apiClient } from '../../lib/api';
import { cn } from '../../lib/format';

export function RolesPermissionsTab({ roles = [], schema = [], isOwner = false, onRolesChanged, notify }) {
  const [selectedRoleId, setSelectedRoleId] = useState(roles[0]?.id || '');
  const [draftPerms, setDraftPerms] = useState({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);

  const selectedRole = roles.find((r) => r.id === selectedRoleId) || roles[0] || null;

  useEffect(() => {
    if (selectedRole) {
      setSelectedRoleId(selectedRole.id);
      setDraftPerms(JSON.parse(JSON.stringify(selectedRole.permissions || {})));
      setDirty(false);
    }
  }, [selectedRole?.id, roles]);

  const toggleGrant = (mod, act) => {
    if (!isOwner || selectedRole?.role_key === 'owner') return;
    setDraftPerms((prev) => ({
      ...prev,
      [mod]: { ...(prev[mod] || {}), [act]: !prev?.[mod]?.[act] },
    }));
    setDirty(true);
  };

  const toggleCategoryAll = (grants, nextVal) => {
    if (!isOwner || selectedRole?.role_key === 'owner') return;
    setDraftPerms((prev) => {
      const next = { ...prev };
      for (const g of grants) {
        next[g.module] = { ...(next[g.module] || {}), [g.action]: nextVal };
      }
      return next;
    });
    setDirty(true);
  };

  const savePermissions = async () => {
    if (!selectedRole) return;
    setSaving(true);
    try {
      await apiClient.put(`/roles/${selectedRole.id}`, { permissions: draftPerms });
      setDirty(false);
      notify?.({ type: 'success', title: 'Permissions Saved', message: `Updated permissions for ${selectedRole.name}.` });
      await onRolesChanged?.();
    } catch (err) {
      notify?.({ type: 'error', title: 'Save Failed', message: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateRole = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiClient.post('/roles', { name: newRoleName, description: newRoleDesc, permissions: {} });
      setCreateOpen(false);
      setNewRoleName('');
      setNewRoleDesc('');
      await onRolesChanged?.();
      setSelectedRoleId(res.data.data.id);
      notify?.({ type: 'success', title: 'Role Created', message: `Configure permissions for ${res.data.data.name}.` });
    } catch (err) {
      notify?.({ type: 'error', title: 'Could Not Create Role', message: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRole = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await apiClient.delete(`/roles/${deleteTarget.id}`);
      setDeleteTarget(null);
      await onRolesChanged?.();
      setSelectedRoleId(roles[0]?.id || '');
      notify?.({ type: 'info', title: 'Role Deleted', message: 'Custom role removed.' });
    } catch (err) {
      notify?.({ type: 'error', title: 'Cannot Delete Role', message: err.message });
    } finally {
      setSaving(false);
    }
  };

  return renderRolesMatrix({
    roles, schema, isOwner, selectedRole, setSelectedRoleId, draftPerms, dirty, saving,
    toggleGrant, toggleCategoryAll, savePermissions, createOpen, setCreateOpen,
    newRoleName, setNewRoleName, newRoleDesc, setNewRoleDesc, handleCreateRole,
    deleteTarget, setDeleteTarget, handleDeleteRole,
  });
}

function renderRolesMatrix({
  roles, schema, isOwner, selectedRole, setSelectedRoleId, draftPerms, dirty, saving,
  toggleGrant, toggleCategoryAll, savePermissions, createOpen, setCreateOpen,
  newRoleName, setNewRoleName, newRoleDesc, setNewRoleDesc, handleCreateRole,
  deleteTarget, setDeleteTarget, handleDeleteRole,
}) {
  const isOwnerRole = selectedRole?.role_key === 'owner';
  const editable = isOwner && selectedRole && !isOwnerRole;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="lg:col-span-4 space-y-3">
        <Card>
          <CardHeader
            title="Shop Roles"
            subtitle="Select a role to view or configure permissions"
            action={isOwner ? <Button size="sm" leftIcon={Plus} onClick={() => setCreateOpen(true)}>New Role</Button> : null}
          />
          <CardBody className="space-y-2 p-3">
            {roles.map((r) => {
              const active = r.id === selectedRole?.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRoleId(r.id)}
                  className={cn(
                    'w-full rounded-lg border p-3 text-left transition-colors cursor-pointer',
                    active ? 'border-[#0F6B4E] bg-[#E6F4EE]/60' : 'border-[#E5E2DC] bg-white hover:bg-[#F8F7F4]'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold text-[#14181F]">{r.name}</span>
                    <Badge variant={r.is_system ? 'neutral' : 'brand'}>{r.is_system ? 'Default' : 'Custom'}</Badge>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-[#525866]">{r.description || 'Custom shop role'}</p>
                  <div className="mt-2 text-[11px] font-mono-num text-[#525866]">
                    {r.active_staff_count ?? 0} active / {r.staff_count ?? 0} assigned
                  </div>
                </button>
              );
            })}
          </CardBody>
        </Card>
      </div>

      {renderRolePermissionCards({
        selectedRole, isOwner, isOwnerRole, editable, schema, draftPerms, dirty, saving,
        toggleGrant, toggleCategoryAll, savePermissions, setDeleteTarget,
        createOpen, setCreateOpen, newRoleName, setNewRoleName, newRoleDesc, setNewRoleDesc, handleCreateRole,
        deleteTarget, handleDeleteRole,
      })}
    </div>
  );
}


function renderRolePermissionCards({
  selectedRole, isOwner, isOwnerRole, editable, schema, draftPerms, dirty, saving,
  toggleGrant, toggleCategoryAll, savePermissions, setDeleteTarget,
  createOpen, setCreateOpen, newRoleName, setNewRoleName, newRoleDesc, setNewRoleDesc, handleCreateRole,
  deleteTarget, handleDeleteRole,
}) {
  return (
    <>
      <div className="lg:col-span-8">
        {selectedRole ? (
          <Card>
            <CardHeader
              title={`${selectedRole.name} — Permission Matrix`}
              subtitle={selectedRole.description || 'Toggle capabilities across all 14 retail permission categories.'}
              action={
                <div className="flex items-center gap-2">
                  {isOwner && !selectedRole.is_system ? (
                    <Button size="sm" variant="danger" leftIcon={Trash2} onClick={() => setDeleteTarget(selectedRole)}>Delete Role</Button>
                  ) : null}
                  {editable ? (
                    <Button size="sm" leftIcon={Save} disabled={!dirty} loading={saving} onClick={savePermissions}>
                      Save Permissions
                    </Button>
                  ) : null}
                </div>
              }
            />
            <CardBody className="space-y-4">
              {isOwnerRole ? (
                <div className="flex items-center gap-2.5 rounded-lg border border-[#B7E2D0] bg-[#E6F4EE]/70 px-3.5 py-2.5 text-xs text-[#0F6B4E]">
                  <Lock className="h-4 w-4 shrink-0" />
                  <span><strong>Shop Owner / Admin</strong> permanently holds all permissions so the shop can never be locked out.</span>
                </div>
              ) : !isOwner ? (
                <div className="flex items-center gap-2.5 rounded-lg border border-[#FDE68A] bg-[#FEF3C7]/60 px-3.5 py-2.5 text-xs text-[#92400E]">
                  <Shield className="h-4 w-4 shrink-0" />
                  <span>Read-only view. Only the Shop Owner can alter role permission definitions.</span>
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {schema.map((cat) => {
                  const allOn = cat.grants.every((g) => isOwnerRole || Boolean(draftPerms?.[g.module]?.[g.action]));
                  return (
                    <div key={cat.key} className="rounded-lg border border-[#E5E2DC] bg-[#F8F7F4]/50 p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="text-sm font-semibold text-[#14181F]">{cat.label}</h4>
                          <p className="text-[11px] text-[#525866]">{cat.description}</p>
                        </div>
                        {editable ? (
                          <button
                            type="button"
                            onClick={() => toggleCategoryAll(cat.grants, !allOn)}
                            className="shrink-0 text-[11px] font-semibold text-[#0F6B4E] hover:underline cursor-pointer"
                          >
                            {allOn ? 'Clear' : 'All'}
                          </button>
                        ) : null}
                      </div>
                      <div className="mt-2.5 space-y-1.5 border-t border-[#E5E2DC] pt-2.5">
                        {cat.grants.map((g) => {
                          const checked = isOwnerRole ? true : Boolean(draftPerms?.[g.module]?.[g.action]);
                          return (
                            <label key={`${g.module}.${g.action}`} className={cn('flex items-center justify-between gap-2 rounded px-1.5 py-1 text-xs', editable ? 'hover:bg-white cursor-pointer' : 'opacity-85')}>
                              <span className="text-[#14181F]">{g.label}</span>
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!editable}
                                onChange={() => toggleGrant(g.module, g.action)}
                                className="h-4 w-4 accent-[#0F6B4E]"
                              />
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardBody>
          </Card>
        ) : null}
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Custom Role" description="Define a custom staff role and configure its 14-category permissions." size="sm">
        <form onSubmit={handleCreateRole} className="space-y-3.5">
          <Input id="new-role-name" label="Role Name" required value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} placeholder="e.g., Floor Supervisor" />
          <Input id="new-role-desc" label="Description" value={newRoleDesc} onChange={(e) => setNewRoleDesc(e.target.value)} placeholder="e.g., Handles POS, returns, and inventory counts" />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Create Role</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteRole}
        loading={saving}
        title={`Delete Custom Role "${deleteTarget?.name}"?`}
        description="Roles with assigned staff members cannot be deleted until those accounts are reassigned."
        confirmLabel="Delete Role"
      />
    </>
  );
}

