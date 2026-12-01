import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  IndianRupee,
  TrendingUp,
  Receipt,
  PackageCheck,
  AlertTriangle,
  Cake,
  RefreshCw,
  Plus,
  Users,
  Wallet,
} from 'lucide-react';
import { Card, CardHeader, CardBody, Badge, StatCard } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { DataTable } from '../components/ui/DataTable';
import { ErrorState, Skeleton } from '../components/ui/States';
import { DashboardCharts } from '../components/dashboard/DashboardCharts';
import { apiClient } from '../lib/api';
import { formatINR, formatNumber, computePercentDelta, cn } from '../lib/format';
import { hasUserPermission } from '../config/navigation';

const DATE_PRESETS = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'last_7_days', label: 'Last 7 days' },
  { key: 'this_month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'this_year', label: 'This year' },
  { key: 'custom', label: 'Custom range' },
];

export function DashboardPage() {
  const navigate = useNavigate();
  const { user } = useSelector((state) => state.auth);
  const canSeeFinancials = hasUserPermission(user, 'financials', 'read');
  const canSellPos = hasUserPermission(user, 'pos', 'sell');

  const [preset, setPreset] = useState('this_month');
  const [customFrom, setCustomFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [customTo, setCustomTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [data, setData] = useState(null);
  const [birthdays, setBirthdays] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchDashboard = useCallback(async () => {
    if (preset === 'custom' && (!customFrom || !customTo)) return;
    setLoading(true);
    setError('');
    try {
      const params = { preset };
      if (preset === 'custom') {
        params.from = customFrom;
        params.to = customTo;
      }
      const [dashRes, bdayRes] = await Promise.all([
        apiClient.get('/dashboard', { params }),
        apiClient.get('/customers/birthdays', { params: { days: 7 } }).catch(() => ({ data: { data: [] } })),
      ]);
      setData(dashRes.data.data);
      setBirthdays(bdayRes.data?.data || []);
    } catch (err) {
      setError(err.message || 'Failed to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }, [preset, customFrom, customTo]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  return renderDashboardLayout({
    preset, setPreset, customFrom, setCustomFrom, customTo, setCustomTo,
    data, birthdays, loading, error, fetchDashboard, canSeeFinancials, canSellPos, navigate,
  });
}

function renderDashboardLayout({
  preset, setPreset, customFrom, setCustomFrom, customTo, setCustomTo,
  data, birthdays, loading, error, fetchDashboard, canSeeFinancials, canSellPos, navigate,
}) {
  const m = data?.metrics || {};
  const pm = data?.previous_metrics || {};
  const strip = data?.period_sales_strip || {};
  const bal = data?.balances || {};
  const inv = data?.inventory || {};

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Header & Date Filter Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#14181F]">Shop Business Dashboard</h1>
          <p className="mt-0.5 text-xs sm:text-sm text-[#525866]">
            Live PostgreSQL ledger metrics{data?.range ? ` (${data.range.from} to ${data.range.to})` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {DATE_PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPreset(p.key)}
              className={cn(
                'min-h-10 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                preset === p.key
                  ? 'border-[#0F6B4E] bg-[#0F6B4E] text-white'
                  : 'border-[#E5E2DC] bg-white text-[#525866] hover:bg-[#F2EFE9] hover:text-[#14181F]'
              )}
            >
              {p.label}
            </button>
          ))}
          <Button variant="outline" size="sm" leftIcon={RefreshCw} onClick={fetchDashboard} loading={loading}>
            Refresh
          </Button>
        </div>
      </div>

      {preset === 'custom' ? (
        <Card className="p-4">
          <div className="flex flex-wrap items-end gap-3">
            <Input id="dash-from" type="date" label="From Date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} wrapperClassName="w-44" />
            <Input id="dash-to" type="date" label="To Date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} wrapperClassName="w-44" />
            <Button onClick={fetchDashboard} loading={loading}>Apply Date Range</Button>
          </div>
        </Card>
      ) : null}

      {error ? <ErrorState message={error} onRetry={fetchDashboard} /> : null}

      {/* Multi-Horizon Sales Strip (Today, Yesterday, Week, Month, Year, All-Time) */}
      <Card className="p-3 bg-white">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ['Today', strip.today_sales],
            ['Yesterday', strip.yesterday_sales],
            ['Last 7 Days', strip.weekly_sales],
            ['This Month', strip.monthly_sales],
            ['This Year', strip.yearly_sales],
            ['Total Sales', strip.total_sales],
          ].map(([lbl, val]) => (
            <div key={lbl} className="rounded-md border border-[#E5E2DC]/80 bg-[#F8F7F4]/75 px-3 py-2.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-[#525866]">{lbl}</div>
              {loading ? <Skeleton className="mt-1 h-5 w-20" /> : <div className="mt-0.5 font-mono-num text-sm sm:text-base font-semibold text-[#14181F]">{formatINR(val || 0)}</div>}
            </div>
          ))}
        </div>
      </Card>

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Net Sales (Selected)"
          value={loading ? '...' : formatINR(m.net_sales || 0)}
          deltaPercent={loading ? null : computePercentDelta(m.net_sales, pm.net_sales)}
          subtext={`${m.invoice_count || 0} bills • Avg ${formatINR(m.average_invoice_value || 0)}`}
          icon={IndianRupee}
        />
        {canSeeFinancials ? (
          <StatCard
            label="Gross Profit (Historical Cost)"
            value={loading ? '...' : formatINR(m.gross_profit || 0)}
            deltaPercent={loading ? null : computePercentDelta(m.gross_profit, pm.gross_profit)}
            subtext={`COGS: ${formatINR(m.historical_cogs || 0)}`}
            icon={TrendingUp}
            accent="blue"
          />
        ) : null}
        {canSeeFinancials ? (
          <StatCard
            label="Net Profit (After Expenses)"
            value={loading ? '...' : formatINR(m.net_profit || 0)}
            deltaPercent={loading ? null : computePercentDelta(m.net_profit, pm.net_profit)}
            subtext={`Expenses: ${formatINR(m.expenses_total || 0)}`}
            icon={Wallet}
            accent="emerald"
          />
        ) : null}
        <StatCard
          label="Units Sold & Discounts"
          value={loading ? '...' : `${formatNumber(m.products_sold_qty || 0)} units`}
          subtext={`Discounts: ${formatINR(m.total_discount || 0)}`}
          icon={PackageCheck}
          accent="amber"
        />
      </div>

      {renderDashboardBottom({ data, birthdays, bal, inv, m, loading, canSeeFinancials, canSellPos, navigate })}
    </div>
  );
}


