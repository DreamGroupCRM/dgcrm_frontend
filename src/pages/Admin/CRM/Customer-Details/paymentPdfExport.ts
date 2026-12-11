// ==========================================
// DREAM GROUP - PAYMENT HISTORY / SCHEDULE PDF EXPORT
// ==========================================
// Same jsPDF + jspdf-autotable stack every other PDF export in this app
// uses (see ../../CustomizeScheme/schemePdfExport.ts, ../../Reports/
// dashboardExport.ts) — A4 portrait, 40pt margins, autoTable 'grid' theme.
// "Rs." not "₹" inside the PDF body for the same reason schemePdfExport.ts
// documents: jsPDF's bundled base-14 helvetica has no ₹ glyph.
//
// exportPaymentSchedulePdf's input (CustomerSchemeData) is exactly what
// fetchCustomerScheme already returns for the "Show Scheme" page — no new
// backend endpoint needed, this just renders the same numbers as a PDF.
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CustomerSchemeData, CustomerPaymentRecord, Customer, PaymentReceipt } from '../../../../types/index';
import { paymentForLabel } from '../../../../services/paymentService';
import { toLocalYmd } from '../../../../utils';
import { drawBrandHeader } from '../../../../utils/pdfBrand';
import { combineEmiBooster, combineAligned, mergeStatusLabels } from '../../../../utils/scheduleCombine';

const rupee = (n: number): string => `Rs. ${Math.round(n || 0).toLocaleString('en-IN')}`;
// jsPDF's helvetica has no ₹ glyph — a label carrying one (e.g. "1st EMI's
// (₹ 20,000 x 24)") came out letter-spaced and garbled. Use "Rs." instead.
const pdfText = (s: string): string => s.replace(/(Rs\.\s*)?₹\s?/g, 'Rs. ');
// Before / After Possession totals get their own colour band.
const TOTAL_A_FILL: [number, number, number] = [219, 234, 254];  // light blue
const TOTAL_A_TEXT: [number, number, number] = [30, 64, 175];
const TOTAL_B_FILL: [number, number, number] = [220, 252, 231];  // light green
const TOTAL_B_TEXT: [number, number, number] = [22, 101, 52];
const GRAND_FILL: [number, number, number] = [254, 243, 199];    // light amber
// V_29.0 (C4) — the brand's dark teal for PDF header bars / table heads.
const PDF_BRAND: [number, number, number] = [15, 94, 89];
const GRAND_TEXT: [number, number, number] = [146, 64, 14];

const formatDMY = (iso: string | null | undefined): string => {
  if (!iso) return '—';
  const [y, m, d] = toLocalYmd(iso).split('-');
  return y && m && d ? `${d}/${m}/${y}` : '—';
};

const fullCustomerName = (c: { name?: string | null; middle_name?: string | null; last_name?: string | null; customer_code?: string }): string =>
  [c.name, c.middle_name, c.last_name].filter(Boolean).join(' ') || c.customer_code || '—';

