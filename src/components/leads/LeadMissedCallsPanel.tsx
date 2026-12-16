// src/components/leads/LeadMissedCallsPanel.tsx
// V_31.0 (client review) — "Missed calls" on the Leads page: leads with
// missed calls not returned yet, newest first. Calls missed while the
// DGCRM Calls app was closed or offline arrive with its next sync (the
// phone reads the last 7 days of its call log); they are marked
// "app was off" so nobody wonders why they came late.
import React from 'react';
import { MdCallMissed } from 'react-icons/md';
import type { AppTheme } from '../../styles/theme';
import type { MissedCallLead } from '../../services/leadService';
import { LEAD_STATUS_LABELS, LeadStatus } from '../../types/index';

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : '';

const LeadMissedCallsPanel: React.FC<{ t: AppTheme; rows: MissedCallLead[]; loading: boolean; onOpen: (leadId: number) => void }> = ({ t, rows, loading, onOpen }) => (
  <section aria-label="Missed calls" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 12, overflow: 'hidden', marginBottom: 14 }}>
    <header className="flex items-center justify-between" style={{ padding: '9px 12px', borderBottom: `1px solid ${t.surfaceBorder}`, background: t.insetBg }}>
      <span className="flex items-center gap-1.5" style={{ fontSize: 13, fontWeight: 700, color: t.textPrimary }}>
        <MdCallMissed size={16} color="#c2410c" /> Missed calls not returned yet
      </span>
      <span style={{ fontSize: 12, fontWeight: 800, color: '#c2410c', fontVariantNumeric: 'tabular-nums' }}>{loading ? '…' : rows.length}</span>
    </header>
    <div style={{ maxHeight: 300, overflowY: 'auto' }}>
      {!loading && rows.length === 0 && <div style={{ padding: '14px 12px', fontSize: 12.5, color: t.textSecondary }}>No missed calls waiting. A missed call clears once the number is called back and the call connects.</div>}
      {rows.map((r) => (
        <button key={r.lead_id} type="button" onClick={() => onOpen(r.lead_id)}
          className="w-full text-left flex items-center justify-between gap-3"
          style={{ padding: '9px 12px', background: 'transparent', border: 'none', borderBlockEnd: `1px solid ${t.surfaceBorder}`, cursor: 'pointer', color: t.textPrimary }}>
          <span style={{ minWidth: 0 }}>
            <span className="flex items-center gap-1.5 flex-wrap" style={{ fontSize: 13, fontWeight: 600 }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
              <span style={{ background: '#fff7ed', color: '#9a3412', borderRadius: 999, padding: '0 7px', fontSize: 10.5, fontWeight: 800 }}>Missed {r.missed_calls}×</span>
              {r.synced_late && (
                <span title="This call reached the CRM later: the DGCRM Calls app was closed or offline when it came." style={{ background: t.insetBg, color: t.textSecondary, border: `1px solid ${t.surfaceBorder}`, borderRadius: 999, padding: '0 7px', fontSize: 10.5, fontWeight: 600 }}>
                  App was off
                </span>
              )}
            </span>
            <span style={{ display: 'block', fontSize: 11.5, color: t.textSecondary }}>
              {[r.mobile_number, r.status ? LEAD_STATUS_LABELS[r.status as LeadStatus] ?? r.status : null, r.assigned_to].filter(Boolean).join(' · ')}
            </span>
          </span>
          <span style={{ fontSize: 11.5, whiteSpace: 'nowrap', color: t.textSecondary }}>Last {when(r.last_missed_at)}</span>
        </button>
      ))}
    </div>
  </section>
);

export default LeadMissedCallsPanel;
