'use strict';

// Accurate Indian GST Return Reporting on PostgreSQL:
// - GSTR-1 B2B & B2CS consolidated rate-wise (both intra-state & inter-state).
// - Credit notes (CDNR & CDNUR) filtered by credit_note_date, not original invoice date.
// - HSN Summary (Table 12) grouped by actual (hsn_code, unit_code, gst_rate).
// - GSTR-3B output tax net of credit notes vs ITC-eligible purchase tax via netTaxHeads.

const db = require('../db/postgres');
const { round2, netTaxHeads } = require('../domain/tax-engine');
const { resolveStateCode } = require('../domain/gst');

async function queryGstTables(from, to) {
  const [b2bRes, b2csRes, cdnrRes, hsnRes, outSumRes, cnSumRes, itcSumRes] = await Promise.all([
    db.query(
      `SELECT
         s.id AS sale_id, s.invoice_number, s.sale_date, s.customer_gstin, s.customer_company_name,
         s.customer_name, s.place_of_supply, s.grand_total AS invoice_value, si.gst_rate,
         SUM(si.taxable_amount)::numeric(14,2) AS taxable_value,
         SUM(si.cgst_amount)::numeric(14,2) AS cgst_amount,
         SUM(si.sgst_amount)::numeric(14,2) AS sgst_amount,
         SUM(si.igst_amount)::numeric(14,2) AS igst_amount
       FROM sales s JOIN sale_items si ON si.sale_id = s.id
       WHERE s.status <> 'cancelled' AND s.customer_gstin <> '' AND s.sale_date >= $1 AND s.sale_date <= $2
       GROUP BY s.id, s.invoice_number, s.sale_date, s.customer_gstin, s.customer_company_name,
                s.customer_name, s.place_of_supply, s.grand_total, si.gst_rate
       ORDER BY s.sale_date ASC, s.invoice_number ASC`,
      [from, to]
    ),
    db.query(
      `SELECT
         s.place_of_supply, s.is_inter_state, si.gst_rate,
         SUM(si.taxable_amount)::numeric(14,2) AS taxable_value,
         SUM(si.cgst_amount)::numeric(14,2) AS cgst_amount,
         SUM(si.sgst_amount)::numeric(14,2) AS sgst_amount,
         SUM(si.igst_amount)::numeric(14,2) AS igst_amount
       FROM sales s JOIN sale_items si ON si.sale_id = s.id
       WHERE s.status <> 'cancelled' AND (s.customer_gstin IS NULL OR s.customer_gstin = '')
         AND s.sale_date >= $1 AND s.sale_date <= $2
       GROUP BY s.place_of_supply, s.is_inter_state, si.gst_rate ORDER BY si.gst_rate ASC`,
      [from, to]
    ),
    db.query(
      `SELECT
         cn.credit_note_number, cn.credit_note_date, cn.original_invoice_number,
         cn.customer_name, cn.customer_gstin, cn.place_of_supply,
         cn.taxable_amount, cn.cgst_amount, cn.sgst_amount, cn.igst_amount, cn.total_amount,
         CASE WHEN cn.customer_gstin <> '' THEN 'CDNR' ELSE 'CDNUR' END AS table_type
       FROM credit_notes cn WHERE cn.credit_note_date >= $1 AND cn.credit_note_date <= $2
       ORDER BY cn.credit_note_date ASC`,
      [from, to]
    ),
    db.query(
      `SELECT
         COALESCE(NULLIF(si.hsn_code, ''), 'UNSPECIFIED') AS hsn_code, si.unit_code, si.gst_rate,
         SUM(si.quantity)::numeric(14,3) AS total_qty,
         SUM(si.taxable_amount)::numeric(14,2) AS taxable_value,
         SUM(si.cgst_amount)::numeric(14,2) AS cgst_amount,
         SUM(si.sgst_amount)::numeric(14,2) AS sgst_amount,
         SUM(si.igst_amount)::numeric(14,2) AS igst_amount,
         SUM(si.line_total)::numeric(14,2) AS total_value
       FROM sale_items si JOIN sales s ON s.id = si.sale_id
       WHERE s.status <> 'cancelled' AND s.sale_date >= $1 AND s.sale_date <= $2
       GROUP BY COALESCE(NULLIF(si.hsn_code, ''), 'UNSPECIFIED'), si.unit_code, si.gst_rate
       ORDER BY hsn_code ASC, si.gst_rate ASC`,
      [from, to]
    ),
    db.query(
      `SELECT COALESCE(SUM(taxable_amount),0)::numeric(14,2) AS taxable, COALESCE(SUM(cgst_amount),0)::numeric(14,2) AS cgst,
              COALESCE(SUM(sgst_amount),0)::numeric(14,2) AS sgst, COALESCE(SUM(igst_amount),0)::numeric(14,2) AS igst
       FROM sales WHERE status <> 'cancelled' AND sale_date >= $1 AND sale_date <= $2`,
      [from, to]
    ),
    db.query(
      `SELECT COALESCE(SUM(taxable_amount),0)::numeric(14,2) AS taxable, COALESCE(SUM(cgst_amount),0)::numeric(14,2) AS cgst,
              COALESCE(SUM(sgst_amount),0)::numeric(14,2) AS sgst, COALESCE(SUM(igst_amount),0)::numeric(14,2) AS igst
       FROM credit_notes WHERE credit_note_date >= $1 AND credit_note_date <= $2`,
      [from, to]
    ),
    db.query(
      `SELECT COALESCE(SUM(taxable_amount),0)::numeric(14,2) AS taxable, COALESCE(SUM(cgst_amount),0)::numeric(14,2) AS cgst,
              COALESCE(SUM(sgst_amount),0)::numeric(14,2) AS sgst, COALESCE(SUM(igst_amount),0)::numeric(14,2) AS igst
       FROM purchases WHERE status NOT IN ('draft', 'ordered', 'cancelled') AND itc_eligible = TRUE AND purchase_date >= $1 AND purchase_date <= $2`,
      [from, to]
    ),
  ]);
  return { b2bRes, b2csRes, cdnrRes, hsnRes, outSumRes, cnSumRes, itcSumRes };
}

