'use strict';

// Unified Date-Range Dashboard & Retail Financial Reports.
// Strictly computes Gross Profit and Net Profit using historical `unit_cost_at_sale`,
// restocked return cost reversals, and recorded operating expenses.

const db = require('../db/postgres');
const { round2 } = require('../domain/tax-engine');
const { ValidationError } = require('../utils/errors');

function resolveDateRange(preset = 'this_month', customFrom = '', customTo = '') {
  const now = new Date();
  const istOffsetMs = 330 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  const y = istNow.getUTCFullYear();
  const m = istNow.getUTCMonth();
  const d = istNow.getUTCDate();

  const startIst = (yr, mo, dy) => new Date(Date.UTC(yr, mo, dy, 0, 0, 0, 0) - istOffsetMs);
  const endIst = (yr, mo, dy) => new Date(Date.UTC(yr, mo, dy, 23, 59, 59, 999) - istOffsetMs);

  let from, to;
  switch (preset) {
    case 'today':
      from = startIst(y, m, d); to = endIst(y, m, d); break;
    case 'yesterday':
      from = startIst(y, m, d - 1); to = endIst(y, m, d - 1); break;
    case 'last_7_days':
      from = startIst(y, m, d - 6); to = endIst(y, m, d); break;
    case 'last_month':
      from = startIst(y, m - 1, 1); to = endIst(y, m, 0); break;
    case 'this_year':
      from = startIst(y, 0, 1); to = endIst(y, m, d); break;
    case 'all_time':
      from = new Date('2000-01-01T00:00:00Z'); to = endIst(y, m, d); break;
    case 'custom':
      if (!customFrom || !customTo) throw new ValidationError('Provide both start and end dates for custom range.');
      from = new Date(customFrom);
      to = new Date(customTo);
      if (customTo.length <= 10) to = new Date(to.getTime() + 86399999);
      break;
    case 'this_month':
    default:
      from = startIst(y, m, 1); to = endIst(y, m, d); break;
  }

  const durationMs = Math.max(86400000, to.getTime() - from.getTime() + 1);
  const prevTo = new Date(from.getTime() - 1);
  const prevFrom = new Date(prevTo.getTime() - durationMs + 1);

  return {
    preset,
    from,
    to,
    fromDateStr: new Date(from.getTime() + istOffsetMs).toISOString().slice(0, 10),
    toDateStr: new Date(to.getTime() + istOffsetMs).toISOString().slice(0, 10),
    prevFrom,
    prevTo,
    prevFromDateStr: new Date(prevFrom.getTime() + istOffsetMs).toISOString().slice(0, 10),
    prevToDateStr: new Date(prevTo.getTime() + istOffsetMs).toISOString().slice(0, 10),
  };
}

