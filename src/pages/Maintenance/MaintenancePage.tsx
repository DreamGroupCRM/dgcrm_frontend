// V_33.0 — Maintenance (one menu entry). Admin: Dashboard · Collection ·
// Master · Old dues & advance · Ledger. Employee: Collection (landing) and
// the Ledger of their assigned flats. Maintenance is separate from the flat
// purchase instalments — no interest, no penalties, no change to sale dues.
import React, { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useAppearanceTokens } from '../../styles/appearanceTokens';
import { MNT_CSS, StateBox } from './mntUi';
import MntDashboard from './MntDashboard';
import MntCollection from './MntCollection';
import MntMaster from './MntMaster';
import MntSetup from './MntSetup';
import MntLedgerView from './MntLedgerView';
import MntGettingStarted from './MntGettingStarted';
import MntLedgerPicker from './MntLedgerPicker';
import MntTour from './MntTour';
import { MdTour } from 'react-icons/md';
import { mnt, type MntSummary } from '../../services/maintenanceService';

type Tab = 'dashboard' | 'collection' | 'master' | 'setup' | 'ledger';
const LABEL: Record<Tab, string> = { dashboard: 'Dashboard', collection: 'Collection', master: 'Building & Customer', setup: 'Old dues & Advance', ledger: 'Ledger' };

const MaintenancePage: React.FC = () => {
  const { t, accent, cssVars } = useAppearanceTokens();
  // Admin portal: all five screens; employee portal: their assigned flats (the server checks too).
  const admin = useLocation().pathname.startsWith('/admin');
  const [params, setParams] = useSearchParams();
  const tabs: Tab[] = admin ? ['dashboard', 'collection', 'master', 'setup', 'ledger'] : ['collection', 'ledger'];
  const tab = (tabs.includes(params.get('tab') as Tab) ? params.get('tab') : tabs[0]) as Tab;
  const account = Number(params.get('account')) || null;
  const go = (next: Tab, id?: number | null) => {
    const p = new URLSearchParams();
    p.set('tab', next);
    if (id) p.set('account', String(id));
    setParams(p);
  };
  useEffect(() => { window.scrollTo({ top: 0 }); }, [tab, account]);
  // 30 Dec — what is set up yet (refreshed on every tab change), for the first-time guidance.
  const [summary, setSummary] = useState<MntSummary | null>(null);
  // 31 Dec — "Take the tour" (only when asked; nothing is saved).
  const [touring, setTouring] = useState(false);
  useEffect(() => { mnt.summary().then(setSummary).catch(() => setSummary(null)); }, [tab, account]);

  return (
    <div className="master-page" style={cssVars}>
      <style>{MNT_CSS}</style>
      <div className="mnt-tabs" role="tablist" aria-label="Maintenance">
        {tabs.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => go(k, k === 'ledger' || k === 'setup' ? account : null)}
            style={{ border: `1.5px solid ${tab === k ? accent : t.inputBorder}`, background: tab === k ? accent : t.surfaceBg, color: tab === k ? '#fff' : t.textPrimary }}>
            {LABEL[k]}
          </button>
        ))}
        <button type="button" onClick={() => setTouring(true)} title="A short guide to the Maintenance screens"
          style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6, border: `1.5px dashed ${accent}`, background: t.surfaceBg, color: accent }}>
          <MdTour size={18} /> Take the tour
        </button>
      </div>
      {touring && <MntTour t={t} accent={accent} admin={admin} go={(k) => go(k, k === 'ledger' ? account : null)} onClose={() => setTouring(false)} />}
      {summary && !(tab === 'ledger' && account) && <MntGettingStarted t={t} accent={accent} s={summary} go={(k) => go(k)} />}
      {tab === 'dashboard' && <MntDashboard t={t} accent={accent} onOpenLedger={(id) => go('ledger', id)} onCollect={(id) => go('collection', id)} />}
      {tab === 'collection' && <MntCollection key={account ?? 0} t={t} accent={accent} initialAccount={account} onOpenLedger={(id) => go('ledger', id)} />}
      {tab === 'master' && <MntMaster t={t} accent={accent} onOpenLedger={(id) => go('ledger', id)} onSetup={(id) => go('setup', id)} />}
      {tab === 'setup' && <MntSetup t={t} accent={accent} accountId={account} onPick={(id) => go('setup', id)} onOpenLedger={(id) => go('ledger', id)} />}
      {tab === 'ledger' && (account
        ? <MntLedgerView t={t} accent={accent} id={account} admin={admin} onBack={() => go(admin ? 'dashboard' : 'collection')} />
        : <MntLedgerPicker t={t} accent={accent} onOpen={(id) => go('ledger', id)} />)}
    </div>
  );
};

export default MaintenancePage;