async function buildGstReport(from, to) {
  const { b2bRes, b2csRes, cdnrRes, hsnRes, outSumRes, cnSumRes, itcSumRes } = await queryGstTables(from, to);

  const outRaw = outSumRes.rows[0];
  const cnRaw = cnSumRes.rows[0];
  const itcRaw = itcSumRes.rows[0];

  const netOutput = {
    taxable: round2(Number(outRaw.taxable) - Number(cnRaw.taxable)),
    cgst: round2(Math.max(0, Number(outRaw.cgst) - Number(cnRaw.cgst))),
    sgst: round2(Math.max(0, Number(outRaw.sgst) - Number(cnRaw.sgst))),
    igst: round2(Math.max(0, Number(outRaw.igst) - Number(cnRaw.igst))),
  };
  const inputItc = {
    taxable: round2(itcRaw.taxable),
    cgst: round2(itcRaw.cgst),
    sgst: round2(itcRaw.sgst),
    igst: round2(itcRaw.igst),
  };

  const gstr3bNetting = netTaxHeads(netOutput, inputItc);

  const b2bByCtin = new Map();
  for (const row of b2bRes.rows) {
    if (!b2bByCtin.has(row.customer_gstin)) b2bByCtin.set(row.customer_gstin, new Map());
    const invMap = b2bByCtin.get(row.customer_gstin);
    if (!invMap.has(row.invoice_number)) {
      const dt = new Date(row.sale_date);
      const idt = `${String(dt.getDate()).padStart(2, '0')}-${String(dt.getMonth() + 1).padStart(2, '0')}-${dt.getFullYear()}`;
      invMap.set(row.invoice_number, {
        inum: row.invoice_number,
        idt,
        val: round2(row.invoice_value),
        pos: resolveStateCode(row.place_of_supply) || row.customer_gstin.slice(0, 2),
        rchrg: 'N',
        inv_typ: 'R',
        itms: [],
      });
    }
    const inv = invMap.get(row.invoice_number);
    inv.itms.push({
      num: inv.itms.length + 1,
      itm_det: {
        rt: Number(row.gst_rate),
        txval: round2(row.taxable_value),
        iamt: round2(row.igst_amount),
        camt: round2(row.cgst_amount),
        samt: round2(row.sgst_amount),
        csamt: 0,
      },
    });
  }

  const gstr1PortalB2b = [...b2bByCtin.entries()].map(([ctin, invMap]) => ({
    ctin,
    inv: [...invMap.values()],
  }));

  return {
    b2b: b2bRes.rows,
    b2cs: b2csRes.rows,
    credit_notes: cdnrRes.rows,
    hsn_summary: hsnRes.rows,
    gstr3b_summary: {
      output_tax_net_of_credit_notes: netOutput,
      eligible_itc: inputItc,
      tax_payable: gstr3bNetting.net,
      itc_carried_forward: gstr3bNetting.creditCarried,
    },
    gstr1_b2b_portal_json: gstr1PortalB2b,
  };
}

module.exports = { buildGstReport };