// ── Payment Schedule PDF (matches the reference "EMI SCHEDULE" PDF) ──────
// V_29.0 (18 Nov) — `statuses` (optional): one label per schedule row, Before
// Possession rows first and then After Possession, e.g. "Paid" / "Unpaid".
// When given, the schedule tables get a Status column.
export async function exportPaymentSchedulePdf(data: CustomerSchemeData, statuses?: string[]): Promise<void> {
  // V_31.0 — Before Possession, a same-date EMI + Booster is one row (as on
  // screen); their status labels are combined the same way.
  {
    const lenA = data.scheduleA.length;
    const combinedA = combineEmiBooster(data.scheduleA, { renumber: true });
    if (statuses && statuses.length > 0) {
      statuses = [...combineAligned(statuses.slice(0, lenA), combinedA.map, mergeStatusLabels), ...statuses.slice(lenA)];
    }
    data = { ...data, scheduleA: combinedA.rows };
  }
  const c = data.customer;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const marginX = 40;
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = await drawBrandHeader(doc, marginX, 28) + 4;

  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text('EMI Scheme and Schedule', pageWidth / 2, y, { align: 'center' });
  y += 26;

  autoTable(doc, {
    startY: y,
    body: [
      ['Name', fullCustomerName(c), 'Address', c.address || '—'],
      ['Building', [c.building_name, c.wing_name].filter(Boolean).join(' / ') || '—', 'Email', c.email || '—'],
      ['Mobile No.', c.mobile_number || '—', 'Total Flat Cost', rupee(c.flat_amount)],
      // V_29.0 (J4) — the building's location.
      ...(c.building_location ? [['Location', c.building_location, '', '']] : []),
    ],
    theme: 'grid',
    styles: { fontSize: 9.5, cellPadding: 7, lineColor: [203, 213, 225], lineWidth: 0.75 },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 80 }, 1: { cellWidth: 175 },
      2: { fontStyle: 'bold', cellWidth: 80 }, 3: { cellWidth: 175 },
    },
    margin: { left: marginX, right: marginX },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = (doc as any).lastAutoTable.finalY + 26;

  // (Total Flat Cost is already in the details table above — not repeated.)

  const summaryTable = (heading: string, rows: CustomerSchemeData['summaryA'], total: number, totalLabel: string, fill: [number, number, number], ink: [number, number, number]) => {
    if (y > 680) { doc.addPage(); y = 44; }
    doc.setFontSize(11.5);
    doc.setFont('helvetica', 'bold');
    doc.text(heading, marginX, y);
    y += 10;
    autoTable(doc, {
      startY: y,
      head: [['#', 'Payment Details', 'Amount (Rs.)']],
      // V_31.0 — ₹0 lines (e.g. no Remaining Booking) are left out.
      body: rows.filter((r) => r.amount !== 0).map((r, i) => [String(i + 1), pdfText(r.label), rupee(r.amount)]),
      foot: [[{ content: totalLabel, colSpan: 2, styles: { fontStyle: 'bold' } }, { content: rupee(total), styles: { fontStyle: 'bold' } }]],
      showHead: 'firstPage',
      showFoot: 'lastPage',
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9.5 },
      footStyles: { fillColor: fill, textColor: ink, fontSize: 9.5 },
      styles: { fontSize: 9.5, cellPadding: 6, lineColor: [203, 213, 225], lineWidth: 0.75 },
      columnStyles: { 0: { cellWidth: 24 }, 2: { halign: 'right', cellWidth: 90 } },
      margin: { left: marginX, right: marginX },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    y = (doc as any).lastAutoTable.finalY + 20;
  };

  // Section heading for the A / B summary tables.
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text('EMI Scheme', marginX, y);
  y += 20;
  summaryTable('A) Before Possession', data.summaryA, data.totalA, 'Total (A)', TOTAL_A_FILL, TOTAL_A_TEXT);
  summaryTable('B) After Possession', data.summaryB, data.totalB, 'Total (B)', TOTAL_B_FILL, TOTAL_B_TEXT);

  if (y > 700) { doc.addPage(); y = 44; }
  doc.setFillColor(...GRAND_FILL);
  doc.rect(marginX, y - 13, pageWidth - marginX * 2, 20, 'F');
  doc.setFontSize(11.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...GRAND_TEXT);
  doc.text(`Total Cost of Flat (A + B): ${rupee(data.grandTotal)}`, marginX + 8, y);
  doc.setTextColor(0, 0, 0);

  // ── Full dated schedule — new page, same "A) / B)" split, matching the
  // reference PDF's own page-per-section layout. ────────────────────────
  const emiRowCount = (rows: CustomerSchemeData['scheduleA']) => rows.filter((r) => r.label.includes('EMI')).length;
  const totalMonths = emiRowCount(data.scheduleA) + emiRowCount(data.scheduleB);

  doc.addPage();
  y = 44;
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text('EMI Schedule', marginX, y);
  y += 18;
  doc.setFontSize(11);
  doc.text(`${rupee(c.flat_amount)} for ${c.flat_type || 'this flat'} - ${totalMonths} months`, marginX, y);
  y += 18;

  // Each section's heading and its total appear ONCE: the heading is
  // printed above the table, the header row only on the table's first page
  // and the totals only on its last page (they used to repeat on every page
  // the table ran onto).
  const withStatus = Array.isArray(statuses) && statuses.length > 0;
  const scheduleTable = (rows: CustomerSchemeData['scheduleA'], heading: string, totalLabel: string, total: number, fill: [number, number, number], ink: [number, number, number], extraFootRows: [string, string][] = [], statusOffset = 0) => {
    const span = withStatus ? 4 : 3;
    if (y > 700) { doc.addPage(); y = 44; }
    doc.setFontSize(11.5);
    doc.setFont('helvetica', 'bold');
    doc.text(heading, marginX, y);
    y += 8;
    autoTable(doc, {
      startY: y,
      head: [withStatus ? ['Sr No', 'Inst Date', 'Mode Of Payment', 'Status', 'Amount'] : ['Sr No', 'Inst Date', 'Mode Of Payment', 'Amount']],
      // V_31.0 — ₹0 rows are left out (statuses still matched by position).
      body: rows.map((r, i) => (r.amount === 0 ? null : withStatus
        ? [String(r.sr), formatDMY(r.date), pdfText(r.label), statuses![statusOffset + i] ?? 'Unpaid', rupee(r.amount)]
        : [String(r.sr), formatDMY(r.date), pdfText(r.label), rupee(r.amount)])).filter((row): row is string[] => row !== null),
      foot: [
        [{ content: totalLabel, colSpan: span, styles: { fontStyle: 'bold', fillColor: fill, textColor: ink } }, { content: rupee(total), styles: { fontStyle: 'bold', fillColor: fill, textColor: ink } }],
        ...extraFootRows.map(([label, value]) => [
          { content: label, colSpan: span, styles: { fontStyle: 'bold' as const, fillColor: GRAND_FILL, textColor: GRAND_TEXT } },
          { content: value, styles: { fontStyle: 'bold' as const, fillColor: GRAND_FILL, textColor: GRAND_TEXT } },
        ]),
      ],
      showHead: 'firstPage',
      showFoot: 'lastPage',
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9.5 },
      footStyles: { fontSize: 9.5 },
      styles: { fontSize: 9, cellPadding: 5.5, lineColor: [203, 213, 225], lineWidth: 0.75 },
      columnStyles: withStatus
        ? { 0: { cellWidth: 44 }, 1: { cellWidth: 80 }, 3: { cellWidth: 72, fontStyle: 'bold' }, 4: { halign: 'right', cellWidth: 90 } }
        : { 0: { cellWidth: 44 }, 1: { cellWidth: 80 }, 3: { halign: 'right', cellWidth: 90 } },
      // Paid in green, anything not fully paid in red.
      didParseCell: (cell) => {
        if (!withStatus || cell.section !== 'body' || cell.column.index !== 3) return;
        const v = String(cell.cell.raw);
        cell.cell.styles.textColor = v.startsWith('Paid') ? [4, 120, 87] : v === '—' ? [100, 116, 139] : [220, 38, 38];
      },
      margin: { left: marginX, right: marginX },
      didDrawPage: () => { y = 44; },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    y = (doc as any).lastAutoTable.finalY + 24;
  };

  scheduleTable(data.scheduleA, 'A) Before Possession', 'Total (A)', data.totalA, TOTAL_A_FILL, TOTAL_A_TEXT);
  scheduleTable(data.scheduleB, 'B) After Possession', 'Total (B)', data.totalB, TOTAL_B_FILL, TOTAL_B_TEXT, [['Total (A + B)', rupee(data.grandTotal)]], data.scheduleA.length);

  // ── Terms and Conditions + signature ─────────────────────────────────
  if (y > 620) { doc.addPage(); y = 44; }
  doc.setFontSize(12.5);
  doc.setFont('helvetica', 'bold');
  doc.text('Terms and Conditions', marginX, y);
  y += 18;
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text('Please read the following terms and conditions carefully before proceeding:', marginX, y);
  y += 18;
  const terms = [
    'Stamp Duty and Registration charges will be borne by the purchaser.',
    'Registration of the flat will be done after receiving full payment (A + B).',
    'Extra GST Amount will be Applicable.',
  ];
  terms.forEach((line) => {
    doc.text('•', marginX, y);
    const wrapped = doc.splitTextToSize(line, pageWidth - marginX * 2 - 14);
    doc.text(wrapped, marginX + 14, y);
    y += wrapped.length * 13 + 6;
  });
  y += 10;
  doc.text('I agree to the terms and conditions.', marginX, y);
  y += 30;
  doc.setFont('helvetica', 'bold');
  doc.text('Signature:', marginX, y);

  doc.save(`EMI-Scheme-and-Schedule-${c.customer_code}.pdf`);
}

// ── Payment History PDF (matches the reference "Payments History" PDF) ──
export async function exportPaymentHistoryPdf(
  customer: Customer,
  payments: CustomerPaymentRecord[],
  totalFlatCost: number | null,
  pendingAmount: number | null
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  // V_29.0 — amounts carry the ₹ sign: the embedded font has it (the
  // built-in Helvetica does not, which is why this PDF used to say "Rs.").
  const { useRupeeFont, RUPEE_FONT } = await import('../../../../utils/pdfRupeeFont');
  useRupeeFont(doc);
  // Non-breaking space, so "₹ 1,00,000" never splits over two lines.
  const rupee = (n: number): string => `₹\u00A0${Math.round(n || 0).toLocaleString('en-IN')}`;
  const marginX = 40;
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = await drawBrandHeader(doc, marginX, 24);

  // Header bar — V_29.0 (C4): one dark brand colour that prints cleanly
  // (the old two-tone purple/orange bar printed muddy and clashed).
  doc.setFillColor(...PDF_BRAND);
  doc.rect(marginX, y, pageWidth - marginX * 2, 30, 'F');
  doc.setFontSize(12.5);
  doc.setFont(RUPEE_FONT, 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text(`Payments History - Total Transaction (${payments.length})`, marginX + 10, y + 20);
  doc.setTextColor(0, 0, 0);
  y += 50;

  const flatLine = [customer.building_name, customer.wing_name, customer.flat_no].filter(Boolean).join(' / ');
  autoTable(doc, {
    startY: y,
    body: [
      ['Name', customer.customer_name || '—', 'Address', customer.address || '—'],
      ['Building', flatLine || '—', 'Email', customer.email || '—'],
      ['Mobile No.', customer.mobile_number || '—', 'Total Flat Cost', totalFlatCost != null ? rupee(totalFlatCost) : '—'],
      [customer.location ? 'Location' : '', customer.location || '', 'Pending Amount', pendingAmount != null ? rupee(pendingAmount) : '—'],
    ],
    theme: 'plain',
    styles: { font: RUPEE_FONT, fontSize: 9.5, cellPadding: 4 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 80 }, 1: { cellWidth: 175 }, 2: { fontStyle: 'bold', cellWidth: 90 }, 3: { cellWidth: 165 } },
    margin: { left: marginX, right: marginX },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = (doc as any).lastAutoTable.finalY + 16;

  const grandTotal = payments.reduce((s, p) => s + p.amount, 0);

  autoTable(doc, {
    startY: y,
    head: [['Rec Number', 'Installment Date', 'Received Date', 'Mode Of Payment', 'Payment For', 'Amount', 'Company', 'Status']],
    body: payments.map((p) => {
      // Extra Pay is its own payment, separate from EMIs — showing the
      // stored inst_date here would misleadingly read as "this
      // installment is paid."
      const isExtraPay = p.payment_tag === 'Extra Pay';
      return [
        p.receipt_number || '—',
        isExtraPay ? '—' : formatDMY(p.inst_date),
        formatDMY(p.paid_on),
        p.mode || '—',
        isExtraPay ? 'Extra Pay' : paymentForLabel(p.payment_type),
        rupee(p.amount),
        p.company || '—',
        p.is_approved ? 'Approved' : 'Pending Approval',
      ];
    }),
    theme: 'grid',
    headStyles: { fillColor: PDF_BRAND, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
    styles: { font: RUPEE_FONT, fontSize: 8.5, cellPadding: 5, lineColor: [203, 213, 225], lineWidth: 0.75, textColor: [17, 24, 39] },
    // Amounts in dark text — red read as money owed.
    columnStyles: { 5: { halign: 'right', fontStyle: 'bold', cellWidth: 68 } },
    margin: { left: marginX, right: marginX },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = (doc as any).lastAutoTable.finalY + 20;

  if (y > 760) { doc.addPage(); y = 44; }
  doc.setFontSize(12);
  doc.setFont(RUPEE_FONT, 'bold');
  doc.setTextColor(17, 24, 39);
  doc.text('Grand Total:', marginX, y);
  doc.text(rupee(grandTotal), pageWidth - marginX, y, { align: 'right' });
  // Which part is confirmed: only approved payments count as paid.
  const awaiting = payments.filter((p) => !p.is_approved).reduce((n, p) => n + p.amount, 0);
  if (awaiting > 0) {
    y += 16;
    doc.setFontSize(9.5);
    doc.setFont(RUPEE_FONT, 'normal');
    doc.text(`Approved: ${rupee(grandTotal - awaiting)}   ·   Pending approval: ${rupee(awaiting)}`, pageWidth - marginX, y, { align: 'right' });
  }
  doc.setTextColor(0, 0, 0);

  doc.save(`Payment-History-${customer.customer_code || customer.id}.pdf`);
}

// ── Payment Receipt PDF ───────────────────────────────────────────────────
// Captures the exact same ReceiptSheet the View popup shows (the company's
// printed receipt-book layout), so view and download always match —
// including the ₹ sign and logo, which jsPDF's built-in fonts can't draw.
// The sheet is rendered in a hidden, isolated iframe (no app zoom or page
// styles to distort it), captured at 3x for sharp print, and placed on an
// A5 landscape page.
export async function exportPaymentReceiptPdf(data: PaymentReceipt, variant: 'payment' | 'cancelled' = 'payment'): Promise<void> {
  const [{ default: html2canvas }, { createRoot }, { createElement }, { ReceiptSheet, RECEIPT_SHEET_WIDTH, RECEIPT_LOGO_URL }] = await Promise.all([
    import('html2canvas'),
    import('react-dom/client'),
    import('react'),
    import('../../../../components/common/ReceiptSheet'),
  ]);
  const { loadIsUat } = await import('../../../../utils/appEnv');
  const dummy = await loadIsUat();

  // The capture is drawn by the browser itself (foreignObject mode), which
  // matches the on-screen popup exactly; that mode needs the logo embedded
  // as a data URL rather than a file link.
  const logoSrc = await fetch(RECEIPT_LOGO_URL)
    .then((r) => r.blob())
    .then((blob) => new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    }))
    .catch(() => RECEIPT_LOGO_URL);

  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${RECEIPT_SHEET_WIDTH + 40}px;height:1200px;border:0;visibility:hidden;`;
  document.body.appendChild(frame);
  const frameDoc = frame.contentDocument!;
  frameDoc.open();
  frameDoc.write('<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#fff"><div id="r"></div></body></html>');
  frameDoc.close();
  const mount = frameDoc.getElementById('r')!;
  const root = createRoot(mount);
  try {
    // Wait for the logo so it is in the capture.
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, 4000);
      root.render(createElement(ReceiptSheet, { data, logoSrc, variant, dummy, onLogoLoad: () => { window.clearTimeout(timer); resolve(); } }));
    });
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    const sheet = mount.firstElementChild as HTMLElement;
    const canvas = await html2canvas(sheet, { scale: 3, backgroundColor: '#ffffff', useCORS: true, logging: false, foreignObjectRendering: true });

    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a5', compress: true });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 14;
    const ratio = Math.min((pageW - margin * 2) / canvas.width, (pageH - margin * 2) / canvas.height);
    const w = canvas.width * ratio;
    const h = canvas.height * ratio;
    // 'FAST' = compressed image stream (the raw 3x capture would make a
    // ~13 MB PDF; compressed it's a few hundred KB, still sharp for print).
    doc.addImage(canvas, 'PNG', (pageW - w) / 2, (pageH - h) / 2, w, h, undefined, 'FAST');
    doc.save(`${variant === 'cancelled' ? 'Cancelled-Receipt' : 'Receipt'}-${data.transaction.receipt_number || `Pending-${data.transaction.id}`}.pdf`);
  } finally {
    root.unmount();
    frame.remove();
  }
}
