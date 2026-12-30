// V_33.0 (30 Dec) — the Ledger tab with no flat open: search and open one
// (every set-up flat, paid or not; an employee sees only their own).
import React, { useEffect, useState } from 'react';
import { MdSearch } from 'react-icons/md';
import type { AppTheme } from '../../styles/theme';
import { mnt, errText, type CollectionRow } from '../../services/maintenanceService';
import { rs, StateBox, wingLabel } from './mntUi';

const MntLedgerPicker: React.FC<{ t: AppTheme; accent: string; onOpen: (id: number) => void }> = ({ t, accent, onOpen }) => {
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<CollectionRow[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const id = window.setTimeout(() => {
      setError('');
      mnt.collection({ search: search.trim() || undefined, all: '1' }).then((r) => setRows(r.rows)).catch((e) => setError(errText(e, 'Could not load the flats.')));
    }, 250);
    return () => window.clearTimeout(id);
  }, [search]);
  return (
    <section className="mnt-card" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, display: 'grid', gap: 10 }} aria-label="Open a ledger" data-tour="ledger-picker">
      <div style={{ fontWeight: 800, color: t.textPrimary }}>Open a flat's ledger</div>
      <div style={{ position: 'relative' }}>
        <MdSearch size={18} style={{ position: 'absolute', left: 10, top: 12, color: t.textSecondary }} />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search mobile, flat or name" aria-label="Search flats"
          style={{ width: '100%', minHeight: 44, fontSize: 16, padding: '8px 10px 8px 34px', borderRadius: 10, border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.inputText, boxSizing: 'border-box' }} />
      </div>
      {error ? <StateBox t={t} kind="error" text={error} />
        : rows == null ? <StateBox t={t} kind="loading" />
          : rows.length === 0 ? <StateBox t={t} kind="empty" text={search ? 'No flat matches.' : 'No flat is set up for maintenance yet.'} />
            : (
              <div style={{ display: 'grid', gap: 6, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))' }}>
                {rows.slice(0, 60).map((r) => (
                  <button key={r.id} type="button" onClick={() => onOpen(r.id)}
                    style={{ textAlign: 'left', padding: '10px 12px', borderRadius: 10, cursor: 'pointer', border: `1px solid ${t.surfaceBorder}`, background: t.surfaceBg, color: t.textPrimary, display: 'grid', gap: 2 }}>
                    <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <b style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.customer_name ?? '—'}</b>
                      <b style={{ color: r.outstanding > 0 ? '#b91c1c' : r.credit > 0 ? '#1d4ed8' : '#166534', whiteSpace: 'nowrap' }}>{r.outstanding > 0 ? rs(r.outstanding) : r.credit > 0 ? `${rs(r.credit)} adv` : 'Paid'}</b>
                    </span>
                    <span style={{ fontSize: 12.5, color: t.textSecondary }}>{r.building_name}{r.wing_name ? ` · ${wingLabel(r.wing_name)}` : ''} · Flat {r.flat_number}</span>
                  </button>
                ))}
              </div>
            )}
      {rows && rows.length > 60 && <div style={{ fontSize: 12.5, color: t.textSecondary }}>Showing 60 of {rows.length} — search to narrow down.</div>}
    </section>
  );
};

export default MntLedgerPicker;
