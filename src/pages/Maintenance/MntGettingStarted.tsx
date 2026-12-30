// V_33.0 (30 Dec) — first-time guidance. Until a flat is set up the screens
// are empty by nature; this card says what to do next, in order, on every
// Maintenance screen (admin), and tells an employee why the list is empty.
import React from 'react';
import type { AppTheme } from '../../styles/theme';
import type { MntSummary } from '../../services/maintenanceService';

type Go = (tab: 'dashboard' | 'master' | 'setup' | 'collection') => void;

const MntGettingStarted: React.FC<{ t: AppTheme; accent: string; s: MntSummary; go: Go; sampleOnDashboard?: boolean }> = ({ t, accent, s, go, sampleOnDashboard }) => {
  if (!s.admin) {
    if (s.assigned_to_me) return null;
    return (
      <div role="status" style={{ padding: '12px 14px', borderRadius: 12, marginBottom: 14, background: '#eff6ff', color: '#1e3a8a', border: '1px solid #bfdbfe', fontSize: 13.5 }}>
        <b>No flats are assigned to you yet.</b> When the admin sets up a flat for maintenance and picks you as its collector, it shows here.
      </div>
    );
  }
  if (s.accounts > 0) return null;
  const steps: { done: boolean; title: string; text: string; tab: Parameters<Go>[0]; button: string }[] = [
    { done: s.buildings_with_rate > 0, title: 'Set the monthly rate', text: 'Building & Customer → pick the building → enter the default rate and the month it starts.', tab: 'master', button: 'Open Building & Customer' },
    { done: false, title: 'Set up each flat', text: 'In the same list press “Set up”: new possession (billing from a month), or old building with the last month of the paper register.', tab: 'master', button: 'Set up flats' },
    { done: false, title: 'Enter old dues or advance', text: 'Old dues & Advance → the flat → net figure or month-wise register; or a 5-year advance plan for a new building.', tab: 'setup', button: 'Open Old dues & Advance' },
  ];
  return (
    <section aria-label="Get started" style={{ padding: 14, borderRadius: 14, marginBottom: 14, background: t.surfaceBg, border: `1.5px solid ${accent}`, display: 'grid', gap: 10 }}>
      <div style={{ fontSize: 16, fontWeight: 800, color: t.textPrimary }}>Get started — no flat is set up for maintenance yet</div>
      <div style={{ fontSize: 13, color: t.textSecondary }}>Dashboard, Collection and Ledger fill up once flats are set up. Billing then adds every month by itself.</div>
      <ol style={{ margin: 0, paddingLeft: 0, listStyle: 'none', display: 'grid', gap: 8 }}>
        {steps.map((st, i) => (
          <li key={st.title} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap', padding: '10px 12px', borderRadius: 10, background: st.done ? '#f0fdf4' : t.insetBg ?? t.inputBg }}>
            <span aria-hidden style={{ flex: 'none', width: 26, height: 26, borderRadius: 999, display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: 13, background: st.done ? '#16a34a' : accent, color: '#fff' }}>{st.done ? '✓' : i + 1}</span>
            <span style={{ flex: '1 1 240px', minWidth: 0 }}>
              <b style={{ color: t.textPrimary }}>{st.title}</b>{st.done ? <span style={{ color: '#166534', fontWeight: 700 }}> · done</span> : null}
              <span style={{ display: 'block', fontSize: 13, color: t.textSecondary }}>{st.text}</span>
            </span>
            {!st.done && <button type="button" onClick={() => go(st.tab)} className="master-btn-primary" style={{ background: t.surfaceBg, color: accent, border: `1px solid ${accent}` }}>{st.button}</button>}
          </li>
        ))}
      </ol>
      {sampleOnDashboard && <div style={{ fontSize: 13, color: '#92400e' }}>On this UAT test copy you can also <button type="button" onClick={() => go('dashboard')} style={{ background: 'none', border: 0, padding: 0, color: '#92400e', fontWeight: 800, textDecoration: 'underline', cursor: 'pointer' }}>load sample data</button> from the Dashboard to try every case.</div>}
    </section>
  );
};

export default MntGettingStarted;