async function computePeriodFinancials(from, to, fromDateStr, toDateStr) {
  const [salesAgg, cnAgg, expAgg, purAgg, itemsSoldAgg] = await Promise.all([
    db.query(
      `SELECT
         COUNT(*)::int AS invoice_count,
         COALESCE(SUM(grand_total), 0)::numeric(14,2) AS gross_sales_inc_tax,
         COALESCE(SUM(taxable_amount), 0)::numeric(14,2) AS gross_sales_ex_tax,
         COALESCE(SUM(tax_amount), 0)::numeric(14,2) AS sales_tax,
         COALESCE(SUM(total_discount), 0)::numeric(14,2) AS total_discount,
         COALESCE(SUM(total_historical_cost), 0)::numeric(14,2) AS gross_cogs
       FROM sales WHERE status <> 'cancelled' AND sale_date >= $1 AND sale_date <= $2`,
      [from, to]
    ),
    db.query(
      `SELECT
         COUNT(*)::int AS credit_note_count,
         COALESCE(SUM(total_amount), 0)::numeric(14,2) AS returns_inc_tax,
         COALESCE(SUM(taxable_amount), 0)::numeric(14,2) AS returns_ex_tax,
         COALESCE(SUM(tax_amount), 0)::numeric(14,2) AS returns_tax,
         COALESCE(SUM(restocked_cost_reversal), 0)::numeric(14,2) AS returns_cogs_reversal
       FROM credit_notes WHERE credit_note_date >= $1 AND credit_note_date <= $2`,
      [from, to]
    ),
    db.query(
      `SELECT COALESCE(SUM(amount), 0)::numeric(14,2) AS total_expenses
       FROM expenses WHERE expense_date >= $1::date AND expense_date <= $2::date`,
      [fromDateStr, toDateStr]
    ),
    db.query(
      `SELECT COUNT(*)::int AS purchase_count, COALESCE(SUM(received_total), 0)::numeric(14,2) AS total_purchases
       FROM purchases WHERE status NOT IN ('draft', 'ordered', 'cancelled') AND purchase_date >= $1 AND purchase_date <= $2`,
      [from, to]
    ),
    db.query(
      `SELECT COALESCE(SUM(si.quantity - si.returned_qty), 0)::numeric(14,3) AS net_units_sold
       FROM sale_items si JOIN sales s ON s.id = si.sale_id
       WHERE s.status <> 'cancelled' AND s.sale_date >= $1 AND s.sale_date <= $2`,
      [from, to]
    ),
  ]);

  const s = salesAgg.rows[0], cn = cnAgg.rows[0];
  const expenses = round2(expAgg.rows[0]?.total_expenses || 0);
  const netSalesIncTax = round2(Number(s.gross_sales_inc_tax) - Number(cn.returns_inc_tax));
  const netSalesExTax = round2(Number(s.gross_sales_ex_tax) - Number(cn.returns_ex_tax));
  const historicalCogs = round2(Number(s.gross_cogs) - Number(cn.returns_cogs_reversal));
  const grossProfit = round2(netSalesExTax - historicalCogs);
  const netProfit = round2(grossProfit - expenses);
  const invCount = Number(s.invoice_count || 0);

  return {
    invoice_count: invCount,
    gross_sales: round2(s.gross_sales_inc_tax),
    net_sales: netSalesIncTax,
    net_sales_ex_tax: netSalesExTax,
    returns_total: round2(cn.returns_inc_tax),
    total_discount: round2(s.total_discount),
    net_tax_collected: round2(Number(s.sales_tax) - Number(cn.returns_tax)),
    historical_cogs: historicalCogs,
    gross_profit: grossProfit,
    expenses_total: expenses,
    net_profit: netProfit,
    average_invoice_value: invCount > 0 ? round2(Number(s.gross_sales_inc_tax) / invCount) : 0,
    products_sold_qty: Number(itemsSoldAgg.rows[0]?.net_units_sold || 0),
    purchases_total: round2(purAgg.rows[0]?.total_purchases || 0),
    purchase_count: Number(purAgg.rows[0]?.purchase_count || 0),
  };
}

