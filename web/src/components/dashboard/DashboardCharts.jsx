import React from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { Card, CardHeader, CardBody } from '../ui/Card';
import { EmptyState, Skeleton } from '../ui/States';
import { formatINR } from '../../lib/format';

export function DashboardCharts({ dailyTrend = [], paymentModes = [], loading = false, canSeeProfit = true }) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader
          title="Daily Sales & Gross Profit Trend"
          subtitle="Live billing revenue and historical-cost margin for selected date range"
        />
        <CardBody>
          {loading ? (
            <Skeleton className="h-64 w-full" />
          ) : dailyTrend.length === 0 ? (
            <EmptyState
              title="No completed invoices in this date range"
              description="Once counter sales are recorded, daily revenue and profit trends appear here automatically."
            />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dailyTrend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E2DC" />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#525866' }} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#525866' }}
                    tickFormatter={(v) => (v >= 1000 ? `₹${(v / 1000).toFixed(1)}k` : `₹${v}`)}
                  />
                  <Tooltip
                    formatter={(val, name) => [formatINR(val), name === 'sales' ? 'Gross Sales' : 'Gross Profit']}
                    contentStyle={{ borderRadius: '8px', borderColor: '#E5E2DC', fontSize: '12px' }}
                  />
                  <Area
                    type="monotone"
                    dataKey="sales"
                    stroke="#0F6B4E"
                    strokeWidth={2}
                    fill="#E6F4EE"
                    dot={{ r: 4, fill: '#0F6B4E', strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                  />
                  {canSeeProfit ? (
                    <Area
                      type="monotone"
                      dataKey="gross_profit"
                      stroke="#1D4ED8"
                      strokeWidth={2}
                      fill="#DBEAFE"
                      fillOpacity={0.5}
                      dot={{ r: 4, fill: '#1D4ED8', strokeWidth: 0 }}
                      activeDot={{ r: 5 }}
                    />
                  ) : null}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Collections by Tender"
          subtitle="Cash, UPI, Card & split settlements"
        />
        <CardBody>
          {loading ? (
            <Skeleton className="h-64 w-full" />
          ) : paymentModes.length === 0 ? (
            <EmptyState
              title="No payments collected"
              description="Cash, UPI, and Card tender totals for the selected period will show here."
            />
          ) : (
            <div className="space-y-4">
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={paymentModes} layout="vertical" margin={{ top: 0, right: 12, left: 10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E2DC" horizontal={false} />
                    <XAxis type="number" hide />
                    <YAxis
                      type="category"
                      dataKey="payment_method"
                      width={72}
                      tickFormatter={(v) => String(v || '').toUpperCase()}
                      tick={{ fontSize: 11, fill: '#14181F', fontWeight: 600 }}
                    />
                    <Tooltip
                      formatter={(v) => formatINR(v)}
                      contentStyle={{ borderRadius: '8px', borderColor: '#E5E2DC', fontSize: '12px' }}
                    />
                    <Bar dataKey="total_amount" fill="#0F6B4E" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="divide-y divide-[#E5E2DC] border-t border-[#E5E2DC] pt-2 text-xs">
                {paymentModes.map((pm) => (
                  <div key={pm.payment_method} className="flex items-center justify-between py-1.5">
                    <span className="font-medium uppercase text-[#525866]">{pm.payment_method} ({pm.count})</span>
                    <span className="font-mono-num font-semibold text-[#14181F]">{formatINR(pm.total_amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
