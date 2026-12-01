import React, { useCallback, useEffect, useState } from 'react';
import { Card, CardBody, Badge } from '../../components/ui/Card';
import { Select } from '../../components/ui/Input';
import { DataTable } from '../../components/ui/DataTable';
import { apiClient } from '../../lib/api';
import { formatDateIN } from '../../lib/format';

export function SecurityAuditTab() {
  const [logs, setLogs] = useState([]);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [entityType, setEntityType] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiClient.get('/audit-logs', {
        params: { page, limit: 15, search: search || undefined, entityType: entityType || undefined },
      });
      setLogs(res.data?.data || []);
      setMeta(res.data?.meta || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setError(err.message || 'Could not load audit trail.');
    } finally {
      setLoading(false);
    }
  }, [page, search, entityType]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  return (
    <Card>
      <CardBody>
        <DataTable
          searchValue={search}
          onSearchChange={(val) => { setSearch(val); setPage(1); }}
          searchPlaceholder="Search actor or security summary..."
          filterSlot={
            <div className="w-full sm:w-48">
              <Select
                aria-label="Filter audit entity"
                value={entityType}
                onChange={(e) => { setEntityType(e.target.value); setPage(1); }}
                options={[
                  { value: '', label: 'All Events' },
                  { value: 'user', label: 'Staff & Logins' },
                  { value: 'role', label: 'Roles & Permissions' },
                ]}
              />
            </div>
          }
          columns={[
            {
              key: 'created_at',
              header: 'Timestamp',
              numeric: true,
              render: (r) => <span className="text-xs text-[#525866]">{formatDateIN(r.created_at, true)}</span>,
            },
            {
              key: 'actor_name',
              header: 'Actor',
              render: (r) => <span className="font-medium text-[#14181F]">{r.actor_name}</span>,
            },
            {
              key: 'action',
              header: 'Event',
              render: (r) => (
                <Badge
                  variant={
                    r.action.includes('DEACTIVATED') || r.action.includes('DELETED')
                      ? 'danger'
                      : r.action.includes('RESET') || r.action.includes('UPDATED')
                      ? 'warning'
                      : 'brand'
                  }
                >
                  {r.action}
                </Badge>
              ),
            },
            {
              key: 'summary',
              header: 'Details',
              render: (r) => <span className="text-xs text-[#14181F]">{r.summary}</span>,
            },
          ]}
          rows={logs}
          loading={loading}
          error={error}
          onRetry={fetchLogs}
          page={meta.page}
          totalPages={meta.totalPages}
          totalCount={meta.total}
          onPageChange={setPage}
          emptyTitle="No audit events match your filter"
          emptyDescription="Staff logins, role updates, and password resets are logged here automatically."
        />
      </CardBody>
    </Card>
  );
}