async function getDashboardData({ preset = 'this_month', from: customFrom = '', to: customTo = '' } = {}) {
  const range = resolveDateRange(preset, customFrom, customTo);

  const [
    currentKpi,
    prevKpi,
    todayRange,
    yesterdayRange,
    weekRange,
    monthRange,
    yearRange,
    allTimeRange,
  ] = [
    null,
    null,
    resolveDateRange('today'),
    resolveDateRange('yesterday'),
    resolveDateRange('last_7_days'),
    resolveDateRange('this_month'),
    resolveDateRange('this_year'),
    resolveDateRange('all_time'),
  ];

  const [
    selectedMetrics,
    previousMetrics,
    salesPeriodsRes,
    paymentSplitRes,
    dailyTrendRes,
    topProductsRes,
    slowProductsRes,
    balancesRes,
    stockSnapRes,
  ] = await Promise.all([
    computePeriodFinancials(range.from, range.to, range.fromDateStr, range.toDateStr),
    computePeriodFinancials(range.prevFrom, range.prevTo, range.prevFromDateStr, range.prevToDateStr),
    db.query(
      `SELECT
         COALESCE(SUM(grand_total) FILTER (WHERE sale_date >= $1 AND sale_date <= $2), 0)::numeric(14,2) AS today_sales,
         COALESCE(SUM(grand_total) FILTER (WHERE sale_date >= $3 AND sale_date <= $4), 0)::numeric(14,2) AS yesterday_sales,
         COALESCE(SUM(grand_total) FILTER (WHERE sale_date >= $5 AND sale_date <= $6), 0)::numeric(14,2) AS weekly_sales,
         COALESCE(SUM(grand_total) FILTER (WHERE sale_date >= $7 AND sale_date <= $8), 0)::numeric(14,2) AS monthly_sales,
         COALESCE(SUM(grand_total) FILTER (WHERE sale_date >= $9 AND sale_date <= $10), 0)::numeric(14,2) AS yearly_sales,
         COALESCE(SUM(grand_total), 0)::numeric(14,2) AS total_sales
       FROM sales WHERE status <> 'cancelled'`,
      [
        todayRange.from, todayRange.to,
        yesterdayRange.from, yesterdayRange.to,
        weekRange.from, weekRange.to,
        monthRange.from, monthRange.to,
        yearRange.from, yearRange.to,
      ]
    ),
    db.query(
      `SELECT sp.payment_method, COUNT(*)::int AS count, COALESCE(SUM(sp.amount), 0)::numeric(14,2) AS total_amount
       FROM sale_payments sp
       JOIN sales s ON s.id = sp.sale_id
       WHERE s.status <> 'cancelled' AND s.sale_date >= $1 AND s.sale_date <= $2
       GROUP BY sp.payment_method ORDER BY total_amount DESC`,
      [range.from, range.to]
    ),
    db.query(
      `SELECT
         TO_CHAR(sale_date AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
         COUNT(*)::int AS invoices,
         COALESCE(SUM(grand_total), 0)::numeric(14,2) AS sales,
         COALESCE(SUM(taxable_amount - total_historical_cost), 0)::numeric(14,2) AS gross_profit
       FROM sales
       WHERE status <> 'cancelled' AND sale_date >= $1 AND sale_date <= $2
       GROUP BY 1 ORDER BY 1 ASC`,
      [range.from, range.to]
    ),
    db.query(
      `SELECT
         si.variant_id, si.product_name, si.variant_name, si.sku,
         SUM(si.quantity - si.returned_qty)::numeric(14,3) AS units_sold,
         SUM(si.line_total)::numeric(14,2) AS revenue,
         SUM(si.taxable_amount - (si.unit_cost_at_sale * (si.quantity - si.returned_qty)))::numeric(14,2) AS gross_profit
       FROM sale_items si JOIN sales s ON s.id = si.sale_id
       WHERE s.status <> 'cancelled' AND s.sale_date >= $1 AND s.sale_date <= $2
       GROUP BY si.variant_id, si.product_name, si.variant_name, si.sku
       ORDER BY units_sold DESC, revenue DESC LIMIT 10`,
      [range.from, range.to]
    ),
    db.query(
      `SELECT
         v.id AS variant_id, p.name AS product_name, v.variant_name, v.sku, v.stock_qty,
         COALESCE(SUM(si.quantity) FILTER (WHERE s.id IS NOT NULL), 0)::numeric(14,3) AS units_sold
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
       LEFT JOIN sale_items si ON si.variant_id = v.id
       LEFT JOIN sales s ON s.id = si.sale_id AND s.status <> 'cancelled' AND s.sale_date >= $1 AND s.sale_date <= $2
       WHERE v.status = 'active' AND p.status = 'active' AND v.stock_qty > 0
       GROUP BY v.id, p.name, v.variant_name, v.sku, v.stock_qty
       ORDER BY units_sold ASC, v.stock_qty DESC LIMIT 10`,
      [range.from, range.to]
    ),
    db.query(
      `SELECT
         (SELECT COALESCE(SUM(outstanding_balance), 0)::numeric(14,2) FROM customers WHERE status = 'active' AND outstanding_balance > 0) AS customer_receivables,
         (SELECT COUNT(*)::int FROM customers WHERE status = 'active') AS active_customers,
         (SELECT COALESCE(SUM(payable_balance), 0)::numeric(14,2) FROM suppliers WHERE status = 'active' AND payable_balance > 0) AS supplier_payables`
    ),
    db.query(
      `SELECT
         COALESCE(SUM(GREATEST(v.stock_qty, 0) * v.weighted_avg_cost), 0)::numeric(14,2) AS inventory_cost_value,
         COALESCE(SUM(GREATEST(v.stock_qty, 0) * v.selling_price), 0)::numeric(14,2) AS inventory_retail_value,
         COUNT(*) FILTER (WHERE p.track_inventory = TRUE AND v.stock_qty <= 0)::int AS out_of_stock_count,
         COUNT(*) FILTER (WHERE p.track_inventory = TRUE AND v.stock_qty > 0 AND v.stock_qty <= v.low_stock_threshold)::int AS low_stock_count
       FROM product_variants v JOIN products p ON p.id = v.product_id
       WHERE v.status = 'active' AND p.status = 'active'`
    ),
  ]);

  return {
    range: { preset: range.preset, from: range.fromDateStr, to: range.toDateStr },
    metrics: selectedMetrics,
    previous_metrics: previousMetrics,
    period_sales_strip: salesPeriodsRes.rows[0],
    payment_modes: paymentSplitRes.rows,
    daily_trend: dailyTrendRes.rows,
    top_selling_products: topProductsRes.rows,
    slow_moving_products: slowProductsRes.rows,
    balances: balancesRes.rows[0],
    inventory: stockSnapRes.rows[0],
  };
}


