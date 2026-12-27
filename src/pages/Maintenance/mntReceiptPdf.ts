// V_33.0 — the maintenance receipt as a real PDF file (download), the same
// content as the on-screen receipt. jsPDF + the ₹ font, loaded on demand.
import type { MntReceipt } from '../../services/maintenanceService';
import { rs, dateLabel, monthLabel, MODE_LABEL, wingLabel } from './mntUi';

export async function downloadReceiptPdf(r: MntReceipt): Promise<void> {
  const [{ default: jsPDF }, { default: autoTable }, { useRupeeFont, RUPEE_FONT }] = await Promise.all([
    import('jspdf'), import('jspdf-autotable'), import('../../utils/pdfRupeeFont'),
  ]);
  const doc = new jsPDF({ unit: 'pt', format: 'a5' });
  // eslint-disable-next-line react-hooks/rules-of-hooks -- not a React hook, a jsPDF font helper
  useRupeeFont(doc);
  const W = doc.internal.pageSize.getWidth();
  let y = 40;
  doc.setFont(RUPEE_FONT, 'bold'); doc.setFontSize(18); doc.setTextColor('#0f766e'); doc.text('Dream Group', 32, y);
  doc.setFontSize(10); doc.setTextColor('#111827'); doc.text(`Maintenance receipt${r.historical ? ' · from paper register' : ''}`, 32, y + 16);
  doc.setFont(RUPEE_FONT, 'normal'); doc.text(`Receipt no. ${r.receipt_no}`, W - 32, y, { align: 'right' }); doc.text(dateLabel(r.date), W - 32, y + 16, { align: 'right' });
  y += 30; doc.setDrawColor('#0f766e'); doc.setLineWidth(1.5); doc.line(32, y, W - 32, y); y += 22;
  if (r.status === 'reversed') { doc.setTextColor('#b91c1c'); doc.setFont(RUPEE_FONT, 'bold'); doc.text(`REVERSED${r.reverse_reason ? ` — ${r.reverse_reason}` : ''}`, 32, y); doc.setTextColor('#111827'); y += 18; }
  const rows: [string, string][] = [
    ['Customer', r.customer_name ?? '—'],
    ['Flat', `${r.building_name}, ${r.wing_name ? `${wingLabel(r.wing_name)}, ` : ''}Flat ${r.flat_number}`],
    ['Amount', rs(r.amount)],
    ['Mode', `${MODE_LABEL[r.mode] ?? r.mode}${r.reference ? ` · ${r.reference}` : ''}`],
  ];
  autoTable(doc, { startY: y, body: rows, theme: 'plain', styles: { font: RUPEE_FONT, fontSize: 10, cellPadding: 3 }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 90 } }, margin: { left: 32, right: 32 } });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  if (r.allocation.length) {
    autoTable(doc, {
      startY: y, head: [['Settled', 'Amount']], body: r.allocation.map((a) => [a.month ? monthLabel(a.month) : a.label, rs(a.amount)]),
      styles: { font: RUPEE_FONT, fontSize: 9.5 }, headStyles: { fillColor: '#0f766e' }, columnStyles: { 1: { halign: 'right' } }, margin: { left: 32, right: 32 },
      didParseCell: (c) => { if (c.column.index === 1) c.cell.styles.halign = 'right'; },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
  }
  autoTable(doc, { startY: y, body: [['Remaining due', rs(r.remaining_due)], ['Advance available', rs(r.credit)], ['Collected by', r.collector ?? '—']], theme: 'grid',
    styles: { font: RUPEE_FONT, fontSize: 10 }, columnStyles: { 0: { fontStyle: 'bold' }, 1: { halign: 'right' } }, margin: { left: 32, right: 32 } });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 16;
  if (r.note) { doc.setFontSize(9.5); doc.text(`Note: ${r.note}`, 32, y); y += 14; }
  doc.setFontSize(8.5); doc.setTextColor('#6b7280'); doc.text('Maintenance only — separate from flat purchase instalments.', 32, y);
  doc.save(`Maintenance-receipt-${r.receipt_no}.pdf`);
}
