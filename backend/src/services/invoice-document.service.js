'use strict';

// Customer-safe A4 GST Tax Invoice PDF & 58mm/80mm Thermal Receipt renderer.
// STRICT PRIVACY INVARIANT: Never includes purchase_price, unit_cost_at_sale, or profit.

const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function generateUpiQrBuffer(upiVpa, shopName, amount, invoiceNumber) {
  if (!upiVpa || Number(amount) <= 0) return null;
  const upiUri = `upi://pay?pa=${encodeURIComponent(upiVpa)}&pn=${encodeURIComponent(shopName || 'Store')}&am=${Number(amount).toFixed(2)}&cu=INR&tn=${encodeURIComponent(invoiceNumber)}`;
  return QRCode.toBuffer(upiUri, { width: 110, margin: 1 });
}

async function generateSaleInvoicePdf(sale, shop) {
  const tpl = shop.invoice_template_config || {};
  const qrBuf = tpl.showUpiQr !== false && shop.upi_vpa
    ? await generateUpiQrBuffer(shop.upi_vpa, shop.shop_name, sale.balance_due > 0 ? sale.balance_due : sale.grand_total, sale.invoice_number)
    : null;

  return new Promise((resolve, reject) => {
    const chunks = [];
    const doc = new PDFDocument({ size: tpl.paperSize === 'a5' ? 'A5' : 'A4', margin: 32 });
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width - 64;
    doc.font('Helvetica-Bold').fontSize(15).text(shop.legal_name || shop.shop_name || 'Retail Store', 32, 32);
    doc.font('Helvetica').fontSize(9);
    const addr = [shop.address_line1, shop.address_line2, shop.city, shop.state, shop.pincode].filter(Boolean).join(', ');
    if (addr) doc.text(addr);
    if (shop.phone) doc.text(`Phone: ${shop.phone}${shop.email ? `  |  Email: ${shop.email}` : ''}`);
    if (shop.gst_enabled && shop.gstin) doc.font('Helvetica-Bold').text(`GSTIN: ${shop.gstin}`);

    doc.font('Helvetica-Bold').fontSize(12).text(shop.gst_enabled ? 'TAX INVOICE' : 'RETAIL INVOICE', 32, 32, { width: pageW, align: 'right' });
    doc.font('Helvetica').fontSize(9)
      .text(`Invoice No: ${sale.invoice_number}`, 32, 50, { width: pageW, align: 'right' })
      .text(`Date: ${new Date(sale.sale_date).toLocaleString('en-IN')}`, { width: pageW, align: 'right' })
      .text(`Status: ${String(sale.payment_status || '').toUpperCase()}`, { width: pageW, align: 'right' });

    const boxY = Math.max(doc.y + 10, 105);
    doc.moveTo(32, boxY).lineTo(32 + pageW, boxY).strokeColor('#cbd5e1').stroke();
    doc.font('Helvetica-Bold').fontSize(9).text('Bill To:', 32, boxY + 6);
    doc.font('Helvetica').fontSize(9).text(sale.customer_company_name || sale.customer_name || 'Walk-in Customer', 32, boxY + 18);
    if (sale.customer_phone) doc.text(`Phone: ${sale.customer_phone}`);
    if (sale.customer_gstin) doc.text(`Buyer GSTIN: ${sale.customer_gstin}`);
    if (sale.place_of_supply) doc.text(`Place of Supply: ${sale.place_of_supply}`);

    renderInvoiceItemsAndTotals(doc, sale, shop, tpl, qrBuf, pageW, Math.max(doc.y + 10, boxY + 58));
    doc.end();
  });
}