async function generateReport(reportType, queryOpts = {}) {
  const range = resolveDateRange(queryOpts.preset || 'this_month', queryOpts.from, queryOpts.to);
  const { buildGstReport } = require('./gst-reports.service');

  switch (reportType) {
    case 'sales': {
      const rows = await db.query(
        `SELECT invoice_number, sale_date, customer_name, customer_phone, taxable_amount,
                total_discount, tax_amount, grand_total, paid_amount, balance_due, payment_status, primary_payment_method
         FROM sales WHERE status <> 'cancelled' AND sale_date >= $1 AND sale_date <= $2 ORDER BY sale_date DESC`,
        [range.from, range.to]
      );
      const summary = await computePeriodFinancials(range.from, range.to, range.fromDateStr, range.toDateStr);
      return {
        title: 'Sales & Invoices Report',
        range,
        summary,
        columns: [
          { header: 'Invoice No', key: 'invoice_number' },
          { header: 'Date', key: 'sale_date' },
          { header: 'Customer', key: 'customer_name' },
          { header: 'Taxable', key: 'taxable_amount', align: 'right' },
          { header: 'Discount', key: 'total_discount', align: 'right' },
          { header: 'GST', key: 'tax_amount', align: 'right' },
          { header: 'Grand Total', key: 'grand_total', align: 'right' },
          { header: 'Paid', key: 'paid_amount', align: 'right' },
          { header: 'Due', key: 'balance_due', align: 'right' },
          { header: 'Method', key: 'primary_payment_method' },
        ],
        rows: rows.rows,
      };
    }

    case 'profit': {
      const summary = await computePeriodFinancials(range.from, range.to, range.fromDateStr, range.toDateStr);
      const rows = await db.query(
        `SELECT
           s.invoice_number, s.sale_date, s.customer_name, s.taxable_amount AS net_ex_tax_sales,
           s.total_historical_cost AS historical_cogs,
           (s.taxable_amount - s.total_historical_cost)::numeric(14,2) AS gross_profit
         FROM sales s WHERE s.status <> 'cancelled' AND s.sale_date >= $1 AND s.sale_date <= $2
         ORDER BY s.sale_date DESC`,
        [range.from, range.to]
      );
      return {
        title: 'Gross & Net Profit Report (Historical Cost Basis)',
        range,
        summary,
        columns: [
          { header: 'Invoice No', key: 'invoice_number' },
          { header: 'Date', key: 'sale_date' },
          { header: 'Customer', key: 'customer_name' },
          { header: 'Ex-Tax Revenue', key: 'net_ex_tax_sales', align: 'right' },
          { header: 'Historical COGS', key: 'historical_cogs', align: 'right' },
          { header: 'Gross Profit', key: 'gross_profit', align: 'right' },
        ],
        rows: rows.rows,
      };
    }

    case 'product-category': {
      const [prodRows, catRows] = await Promise.all([
        db.query(
          `SELECT
             si.product_name, si.variant_name, si.sku, COALESCE(c.name, 'Uncategorized') AS category_name,
             SUM(si.quantity - si.returned_qty)::numeric(14,3) AS net_qty,
             SUM(si.taxable_amount)::numeric(14,2) AS ex_tax_sales,
             SUM(si.unit_cost_at_sale * (si.quantity - si.returned_qty))::numeric(14,2) AS historical_cogs,
             SUM(si.taxable_amount - (si.unit_cost_at_sale * (si.quantity - si.returned_qty)))::numeric(14,2) AS gross_profit
           FROM sale_items si
           JOIN sales s ON s.id = si.sale_id
           LEFT JOIN categories c ON c.id = si.category_id
           WHERE s.status <> 'cancelled' AND s.sale_date >= $1 AND s.sale_date <= $2
           GROUP BY si.product_name, si.variant_name, si.sku, c.name
           ORDER BY gross_profit DESC`,
          [range.from, range.to]
        ),
        db.query(
          `SELECT
             COALESCE(c.name, 'Uncategorized') AS category_name,
             SUM(si.quantity - si.returned_qty)::numeric(14,3) AS net_qty,
             SUM(si.taxable_amount)::numeric(14,2) AS ex_tax_sales,
             SUM(si.taxable_amount - (si.unit_cost_at_sale * (si.quantity - si.returned_qty)))::numeric(14,2) AS gross_profit
           FROM sale_items si JOIN sales s ON s.id = si.sale_id LEFT JOIN categories c ON c.id = si.category_id
           WHERE s.status <> 'cancelled' AND s.sale_date >= $1 AND s.sale_date <= $2
           GROUP BY c.name ORDER BY gross_profit DESC`,
          [range.from, range.to]
        ),
      ]);
      return {
        title: 'Product & Category Profit Report',
        range,
        category_breakdown: catRows.rows,
        columns: [
          { header: 'Product', key: 'product_name' },
          { header: 'Variant', key: 'variant_name' },
          { header: 'Category', key: 'category_name' },
          { header: 'SKU', key: 'sku' },
          { header: 'Net Qty', key: 'net_qty', align: 'right' },
          { header: 'Ex-Tax Sales', key: 'ex_tax_sales', align: 'right' },
          { header: 'Historical COGS', key: 'historical_cogs', align: 'right' },
          { header: 'Gross Profit', key: 'gross_profit', align: 'right' },
        ],
        rows: prodRows.rows,
      };
    }


    case 'discounts': {
      const rows = await db.query(
        `SELECT invoice_number, sale_date, customer_name, subtotal, line_discount_total,
                invoice_discount_amount, total_discount, grand_total, created_by_name
         FROM sales WHERE status <> 'cancelled' AND total_discount > 0
           AND sale_date >= $1 AND sale_date <= $2 ORDER BY total_discount DESC`,
        [range.from, range.to]
      );
      return {
        title: 'Discount Impact Report',
        range,
        columns: [
          { header: 'Invoice No', key: 'invoice_number' },
          { header: 'Date', key: 'sale_date' },
          { header: 'Customer', key: 'customer_name' },
          { header: 'Line Discount', key: 'line_discount_total', align: 'right' },
          { header: 'Invoice Discount', key: 'invoice_discount_amount', align: 'right' },
          { header: 'Total Discount', key: 'total_discount', align: 'right' },
          { header: 'Final Bill', key: 'grand_total', align: 'right' },
          { header: 'Billed By', key: 'created_by_name' },
        ],
        rows: rows.rows,
      };
    }

    case 'inventory': {
      const rows = await db.query(
        `SELECT
           p.name AS product_name, v.variant_name, v.sku, v.barcode, COALESCE(c.name, 'Uncategorized') AS category_name,
           v.stock_qty, v.low_stock_threshold, v.weighted_avg_cost, v.selling_price,
           (GREATEST(v.stock_qty, 0) * v.weighted_avg_cost)::numeric(14,2) AS cost_value,
           (GREATEST(v.stock_qty, 0) * v.selling_price)::numeric(14,2) AS retail_value
         FROM product_variants v
         JOIN products p ON p.id = v.product_id
         LEFT JOIN categories c ON c.id = p.category_id
         WHERE v.status = 'active' AND p.status = 'active'
         ORDER BY cost_value DESC`
      );
      return {
        title: 'Inventory Valuation Report',
        range,
        columns: [
          { header: 'Product', key: 'product_name' },
          { header: 'Variant', key: 'variant_name' },
          { header: 'SKU', key: 'sku' },
          { header: 'Stock Qty', key: 'stock_qty', align: 'right' },
          { header: 'Avg Cost', key: 'weighted_avg_cost', align: 'right' },
          { header: 'Selling Price', key: 'selling_price', align: 'right' },
          { header: 'Cost Valuation', key: 'cost_value', align: 'right' },
          { header: 'Retail Valuation', key: 'retail_value', align: 'right' },
        ],
        rows: rows.rows,
      };
    }

    case 'customers': {
      const rows = await db.query(
        `SELECT name, phone, gstin, total_visits, total_spent, credit_limit, outstanding_balance, last_purchase_at
         FROM customers WHERE status = 'active' ORDER BY outstanding_balance DESC, total_spent DESC`
      );
      return {
        title: 'Customer Spending & Outstanding Receivables Report',
        range,
        columns: [
          { header: 'Customer', key: 'name' },
          { header: 'Phone', key: 'phone' },
          { header: 'Visits', key: 'total_visits', align: 'right' },
          { header: 'Total Spent', key: 'total_spent', align: 'right' },
          { header: 'Credit Limit', key: 'credit_limit', align: 'right' },
          { header: 'Outstanding Due', key: 'outstanding_balance', align: 'right' },
        ],
        rows: rows.rows,
      };
    }

    case 'purchases': {
      const rows = await db.query(
        `SELECT p.purchase_number, p.purchase_date, s.name AS supplier_name, p.supplier_invoice_number,
                p.taxable_amount, p.tax_amount, p.grand_total, p.paid_amount, p.balance_due, p.payment_status
         FROM purchases p JOIN suppliers s ON s.id = p.supplier_id
         WHERE p.status NOT IN ('draft', 'ordered', 'cancelled') AND p.purchase_date >= $1 AND p.purchase_date <= $2
         ORDER BY p.purchase_date DESC`,
        [range.from, range.to]
      );
      return {
        title: 'Purchases Report',
        range,
        columns: [
          { header: 'Purchase No', key: 'purchase_number' },
          { header: 'Date', key: 'purchase_date' },
          { header: 'Supplier', key: 'supplier_name' },
          { header: 'Supplier Bill', key: 'supplier_invoice_number' },
          { header: 'Taxable', key: 'taxable_amount', align: 'right' },
          { header: 'GST', key: 'tax_amount', align: 'right' },
          { header: 'Grand Total', key: 'grand_total', align: 'right' },
          { header: 'Paid', key: 'paid_amount', align: 'right' },
          { header: 'Payable Due', key: 'balance_due', align: 'right' },
        ],
        rows: rows.rows,
      };
    }


    case 'suppliers': {
      const rows = await db.query(
        `SELECT name, phone, gstin, gst_type, total_purchased, payable_balance, status
         FROM suppliers WHERE status = 'active' ORDER BY payable_balance DESC, total_purchased DESC`
      );
      return {
        title: 'Suppliers & Payables Report',
        range,
        columns: [
          { header: 'Supplier', key: 'name' },
          { header: 'Phone', key: 'phone' },
          { header: 'GSTIN', key: 'gstin' },
          { header: 'Total Purchased', key: 'total_purchased', align: 'right' },
          { header: 'Payable Balance', key: 'payable_balance', align: 'right' },
        ],
        rows: rows.rows,
      };
    }

    case 'expenses': {
      const rows = await db.query(
        `SELECT expense_number, expense_date, category_name, title, recipient_name, payment_method, amount
         FROM expenses WHERE expense_date >= $1::date AND expense_date <= $2::date
         ORDER BY expense_date DESC`,
        [range.fromDateStr, range.toDateStr]
      );
      return {
        title: 'Operating Expenses Report',
        range,
        columns: [
          { header: 'Expense No', key: 'expense_number' },
          { header: 'Date', key: 'expense_date' },
          { header: 'Category', key: 'category_name' },
          { header: 'Title', key: 'title' },
          { header: 'Recipient', key: 'recipient_name' },
          { header: 'Method', key: 'payment_method' },
          { header: 'Amount', key: 'amount', align: 'right' },
        ],
        rows: rows.rows,
      };
    }

    case 'payments': {
      const rows = await db.query(
        `SELECT sp.payment_method, COUNT(*)::int AS transaction_count, COALESCE(SUM(sp.amount), 0)::numeric(14,2) AS total_amount
         FROM sale_payments sp JOIN sales s ON s.id = sp.sale_id
         WHERE s.status <> 'cancelled' AND s.sale_date >= $1 AND s.sale_date <= $2
         GROUP BY sp.payment_method ORDER BY total_amount DESC`,
        [range.from, range.to]
      );
      return {
        title: 'Payment Methods Summary (Cash / UPI / Card / Other)',
        range,
        columns: [
          { header: 'Payment Method', key: 'payment_method' },
          { header: 'Transactions', key: 'transaction_count', align: 'right' },
          { header: 'Total Collected', key: 'total_amount', align: 'right' },
        ],
        rows: rows.rows,
      };
    }

    case 'top-slow-products': {
      const dash = await getDashboardData({ preset: range.preset, from: range.fromDateStr, to: range.toDateStr });
      return {
        title: 'Top-Selling & Slow-Moving Products Report',
        range,
        top_selling: dash.top_selling_products,
        slow_moving: dash.slow_moving_products,
        columns: [
          { header: 'Product', key: 'product_name' },
          { header: 'Variant', key: 'variant_name' },
          { header: 'SKU', key: 'sku' },
          { header: 'Units Sold', key: 'units_sold', align: 'right' },
          { header: 'Revenue', key: 'revenue', align: 'right' },
        ],
        rows: dash.top_selling_products,
      };
    }

    case 'gst': {
      const gst = await buildGstReport(range.from, range.to);
      return {
        title: 'GST Return & HSN Summary Report (GSTR-1 / GSTR-3B)',
        range,
        ...gst,
        columns: [
          { header: 'HSN Code', key: 'hsn_code' },
          { header: 'UOM', key: 'unit_code' },
          { header: 'GST %', key: 'gst_rate', align: 'right' },
          { header: 'Qty', key: 'total_qty', align: 'right' },
          { header: 'Taxable Value', key: 'taxable_value', align: 'right' },
          { header: 'CGST', key: 'cgst_amount', align: 'right' },
          { header: 'SGST', key: 'sgst_amount', align: 'right' },
          { header: 'IGST', key: 'igst_amount', align: 'right' },
          { header: 'Total Value', key: 'total_value', align: 'right' },
        ],
        rows: gst.hsn_summary,
      };
    }

    default:
      throw new ValidationError(`Unknown report type: "${reportType}".`);
  }
}

module.exports = {
  resolveDateRange,
  computePeriodFinancials,
  getDashboardData,
  generateReport,
};