function renderDashboardBottom({ data, birthdays, bal, inv, m, loading, canSeeFinancials, canSellPos, navigate }) {
  return (
    <>
      <DashboardCharts
        dailyTrend={data?.daily_trend || []}
        paymentModes={data?.payment_modes || []}
        loading={loading}
        canSeeProfit={canSeeFinancials}
      />

      {/* Receivables, Payables, Inventory Valuation & Alerts Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#525866]">
            <span>Customer Receivables (Khata)</span><Users className="h-4 w-4 text-[#0F6B4E]" />
          </div>
          <div className="mt-1.5 font-mono-num text-lg font-semibold text-[#14181F]">{loading ? '...' : formatINR(bal.customer_receivables || 0)}</div>
          <div className="mt-1 text-xs text-[#525866]">{bal.active_customers || 0} active customers</div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#525866]">
            <span>Purchases & Supplier Payables</span><Receipt className="h-4 w-4 text-[#B45309]" />
          </div>
          <div className="mt-1.5 font-mono-num text-lg font-semibold text-[#14181F]">{loading ? '...' : formatINR(bal.supplier_payables || 0)}</div>
          <div className="mt-1 text-xs text-[#525866]">Period purchases: {formatINR(m.purchases_total || 0)}</div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#525866]">
            <span>Stock Valuation</span><AlertTriangle className="h-4 w-4 text-[#B91C1C]" />
          </div>
          <div className="mt-1.5 font-mono-num text-lg font-semibold text-[#14181F]">
            {loading ? '...' : formatINR(canSeeFinancials ? inv.inventory_cost_value || 0 : inv.inventory_retail_value || 0)}
          </div>
          <div className="mt-1 flex items-center gap-2 text-xs">
            <Badge variant={Number(inv.low_stock_count) > 0 ? 'warning' : 'neutral'}>{inv.low_stock_count || 0} Low</Badge>
            <Badge variant={Number(inv.out_of_stock_count) > 0 ? 'danger' : 'neutral'}>{inv.out_of_stock_count || 0} Out</Badge>
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#525866]">
            <span>Upcoming Birthdays (7d)</span><Cake className="h-4 w-4 text-[#0F6B4E]" />
          </div>
          <div className="mt-1.5 font-mono-num text-lg font-semibold text-[#14181F]">{loading ? '...' : `${birthdays.length} customer(s)`}</div>
          <div className="mt-1 truncate text-xs text-[#525866]">
            {birthdays[0] ? `Next: ${birthdays[0].name}` : 'No customer birthdays this week'}
          </div>
        </Card>
      </div>

      {/* Top Selling & Slow Moving Products Tables */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Top-Selling Products" subtitle="Ranked by net units sold in selected period" />
          <CardBody>
            <DataTable
              columns={[
                { key: 'product_name', header: 'Product', render: (r) => <div><div className="font-medium">{r.product_name}</div><div className="text-xs text-[#525866]">{r.sku}</div></div> },
                { key: 'units_sold', header: 'Qty', align: 'right', numeric: true },
                { key: 'revenue', header: 'Sales', align: 'right', numeric: true, render: (r) => formatINR(r.revenue) },
                ...(canSeeFinancials ? [{ key: 'gross_profit', header: 'Profit', align: 'right', numeric: true, render: (r) => formatINR(r.gross_profit) }] : []),
              ]}
              rows={data?.top_selling_products || []}
              rowKey="variant_id"
              loading={loading}
              emptyTitle="No sales recorded in this period"
              emptyDescription="Start a new counter sale to track top-performing SKUs."
              emptyActionLabel={canSellPos ? 'Open POS' : ''}
              onEmptyAction={canSellPos ? () => navigate('/app/pos') : null}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Slow-Moving Stock" subtitle="In-stock items with lowest movement in period" />
          <CardBody>
            <DataTable
              columns={[
                { key: 'product_name', header: 'Product', render: (r) => <div><div className="font-medium">{r.product_name}</div><div className="text-xs text-[#525866]">{r.sku}</div></div> },
                { key: 'stock_qty', header: 'In Stock', align: 'right', numeric: true },
                { key: 'units_sold', header: 'Sold', align: 'right', numeric: true },
              ]}
              rows={data?.slow_moving_products || []}
              rowKey="variant_id"
              loading={loading}
              emptyTitle="No stocked products yet"
              emptyDescription="Add products and variants in Phase 5 to monitor stock velocity."
            />
          </CardBody>
        </Card>
      </div>
    </>
  );
}

