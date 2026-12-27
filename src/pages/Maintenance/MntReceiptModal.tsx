// V_33.0 — a maintenance receipt: Dream Group, customer, full flat identity,
// date, amount, mode, reference, what it settled, remaining due, advance and
// who collected. Print / Save as PDF from the browser.
import React from 'react';
import { createPortal } from 'react-dom';
import type { MntReceipt } from '../../services/maintenanceService';
import { rs, dateLabel, monthLabel, MODE_LABEL, wingLabel } from './mntUi';
import { downloadReceiptPdf } from './mntReceiptPdf';
import { toast } from '@/utils/toast';

const MntReceiptModal: React.FC<{ r: MntReceipt; onClose: () => void }> = ({ r, onClose }) => createPortal(
  <div className="fixed inset-0 flex items-center justify-center" style={{ zIndex: 1400, background: 'rgba(15,23,42,0.5)', padding: 12 }}
    onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-label={`Receipt ${r.receipt_no}`} className="mnt-print"
      style={{ width: 'min(520px, 100%)', maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto', background: '#fff', color: '#111827', borderRadius: 16, padding: 20, fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, borderBottom: '2px solid #0f766e', paddingBottom: 10 }}>
        <div>
          <div style={{ fontSize: 20, fontWeight: 900, color: '#0f766e' }}>Dream Group</div>
          <div style={{ fontSize: 13, fontWeight: 700 }}>Maintenance receipt{r.historical ? ' · from paper register' : ''}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 12, color: '#6b7280' }}>Receipt no.</div>
          <div style={{ fontSize: 16, fontWeight: 900 }}>{r.receipt_no}</div>
          <div style={{ fontSize: 12.5 }}>{dateLabel(r.date)}</div>
        </div>
      </div>
      {r.status === 'reversed' && (
        <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 8, background: '#fee2e2', color: '#b91c1c', fontWeight: 800, fontSize: 13 }}>
          REVERSED{r.reverse_reason ? ` — ${r.reverse_reason}` : ''}
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 14px', marginTop: 12, fontSize: 13.5 }}>
        <div><div style={{ color: '#6b7280', fontSize: 12 }}>Customer</div><b>{r.customer_name ?? '—'}</b></div>
        <div><div style={{ color: '#6b7280', fontSize: 12 }}>Flat</div><b>{r.building_name}, {r.wing_name ? `${wingLabel(r.wing_name)}, ` : ''}Flat {r.flat_number}</b></div>
        <div><div style={{ color: '#6b7280', fontSize: 12 }}>Amount</div><b style={{ fontSize: 18 }}>{rs(r.amount)}</b></div>
        <div><div style={{ color: '#6b7280', fontSize: 12 }}>Mode</div><b>{MODE_LABEL[r.mode] ?? r.mode}{r.reference ? ` · ${r.reference}` : ''}</b></div>
      </div>
      {r.allocation.length > 0 && (
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 12, fontSize: 13 }}>
          <thead><tr style={{ background: '#f1f5f9' }}><th style={{ textAlign: 'left', padding: 6 }}>Settled</th><th style={{ textAlign: 'right', padding: 6 }}>Amount</th></tr></thead>
          <tbody>{r.allocation.map((a, i) => (
            <tr key={i} style={{ borderTop: '1px solid #e5e7eb' }}><td style={{ padding: 6 }}>{a.month ? monthLabel(a.month) : a.label}</td><td style={{ padding: 6, textAlign: 'right' }}>{rs(a.amount)}</td></tr>
          ))}</tbody>
        </table>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12, fontSize: 13.5 }}>
        <div style={{ padding: 10, borderRadius: 10, background: '#fef2f2' }}><div style={{ fontSize: 12, color: '#6b7280' }}>Remaining due</div><b>{rs(r.remaining_due)}</b></div>
        <div style={{ padding: 10, borderRadius: 10, background: '#eff6ff' }}><div style={{ fontSize: 12, color: '#6b7280' }}>Advance available</div><b>{rs(r.credit)}</b></div>
      </div>
      {r.note && <div style={{ marginTop: 10, fontSize: 13 }}>Note: {r.note}</div>}
      <div style={{ marginTop: 12, fontSize: 12.5, color: '#374151' }}>Collected by: <b>{r.collector ?? '—'}</b></div>
      <div style={{ marginTop: 4, fontSize: 11.5, color: '#6b7280' }}>Maintenance only — separate from flat purchase instalments.</div>
      <div className="mnt-noprint" style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button type="button" onClick={onClose} style={{ minHeight: 44, padding: '8px 16px', borderRadius: 10, border: '1px solid #d1d5db', background: '#fff', fontWeight: 700, cursor: 'pointer' }}>Close</button>
        <button type="button" onClick={() => window.print()} style={{ minHeight: 44, padding: '8px 16px', borderRadius: 10, border: '1px solid #0f766e', background: '#fff', color: '#0f766e', fontWeight: 700, cursor: 'pointer' }}>Print</button>
        <button type="button" onClick={() => void downloadReceiptPdf(r).catch(() => toast.error('Could not make the PDF. Use Print instead.'))} className="master-btn-primary" style={{ minHeight: 44 }}>Download PDF</button>
      </div>
    </div>
  </div>,
  document.body,
);

export default MntReceiptModal;
