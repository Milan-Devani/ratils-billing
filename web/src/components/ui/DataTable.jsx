import React from 'react';
import { ArrowUpDown, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { Button } from './Button';
import { Input } from './Input';
import { Skeleton, EmptyState, ErrorState } from './States';
import { cn } from '../../lib/format';

export function DataTable({
  columns = [],
  rows = [],
  rowKey = 'id',
  loading = false,
  error = '',
  onRetry = null,
  searchValue = '',
  onSearchChange = null,
  searchPlaceholder = 'Search records...',
  filterSlot = null,
  sortKey = '',
  sortOrder = 'asc',
  onSortChange = null,
  page = 1,
  totalPages = 1,
  totalCount = 0,
  onPageChange = null,
  emptyTitle = 'No records match your filters',
  emptyDescription = 'Clear filters or add a new record to get started.',
  emptyActionLabel = '',
  onEmptyAction = null,
}) {
  const alignOf = (col) =>
    col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left';

  return (
    <div className="space-y-3">
      {(onSearchChange || filterSlot) ? (
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          {onSearchChange ? (
            <div className="w-full sm:max-w-xs">
              <Input
                value={searchValue}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                leftIcon={Search}
                rightElement={
                  searchValue ? (
                    <button
                      type="button"
                      onClick={() => onSearchChange('')}
                      aria-label="Clear search"
                      className="rounded p-1 text-[#6E7687] hover:bg-[#F2EFE9] hover:text-[#14181F] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : null
                }
              />
            </div>
          ) : null}
          {filterSlot ? <div className="flex flex-wrap items-center gap-2">{filterSlot}</div> : null}
        </div>
      ) : null}

      {error ? (
        <ErrorState message={error} onRetry={onRetry} />
      ) : (
        <div className="overflow-hidden rounded-lg border border-[#E5E2DC] bg-white">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E2DC] bg-[#F8F7F4] text-xs font-semibold uppercase tracking-wider text-[#525866]">
                  {columns.map((col) => (
                    <th key={col.key} scope="col" className={cn('px-4 py-3 whitespace-nowrap', alignOf(col))}>
                      {col.sortable && onSortChange ? (
                        <button
                          type="button"
                          onClick={() => onSortChange(col.key, sortKey === col.key && sortOrder === 'asc' ? 'desc' : 'asc')}
                          className="inline-flex items-center gap-1 hover:text-[#14181F] cursor-pointer"
                        >
                          <span>{col.header}</span>
                          <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : (
                        col.header
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2DC]">
                {loading ? (
                  [0, 1, 2, 3].map((rIdx) => (
                    <tr key={`sk-${rIdx}`}>
                      {columns.map((col) => (
                        <td key={col.key} className="px-4 py-3.5"><Skeleton className="h-4 w-24" /></td>
                      ))}
                    </tr>
                  ))
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={Math.max(1, columns.length)} className="p-4">
                      <EmptyState title={emptyTitle} description={emptyDescription} actionLabel={emptyActionLabel} onAction={onEmptyAction} />
                    </td>
                  </tr>
                ) : (
                  rows.map((row, idx) => (
                    <tr key={row[rowKey] || idx} className="hover:bg-[#F8F7F4]/70 transition-colors">
                      {columns.map((col) => (
                        <td key={col.key} className={cn('px-4 py-3 text-sm text-[#14181F]', col.numeric ? 'font-mono-num' : '', alignOf(col))}>
                          {col.render ? col.render(row, idx) : (row[col.key] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {onPageChange && totalPages > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E2DC] bg-[#F8F7F4] px-4 py-2.5 text-xs text-[#525866]">
              <span>
                Page <b className="font-mono-num text-[#14181F]">{page}</b> of <b className="font-mono-num text-[#14181F]">{totalPages}</b> ({totalCount} records)
              </span>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" leftIcon={ChevronLeft} disabled={page <= 1 || loading} onClick={() => onPageChange(page - 1)}>
                  Prev
                </Button>
                <Button size="sm" variant="outline" rightIcon={ChevronRight} disabled={page >= totalPages || loading} onClick={() => onPageChange(page + 1)}>
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
