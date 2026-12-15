// V_31.0 — one booking's EMI Scheme and Schedule, opened from Payment Due's
// Follow Up actions so whoever is following up sees the whole plan without
// leaving the page. (Client review) It shows the Scheme page's own totals,
// EMI Scheme and EMI Schedule sections, so both look exactly the same.
import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { MdClose, MdCalendarMonth } from 'react-icons/md';
import { AppTheme } from '../../styles/theme';
import CustomerSchemeViewPage from '../../pages/Admin/CRM/Customer-Details/CustomerSchemeViewPage';
import CustomerCodeBadge from './CustomerCodeBadge';

export const CustomerEmiScheduleModal: React.FC<{
  t: AppTheme;
  customer: { id: number | string; name: string; code?: string | null; unit?: string };
  onClose: () => void;
}> = ({ t, customer, onClose }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.5)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`EMI Schedule — ${customer.name}`} className="rounded-2xl w-full"
        style={{ maxWidth: 1080, maxHeight: '90vh', display: 'flex', flexDirection: 'column', background: t.pageBg, border: `1px solid ${t.surfaceBorder}` }}
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: `1px solid ${t.divider}`, background: t.surfaceBg, borderRadius: '16px 16px 0 0' }}>
          <div className="flex items-center gap-2.5">
            <span className="flex items-center justify-center rounded-lg" style={{ width: 32, height: 32, background: 'var(--brand-gradient)', color: '#fff' }}><MdCalendarMonth size={17} /></span>
            <div>
              <div className="flex items-center flex-wrap gap-1.5" style={{ fontSize: 14, fontWeight: 800, color: t.textPrimary }}>EMI Scheme &amp; Schedule — {customer.name}<CustomerCodeBadge code={customer.code} /></div>
              {customer.unit && <div style={{ fontSize: 11.5, color: t.textSecondary }}>{customer.unit}</div>}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', cursor: 'pointer', color: t.textSecondary, display: 'flex' }}><MdClose size={20} /></button>
        </div>
        <div style={{ padding: '16px 20px 4px', overflowY: 'auto' }}>
          <CustomerSchemeViewPage embeddedId={String(customer.id)} />
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default CustomerEmiScheduleModal;
