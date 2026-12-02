'use strict';

const PDFDocument = require('pdfkit');
const ExcelJS = require('exceljs');

async function exportReportToExcel(title, columns = [], rows = [], summary = {}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(String(title || 'Report').slice(0, 30));

  ws.addRow([title]);
  ws.getRow(1).font = { bold: true, size: 13 };
  ws.addRow([`Generated: ${new Date().toLocaleString('en-IN')}`]);
  ws.addRow([]);

  if (summary && Object.keys(summary).length > 0) {
    for (const [k, v] of Object.entries(summary)) {
      if (typeof v !== 'object') ws.addRow([k, v]);
    }
    ws.addRow([]);
  }

  const headerRow = ws.addRow(columns.map((c) => c.header));
  headerRow.font = { bold: true };
  rows.forEach((r) => {
    ws.addRow(columns.map((c) => (r[c.key] !== undefined && r[c.key] !== null ? r[c.key] : '')));
  });

  columns.forEach((c, idx) => {
    ws.getColumn(idx + 1).width = c.width || 18;
  });

  return wb.xlsx.writeBuffer();
}

async function exportReportToPdf(title, shopName, dateLabel, columns = [], rows = [], summary = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const doc = new PDFDocument({ size: 'A4', layout: columns.length > 6 ? 'landscape' : 'portrait', margin: 30 });
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width - 60;
    doc.font('Helvetica-Bold').fontSize(14).text(shopName || 'Retail Store', 30, 30);
    doc.font('Helvetica-Bold').fontSize(11).text(title, 30, 48);
    doc.font('Helvetica').fontSize(8.5).fillColor('#525866').text(`Period: ${dateLabel}  |  Generated: ${new Date().toLocaleString('en-IN')}`, 30, 64);
    doc.fillColor('#14181f');

    let y = 84;
    if (summary && Object.keys(summary).length > 0) {
      const pairs = Object.entries(summary)
        .filter(([, v]) => typeof v !== 'object')
        .map(([k, v]) => `${k}: ${v}`);
      if (pairs.length) {
        doc.font('Helvetica-Bold').fontSize(8.5).text(pairs.join('   |   '), 30, y, { width: pageW });
        y = doc.y + 10;
      }
    }

    const colW = pageW / Math.max(1, columns.length);
    const drawHeader = (posY) => {
      doc.rect(30, posY, pageW, 18).fill('#0f6b4e');
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8);
      columns.forEach((col, i) => {
        doc.text(col.header, 34 + i * colW, posY + 5, { width: colW - 8, align: col.align || 'left', lineBreak: false });
      });
      doc.fillColor('#14181f').font('Helvetica').fontSize(8);
      return posY + 22;
    };

    y = drawHeader(y);
    rows.forEach((row) => {
      if (y > doc.page.height - 45) {
        doc.addPage();
        y = drawHeader(30);
      }
      columns.forEach((col, i) => {
        const val = row[col.key] !== undefined && row[col.key] !== null ? String(row[col.key]) : '';
        doc.text(val.slice(0, 36), 34 + i * colW, y, { width: colW - 8, align: col.align || 'left', lineBreak: false });
      });
      y += 14;
    });

    doc.end();
  });
}

function csvEscape(val) {
  if (val === null || val === undefined) return '';
  const s = typeof val === 'object' ? JSON.stringify(val) : String(val);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function exportReportToCsv(columns = [], rows = []) {
  const headerLine = columns.map((c) => csvEscape(c.header)).join(',');
  const dataLines = rows.map((r) => columns.map((c) => csvEscape(r[c.key])).join(','));
  return [headerLine, ...dataLines].join('\n') + '\n';
}

module.exports = { exportReportToExcel, exportReportToPdf, exportReportToCsv };