function renderInvoiceItemsAndTotals(doc, sale, shop, tpl, qrBuf, pageW, startY) {
  let y = startY;
  doc.rect(32, y, pageW, 18).fill('#0f6b4e');
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8);
  doc.text('#', 36, y + 5, { width: 18 });
  doc.text('Item / Variant', 56, y + 5, { width: 165 });
  doc.text('HSN', 224, y + 5, { width: 45 });
  doc.text('Qty', 270, y + 5, { width: 38, align: 'right' });
  doc.text('Rate', 312, y + 5, { width: 52, align: 'right' });
  doc.text('Disc', 368, y + 5, { width: 45, align: 'right' });
  doc.text('GST%', 416, y + 5, { width: 36, align: 'right' });
  doc.text('Total', 455, y + 5, { width: pageW - 427, align: 'right' });
  doc.fillColor('#14181f').font('Helvetica').fontSize(8);

  y += 22;
  (sale.items || []).forEach((it, idx) => {
    if (y > doc.page.height - 140) { doc.addPage(); y = 40; }
    const label = it.variant_name && it.variant_name !== 'Default' ? `${it.product_name} (${it.variant_name})` : it.product_name;
    doc.text(String(idx + 1), 36, y, { width: 18 });
    doc.text(label, 56, y, { width: 165 });
    doc.text(it.hsn_code || '-', 224, y, { width: 45 });
    doc.text(`${Number(it.quantity)} ${it.unit_code || ''}`, 270, y, { width: 38, align: 'right' });
    doc.text(Number(it.unit_price).toFixed(2), 312, y, { width: 52, align: 'right' });
    doc.text(Number(it.line_discount_amount || 0).toFixed(2), 368, y, { width: 45, align: 'right' });
    doc.text(`${Number(it.gst_rate || 0)}%`, 416, y, { width: 36, align: 'right' });
    doc.text(Number(it.line_total).toFixed(2), 455, y, { width: pageW - 427, align: 'right' });
    y += 16;
  });

  doc.moveTo(32, y + 2).lineTo(32 + pageW, y + 2).strokeColor('#cbd5e1').stroke();
  y += 10;

  if (qrBuf) {
    doc.image(qrBuf, 32, y, { width: 76, height: 76 });
    doc.fontSize(7).text(`Scan to Pay (${shop.upi_vpa})`, 32, y + 78, { width: 110 });
  }

  const sumX = 330, sumW = pageW - 298;
  const printRow = (lbl, val, bold = false) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 10 : 8.5);
    doc.text(lbl, sumX, y, { width: 110 });
    doc.text(`Rs. ${Number(val || 0).toFixed(2)}`, sumX + 110, y, { width: sumW - 110, align: 'right' });
    y += bold ? 15 : 12;
  };

  printRow('Taxable Value:', sale.taxable_amount);
  if (Number(sale.total_discount) > 0) printRow('Total Discount:', -Number(sale.total_discount));
  if (sale.is_inter_state) printRow('IGST:', sale.igst_amount);
  else { printRow('CGST:', sale.cgst_amount); printRow('SGST:', sale.sgst_amount); }
  if (Number(sale.round_off) !== 0) printRow('Round Off:', sale.round_off);
  printRow('Grand Total:', sale.grand_total, true);
  printRow('Amount Paid:', sale.paid_amount);
  if (Number(sale.change_returned) > 0) printRow('Cash Change:', sale.change_returned);
  if (Number(sale.balance_due) > 0) printRow('Balance Due:', sale.balance_due, true);

  y += 14;
  doc.font('Helvetica').fontSize(8).fillColor('#525866');
  if (tpl.termsAndConditions) doc.text(`Terms: ${tpl.termsAndConditions}`, 32, y, { width: pageW });
  if (tpl.footerText) doc.moveDown(0.5).font('Helvetica-Bold').text(tpl.footerText, { align: 'center' });
}

function buildThermalReceiptHtml(sale, shop, width = '80mm') {
  const tpl = shop.invoice_template_config || {};
  const paperWidth = width === '58mm' ? '58mm' : (tpl.thermalWidth === '58mm' ? '58mm' : '80mm');
  const rowsHtml = (sale.items || [])
    .map((it) => {
      const label = it.variant_name && it.variant_name !== 'Default' ? `${it.product_name} (${it.variant_name})` : it.product_name;
      return `<tr><td colspan="3" style="padding-top:4px;font-weight:600;">${escapeHtml(label)}</td></tr>
      <tr><td>${Number(it.quantity)} x ${Number(it.unit_price).toFixed(2)}</td>
      <td align="right">${Number(it.gst_rate)}%</td>
      <td align="right">${Number(it.line_total).toFixed(2)}</td></tr>`;
    })
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(sale.invoice_number)}</title>
<style>@page{size:${paperWidth} auto;margin:2mm;}body{font-family:'Courier New',monospace;width:${paperWidth};margin:0 auto;font-size:11px;color:#000;}.c{text-align:center;}.hr{border-top:1px dashed #000;margin:6px 0;}table{width:100%;border-collapse:collapse;font-size:11px;}</style></head><body>
<div class="c"><b>${escapeHtml(shop.shop_name)}</b><div>${escapeHtml([shop.address_line1, shop.city].filter(Boolean).join(', '))}</div>${shop.gst_enabled && shop.gstin ? `<div>GSTIN: ${escapeHtml(shop.gstin)}</div>` : ''}</div>
<div class="hr"></div><div>Bill: <b>${escapeHtml(sale.invoice_number)}</b> | ${escapeHtml(new Date(sale.sale_date).toLocaleString('en-IN'))}</div>
<div>Customer: ${escapeHtml(sale.customer_name || 'Walk-in')}</div><div class="hr"></div>
<table><tbody>${rowsHtml}</tbody></table><div class="hr"></div>
<table>
<tr><td>Taxable</td><td align="right">Rs.${Number(sale.taxable_amount).toFixed(2)}</td></tr>
${Number(sale.total_discount) > 0 ? `<tr><td>Discount</td><td align="right">-Rs.${Number(sale.total_discount).toFixed(2)}</td></tr>` : ''}
<tr><td>GST</td><td align="right">Rs.${Number(sale.tax_amount).toFixed(2)}</td></tr>
<tr style="font-weight:700;font-size:13px;"><td>TOTAL</td><td align="right">Rs.${Number(sale.grand_total).toFixed(2)}</td></tr>
<tr><td>Paid (${escapeHtml(sale.primary_payment_method)})</td><td align="right">Rs.${Number(sale.paid_amount).toFixed(2)}</td></tr>
${Number(sale.change_returned) > 0 ? `<tr><td>Change</td><td align="right">Rs.${Number(sale.change_returned).toFixed(2)}</td></tr>` : ''}
${Number(sale.balance_due) > 0 ? `<tr><td>Balance Due</td><td align="right">Rs.${Number(sale.balance_due).toFixed(2)}</td></tr>` : ''}
</table><div class="hr"></div><div class="c">${escapeHtml(tpl.footerText || 'Thank you!')}</div></body></html>`;
}

module.exports = { generateSaleInvoicePdf, buildThermalReceiptHtml };

