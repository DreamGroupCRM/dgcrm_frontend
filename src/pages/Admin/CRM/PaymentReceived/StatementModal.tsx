// Payment Received → Statement: the month's collection list for
// reconciliation. Step 1: choose the month and buildings and download the
// statement (every due of the month, one row each). Step 2: the employee
// fills Received Date, Amount Received, Mode of Payment and Received By
// Employee and uploads the same file; a large side-by-side view compares
// each row with DGCRM, differences in red (StatementCompare).
// Read-only: nothing in DGCRM is changed.
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MdClose, MdCompareArrows, MdUploadFile, MdDownload } from 'react-icons/md';
import { AppTheme } from '../../../../styles/theme';
import { fetchCollectionStatement, fetchStatementReceived } from '../../../../services/paymentService';
import { serverTodayYmd } from '../../../../utils/serverTime';
import { ResultRow, StatementBuilding, buildStatementWorkbook, compareStatement, parseStatementWorkbook, saveWorkbook } from './statementSheet';
import { StatementCompare } from './StatementCompare';
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const nextMonth = (ym: string) => { const [y, mo] = ym.split('-').map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; };
const monthTitle = (ym: string) => (ym ? `${MONTH_NAMES[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}` : '');


export const StatementModal: React.FC<{ t: AppTheme; buildings: { id: string | number; building_name: string }[]; onClose: () => void }> = ({ t, buildings, onClose }) => {
  const [month, setMonth] = useState(() => serverTodayYmd().slice(0, 7));
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState<'' | 'download' | 'upload'>('');
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');
  const [checked, setChecked] = useState<{ month: string; buildings: StatementBuilding[]; results: ResultRow[]; fileName: string } | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !compareOpen) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, compareOpen]);

  const togglePicked = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const allPicked = buildings.length > 0 && picked.length === buildings.length;

  const download = async () => {
    setError('');
    if (!/^\d{4}-\d{2}$/.test(month)) { setError('Choose the month.'); return; }
    if (!picked.length) { setError('Choose at least one building.'); return; }
    setBusy('download');
    try {
      const data = await fetchCollectionStatement(month, picked);
      if (!data.buildings.some((b) => b.rows.length)) { setError(`No dues in ${monthTitle(data.month)} for the chosen buildings.`); return; }
      const ExcelJS = (await import('exceljs')).default;
      const wb = buildStatementWorkbook(ExcelJS, data.month, data.buildings);
      const names = data.buildings.length === 1 ? data.buildings[0].name.replace(/\s+/g, '_') : `${data.buildings.length}_buildings`;
      await saveWorkbook(wb, `Statement_${names}_${data.month}.xlsx`);
    } catch {
      setError('Could not make the statement. Please try again.');
    } finally {
      setBusy('');
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setError(''); setChecked(null); setFileName(file.name); setBusy('upload');
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const sheet = parseStatementWorkbook(wb);
      // The customers and payments of the statement's own month and buildings.
      const [statement, received] = await Promise.all([
        fetchCollectionStatement(sheet.month, sheet.buildingIds), fetchStatementReceived(sheet.month, sheet.buildingIds),
      ]);
      setChecked({ month: sheet.month, buildings: statement.buildings, fileName: file.name, results: compareStatement(sheet.entries, received.payments, statement.buildings) });
      setCompareOpen(true);
    } catch (e) {
      setError(e instanceof Error && /downloaded from DGCRM/.test(e.message) ? e.message : 'Could not read this file. Upload the statement downloaded here, as an .xlsx file.');
    } finally {
      setBusy('');
    }
  };

  const issues = checked ? checked.results.filter((r) => r.kind !== 'matched' && r.kind !== 'pending').length : 0;

  const label: React.CSSProperties = { fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4, color: t.textSecondary, marginBottom: 4, display: 'block' };
  const input: React.CSSProperties = { width: '100%', background: t.inputBg, border: `1px solid ${t.inputBorder}`, color: t.inputText, borderRadius: 10, padding: '8px 10px', fontSize: 12, outline: 'none' };
  const step: React.CSSProperties = { border: `1px solid ${t.surfaceBorder}`, borderRadius: 12, padding: 14, background: t.surfaceBg };
  const stepTitle = (n: number, text: string) => (
    <div className="flex items-center gap-2" style={{ fontSize: 13, fontWeight: 800, color: t.textPrimary, marginBottom: 10 }}>
      <span className="flex items-center justify-center rounded-full" style={{ width: 22, height: 22, background: 'var(--brand-gradient)', color: '#fff', fontSize: 12 }}>{n}</span>{text}
    </div>
  );

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.5)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Collection statement" className="rounded-2xl w-full"
        style={{ maxWidth: 1180, maxHeight: '92vh', display: 'flex', flexDirection: 'column', background: t.pageBg, border: `1px solid ${t.surfaceBorder}` }}
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: `1px solid ${t.divider}`, background: t.surfaceBg, borderRadius: '16px 16px 0 0' }}>
          <div className="flex items-center gap-2.5">
            <span className="flex items-center justify-center rounded-lg" style={{ width: 32, height: 32, background: 'var(--brand-gradient)', color: '#fff' }}><MdCompareArrows size={18} /></span>
            <div>
              <div style={{ fontSize: 14, fontWeight: 800, color: t.textPrimary }}>Collection statement</div>
              <div style={{ fontSize: 11.5, color: t.textSecondary }}>Download the month's dues, fill what was received, upload it to compare with DGCRM. Nothing in DGCRM is changed.</div>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', cursor: 'pointer', color: t.textSecondary, display: 'flex' }}><MdClose size={20} /></button>
        </div>

        <div style={{ padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div style={step}>
              {stepTitle(1, 'Download the statement')}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label style={label} htmlFor="st-month">Month</label>
                  <input id="st-month" type="month" value={month} max={nextMonth(serverTodayYmd().slice(0, 7))} onChange={(e) => setMonth(e.target.value)} style={input} />
                </div>
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <span style={label}>Buildings</span>
                    <button type="button" onClick={() => setPicked(allPicked ? [] : buildings.map((b) => String(b.id)))}
                      style={{ background: 'none', border: 'none', padding: 0, color: 'var(--brand-ink)', fontWeight: 700, fontSize: 11, cursor: 'pointer' }}>
                      {allPicked ? 'Clear' : 'Select all'}
                    </button>
                  </div>
                  <div role="group" aria-label="Buildings" className="flex flex-wrap gap-1.5" style={{ maxHeight: 92, overflowY: 'auto' }}>
                    {buildings.map((b) => {
                      const on = picked.includes(String(b.id));
                      return (
                        <button key={b.id} type="button" aria-pressed={on} onClick={() => togglePicked(String(b.id))}
                          style={{ fontSize: 11.5, fontWeight: 700, padding: '4px 10px', borderRadius: 999, cursor: 'pointer',
                            border: `1px solid ${on ? 'var(--brand-ink)' : t.inputBorder}`, background: on ? 'var(--brand-ink)' : t.inputBg, color: on ? '#fff' : t.textPrimary }}>
                          {b.building_name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
              <button type="button" onClick={download} disabled={busy !== ''} className="flex items-center gap-1.5"
                style={{ marginTop: 12, fontSize: 12.5, fontWeight: 800, padding: '8px 14px', borderRadius: 10, border: 'none', cursor: busy ? 'wait' : 'pointer', background: 'var(--brand-gradient)', color: '#fff' }}>
                <MdDownload size={16} /> {busy === 'download' ? 'Preparing…' : `Download ${monthTitle(month)} statement`}
              </button>
              <div style={{ fontSize: 11, color: t.textSecondary, marginTop: 6 }}>
                One sheet per building with every due of the month (EMI, Booster, Possession…), one row each. Fill the yellow
                columns: Received Date, Amount Received, Mode of Payment, Received By Employee. A payment not listed: insert a row
                under the flat with the same Flat No and Customer Name.
              </div>
            </div>

            <div style={step}>
              {stepTitle(2, 'Upload the filled statement')}
              <label htmlFor="st-file" className="flex items-center gap-2" style={{ ...input, cursor: 'pointer' }}>
                <MdUploadFile size={16} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{busy === 'upload' ? 'Checking…' : fileName || 'Choose the filled .xlsx statement'}</span>
              </label>
              <input id="st-file" type="file" accept=".xlsx" style={{ display: 'none' }} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
              <div style={{ fontSize: 11, color: t.textSecondary, marginTop: 6 }}>
                The month and buildings are read from the file. Each row is shown beside DGCRM — the due and the payment
                received — with every difference in red; Amount Received is checked against Amount to be Paid, and rows you
                added are checked too.
              </div>
            </div>
          </div>

          {error && <div role="alert" style={{ fontSize: 12, color: '#b91c1c', fontWeight: 600 }}>{error}</div>}

          {checked && (
            <div className="flex items-center gap-2 flex-wrap" style={{ ...step, padding: 12 }}>
              <span style={{ fontSize: 13, fontWeight: 800, color: issues ? '#b91c1c' : '#15803d' }}>
                {monthTitle(checked.month)} · {checked.fileName} — {issues ? `${issues} row${issues === 1 ? '' : 's'} to check` : 'Everything matches'}
              </span>
              <button type="button" onClick={() => setCompareOpen(true)} className="flex items-center gap-1.5"
                style={{ marginLeft: 'auto', fontSize: 12, fontWeight: 800, padding: '6px 12px', borderRadius: 10, border: 'none', cursor: 'pointer', background: 'var(--brand-gradient)', color: '#fff' }}>
                <MdCompareArrows size={15} /> Open comparison
              </button>
            </div>
          )}
        </div>
      </div>
      {checked && compareOpen && (
        <StatementCompare t={t} month={checked.month} monthTitle={monthTitle(checked.month)} fileName={checked.fileName}
          buildings={checked.buildings} results={checked.results} onClose={() => setCompareOpen(false)} />
      )}
    </div>,
    document.body,
  );
};

export default StatementModal;
