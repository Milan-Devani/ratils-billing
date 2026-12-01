import React, { useState } from 'react';
import { Eye, Edit3, KeyRound, UserCheck, UserX } from 'lucide-react';
import { Card, CardBody, Badge } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { DataTable } from '../../components/ui/DataTable';
import { ConfirmDialog } from '../../components/ui/Modal';
import { formatDateIN } from '../../lib/format';

export function StaffDirectoryTab(props) {
  const [statusTarget, setStatusTarget] = useState(null);
  const [toggling, setToggling] = useState(false);

  const confirmToggle = async () => {
    if (!statusTarget) return;
    setToggling(true);
    try {
      await props.onToggleStatus(statusTarget, !statusTarget.is_active);
      setStatusTarget(null);
    } finally {
      setToggling(false);
    }
  };

  return renderStaffDirectory({ ...props, statusTarget, setStatusTarget, toggling, confirmToggle });
}

function renderStaffDirectory({
  staff = [], roles = [], loading = false, error = '', onRetry,
  search, onSearchChange, roleFilter, onRoleFilterChange, statusFilter, onStatusFilterChange,
  currentUserId, isActorOwner = false, canWrite = false,
  onAddStaff, onViewStaff, onEditStaff, onResetPassword, statusTarget, setStatusTarget, toggling, confirmToggle,
}) {
  return (
    <Card>
      <CardBody>
        <DataTable
          searchValue={search}
          onSearchChange={onSearchChange}
          searchPlaceholder="Search name, @username, email, or phone..."
          filterSlot={
            <div className="flex w-full sm:w-auto flex-col sm:flex-row gap-2">
              <div className="w-full sm:w-44">
                <Select
                  aria-label="Filter by role"
                  value={roleFilter}
                  onChange={(e) => onRoleFilterChange(e.target.value)}
                  options={[{ value: '', label: 'All Roles' }, ...roles.map((r) => ({ value: r.id, label: r.name }))]}
                />
              </div>
              <div className="w-full sm:w-40">
                <Select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => onStatusFilterChange(e.target.value)}
                  options={[
                    { value: 'all', label: 'All Statuses' },
                    { value: 'active', label: 'Active Only' },
                    { value: 'inactive', label: 'Deactivated' },
                  ]}
                />
              </div>
            </div>
          }
          columns={[
            {
              key: 'full_name',
              header: 'Staff Member',
              render: (r) => (
                <div>
                  <div className="font-semibold text-[#14181F]">{r.full_name}</div>
                  <div className="text-xs text-[#525866]">@{r.username}{r.email ? ` • ${r.email}` : ''}</div>
                </div>
              ),
            },
            {
              key: 'role_name',
              header: 'Role',
              render: (r) => <Badge variant={r.role_key === 'owner' ? 'brand' : 'info'}>{r.role_name}</Badge>,
            },
            {
              key: 'is_active',
              header: 'Status',
              render: (r) => (
                <div className="flex items-center gap-1.5">
                  <Badge variant={r.is_active ? 'success' : 'danger'}>{r.is_active ? 'Active' : 'Inactive'}</Badge>
                  {r.active_sessions_count > 0 ? <span className="text-[11px] font-mono-num text-[#0F6B4E]">({r.active_sessions_count} online)</span> : null}
                </div>
              ),
            },
            {
              key: 'created_at',
              header: 'Created',
              numeric: true,
              render: (r) => <span className="text-xs text-[#525866]">{formatDateIN(r.created_at)}</span>,
            },
            {
              key: 'last_login_at',
              header: 'Last Login',
              numeric: true,
              render: (r) => <span className="text-xs text-[#525866]">{r.last_login_at ? formatDateIN(r.last_login_at, true) : 'Never'}</span>,
            },
            {
              key: 'actions',
              header: 'Actions',
              align: 'right',
              render: (r) => {
                const canModifyRow = canWrite && (isActorOwner || r.role_key !== 'owner');
                const isSelf = r.id === currentUserId;
                return (
                  <div className="inline-flex flex-wrap justify-end gap-1.5">
                    <Button size="sm" variant="ghost" leftIcon={Eye} onClick={() => onViewStaff(r.id)}>View</Button>
                    {canModifyRow ? (
                      <>
                        <Button size="sm" variant="outline" leftIcon={Edit3} onClick={() => onEditStaff(r)}>Edit</Button>
                        <Button size="sm" variant="outline" leftIcon={KeyRound} onClick={() => onResetPassword(r)}>Reset PW</Button>
                        {!isSelf ? (
                          <Button size="sm" variant={r.is_active ? 'danger' : 'secondary'} leftIcon={r.is_active ? UserX : UserCheck} onClick={() => setStatusTarget(r)}>
                            {r.is_active ? 'Deactivate' : 'Activate'}
                          </Button>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                );
              },
            },
          ]}
          rows={staff}
          loading={loading}
          error={error}
          onRetry={onRetry}
          emptyTitle="No staff accounts match your filter"
          emptyDescription="Clear search filters or create a new staff account."
          emptyActionLabel={canWrite ? 'Add Staff Member' : ''}
          onEmptyAction={canWrite ? onAddStaff : null}
        />

        <ConfirmDialog
          open={Boolean(statusTarget)}
          onClose={() => setStatusTarget(null)}
          onConfirm={confirmToggle}
          loading={toggling}
          variant={statusTarget?.is_active ? 'danger' : 'primary'}
          title={statusTarget?.is_active ? `Deactivate ${statusTarget.full_name}?` : `Reactivate ${statusTarget?.full_name}?`}
          description={
            statusTarget?.is_active
              ? 'This staff member will be signed out of all active counter devices immediately and blocked from logging in until reactivated.'
              : 'This staff member will regain sign-in access with their assigned role permissions.'
          }
          confirmLabel={statusTarget?.is_active ? 'Deactivate Account' : 'Activate Account'}
        />
      </CardBody>
    </Card>
  );
}

