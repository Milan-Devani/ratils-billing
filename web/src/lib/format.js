export function cn(...classes) {
  return classes.filter(Boolean).join(' ');
}

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const inrCompactFormatter = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 1,
});

export function formatINR(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '₹0.00';
  return inrFormatter.format(num);
}

export function formatCompactINR(value) {
  const num = Number(value) || 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 10000000) return `${sign}₹${inrCompactFormatter.format(abs / 10000000)} Cr`;
  if (abs >= 100000) return `${sign}₹${inrCompactFormatter.format(abs / 100000)} L`;
  if (abs >= 1000) return `${sign}₹${inrCompactFormatter.format(abs / 1000)} K`;
  return formatINR(num);
}

export function formatNumber(value, maxDecimals = 2) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: maxDecimals }).format(num);
}

export function formatDateIN(value, withTime = false) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

export function formatDateTime(value) {
  return formatDateIN(value, true);
}

export function computePercentDelta(current, previous) {
  const curr = Number(current) || 0;
  const prev = Number(previous) || 0;
  if (prev === 0) return curr > 0 ? 100 : 0;
  return Math.round(((curr - prev) / Math.abs(prev)) * 1000) / 10;
}
