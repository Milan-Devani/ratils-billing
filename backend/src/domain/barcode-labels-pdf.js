'use strict';

const PDFDocument = require('pdfkit');
const { renderCode128Png } = require('./barcodes');

const mmToPt = (mm) => (mm * 72) / 25.4;

const LABEL_LAYOUTS = {
  '38x25mm': { mode: 'roll', labelW: mmToPt(38), labelH: mmToPt(25), cols: 2, gapX: mmToPt(2), gapY: mmToPt(2), margin: mmToPt(2) },
  '50x25mm': { mode: 'roll', labelW: mmToPt(50), labelH: mmToPt(25), cols: 1, gapX: 0, gapY: mmToPt(2), margin: mmToPt(2) },
  a4_40: { mode: 'a4', pageW: 595.28, pageH: 841.89, cols: 4, rows: 10, labelW: mmToPt(48.5), labelH: mmToPt(25.4), gapX: mmToPt(2), gapY: mmToPt(2), marginX: mmToPt(5), marginY: mmToPt(12) },
  a4_65: { mode: 'a4', pageW: 595.28, pageH: 841.89, cols: 5, rows: 13, labelW: mmToPt(38.1), labelH: mmToPt(21.2), gapX: mmToPt(2), gapY: mmToPt(1.5), marginX: mmToPt(5), marginY: mmToPt(10) },
};

async function generateBarcodeLabelsPdf(items = [], config = {}, shopSettings = {}) {
  const layoutKey = LABEL_LAYOUTS[config.layout] ? config.layout : '38x25mm';
  const layout = LABEL_LAYOUTS[layoutKey];
  const expanded = [];
  for (const entry of items) {
    const copies = Math.min(Math.max(1, parseInt(entry.copies ?? entry.quantity ?? 1, 10)), 500);
    for (let i = 0; i < copies; i += 1) expanded.push(entry);
  }
  if (!expanded.length) throw new Error('At least one label item is required.');

  const pngCache = new Map();
  for (const item of expanded) {
    if (!pngCache.has(item.barcode)) {
      const png = await renderCode128Png(item.barcode, { height: 8, scale: 2, includeText: true });
      pngCache.set(item.barcode, png);
    }
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    const pageW = layout.mode === 'a4'
      ? layout.pageW
      : layout.margin * 2 + layout.cols * layout.labelW + (layout.cols - 1) * layout.gapX;
    const pageH = layout.mode === 'a4' ? layout.pageH : layout.margin * 2 + layout.labelH;

    const doc = new PDFDocument({ size: [pageW, pageH], margin: 0, autoFirstPage: true });
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const perPage = layout.mode === 'a4' ? layout.cols * layout.rows : layout.cols;
    expanded.forEach((item, index) => {
      if (index > 0 && index % perPage === 0) {
        doc.addPage({ size: [pageW, pageH], margin: 0 });
      }
      const posInPage = index % perPage;
      const col = posInPage % layout.cols;
      const row = Math.floor(posInPage / layout.cols);
      const startX = (layout.marginX ?? layout.margin) + col * (layout.labelW + layout.gapX);
      const startY = (layout.marginY ?? layout.margin) + row * (layout.labelH + layout.gapY);

      let cursorY = startY + 3;
      const padX = 4;
      const innerW = layout.labelW - padX * 2;

      if (config.showShopName !== false && shopSettings.shop_name) {
        doc.font('Helvetica-Bold').fontSize(6.5).text(String(shopSettings.shop_name).slice(0, 28), startX + padX, cursorY, {
          width: innerW,
          align: 'center',
          lineBreak: false,
        });
        cursorY += 8;
      }

      if (config.showProductName !== false) {
        const title = config.showVariantAttributes !== false && item.variant_name && item.variant_name !== 'Default'
          ? `${item.product_name} (${item.variant_name})`
          : item.product_name;
        doc.font('Helvetica').fontSize(6.5).text(String(title || '').slice(0, 34), startX + padX, cursorY, {
          width: innerW,
          align: 'center',
          lineBreak: false,
        });
        cursorY += 8;
      }

      const png = pngCache.get(item.barcode);
      const barH = Math.max(18, layout.labelH - (cursorY - startY) - 14);
      doc.image(png, startX + padX + 2, cursorY, { width: innerW - 4, height: barH });
      cursorY += barH + 1;

      const priceParts = [];
      if (config.showMrp !== false && Number(item.mrp) > Number(item.selling_price)) {
        priceParts.push(`MRP Rs.${Number(item.mrp).toFixed(0)}`);
      }
      if (config.showSellingPrice !== false) {
        priceParts.push(`Rs.${Number(item.selling_price || 0).toFixed(2)}`);
      }
      if (priceParts.length) {
        doc.font('Helvetica-Bold').fontSize(6.5).text(priceParts.join('  '), startX + padX, cursorY, {
          width: innerW,
          align: 'center',
          lineBreak: false,
        });
      }
    });

    doc.end();
  });
}

module.exports = { generateBarcodeLabelsPdf, LABEL_LAYOUTS };
