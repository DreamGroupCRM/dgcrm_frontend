// src/components/settings/CallsAppModal.tsx
// Client review — Settings → Calls App: Admin / Super Admin upload the DGCRM
// Calls APK by hand (when the build workflow could not send it), and see the
// kept versions (latest + the one before it) that staff download from the
// Leads page.
import React, { useEffect, useRef, useState } from 'react';
import { MdAndroid, MdClose, MdCloudUpload, MdDownload } from 'react-icons/md';
import { toast } from '@/utils/toast';
import type { AppTheme } from '../../styles/theme';
import {
  AppRelease, downloadAppRelease, fetchAppReleases, uploadAppRelease, versionFromFileName, versionLabel,
} from '../../services/appReleaseService';
import { ApkZipError, apkFromZip } from '../../utils/apkFromZip';

const MAX_MB = 150;
const VERSION_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}\+\d{1,6}$/;
const mb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

const CallsAppModal: React.FC<{ t: AppTheme; onClose: () => void }> = ({ t, onClose }) => {
  const [releases, setReleases] = useState<AppRelease[] | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [version, setVersion] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = () => fetchAppReleases().then(setReleases).catch(() => setReleases([]));
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && progress === null) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, progress]);

  // Client review — the .apk, or the .zip downloaded from GitHub as it is
  // (the APK inside is taken out here, so a phone need not open the zip).
  const pick = async (f: File | null) => {
    if (!f) return;
    const clear = () => { setFile(null); setVersion(''); if (input.current) input.current.value = ''; };
    let apk = f;
    if (/\.zip$/i.test(f.name)) {
      setOpening(true);
      try {
        apk = await apkFromZip(f);
      } catch (e) {
        toast.error(e instanceof ApkZipError ? e.message : 'Could not open the zip. Open it and choose the .apk inside.');
        clear();
        return;
      } finally {
        setOpening(false);
      }
    } else if (!/\.apk$/i.test(f.name)) {
      toast.error('Choose the .apk file, or the .zip downloaded from GitHub.');
      clear();
      return;
    }
    if (apk.size > MAX_MB * 1024 * 1024) { toast.error(`The APK is larger than ${MAX_MB} MB.`); clear(); return; }
    setFile(apk);
    setVersion(versionFromFileName(apk.name) || versionFromFileName(f.name));
  };

  const versionOk = VERSION_RE.test(version.trim());
  const upload = async () => {
    if (!file || !versionOk) return;
    setProgress(0);
    try {
      const r = await uploadAppRelease(file, version.trim(), setProgress);
      toast.success(`DGCRM Calls ${versionLabel(r.version)} uploaded. Staff can download it from the Leads page.`);
      setFile(null); setVersion('');
      if (input.current) input.current.value = '';
      await load();
    } catch (e: any) {
      const status = e?.response?.status;
      // The server's own message, else the HTTP code (an IIS / proxy page has
      // no message) so the cause can be traced.
      const msg = typeof e?.response?.data?.message === 'string' ? e.response.data.message : '';
      toast.error(status === 413 ? `The APK is too large for the server (HTTP 413).`
        : msg || `Could not upload the APK${status ? ` (HTTP ${status})` : e?.code === 'ECONNABORTED' ? ' (timed out)' : ' (no answer from the server)'}. Try again.`);
    } finally {
      setProgress(null);
    }
  };

  const get = async (r: AppRelease) => {
    setBusy(r.version);
    try { await downloadAppRelease(r.version); } catch { toast.error('Could not download the app. Try again.'); } finally { setBusy(null); }
  };

  const label: React.CSSProperties = { fontSize: 11, fontWeight: 800, color: t.textSecondary, letterSpacing: 0.5, textTransform: 'uppercase' };
  return (
    <div role="dialog" aria-modal="true" aria-label="Calls App"
      onMouseDown={(e) => { if (e.target === e.currentTarget && progress === null) onClose(); }}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ width: '100%', maxWidth: 520, background: t.surfaceBg, borderRadius: 16, border: `1px solid ${t.surfaceBorder}`, boxShadow: '0 20px 50px rgba(15,23,42,0.25)', fontFamily: t.fontFamily, overflow: 'hidden' }}>
        <div className="flex items-center justify-between" style={{ padding: '12px 16px', background: 'var(--grad-table-header)', color: '#fff' }}>
          <span className="flex items-center gap-2" style={{ fontWeight: 800, fontSize: 14 }}><MdAndroid size={18} /> DGCRM Calls app (Android)</span>
          <button type="button" aria-label="Close" onClick={onClose} disabled={progress !== null}
            style={{ background: 'transparent', border: 0, color: '#fff', cursor: progress !== null ? 'not-allowed' : 'pointer', display: 'flex' }}><MdClose size={20} /></button>
        </div>

        <div style={{ padding: 16, display: 'grid', gap: 16 }}>
          <div style={{ display: 'grid', gap: 8 }}>
            <div style={label}>Upload a new APK</div>
            <div style={{ fontSize: 12, color: t.textSecondary, lineHeight: 1.45 }}>
              The new version shows on the Leads page (Calls app button) for staff to download. The latest and the one before it are kept.
            </div>
            {/* No accept filter: on a phone it can hide the .apk / .zip; the file is checked after choosing. */}
            <input ref={input} type="file" disabled={progress !== null || opening}
              onChange={(e) => void pick(e.target.files?.[0] ?? null)}
              style={{ fontSize: 12.5, color: t.textPrimary }} />
            <div style={{ fontSize: 11.5, color: t.textSecondary }}>Choose the .apk, or the .zip downloaded from GitHub as it is.</div>
            {opening && <div aria-live="polite" style={{ fontSize: 12, color: t.textSecondary }}>Opening the zip…</div>}
            {file && (
              <div style={{ fontSize: 12, color: t.textSecondary }}>{file.name} · {mb(file.size)}</div>
            )}
            <label style={{ display: 'grid', gap: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: t.textPrimary }}>Version</span>
              <input value={version} onChange={(e) => setVersion(e.target.value)} placeholder="0.7.0+11" disabled={progress !== null}
                style={{ padding: '7px 10px', borderRadius: 8, border: `1px solid ${version && !versionOk ? '#dc2626' : t.surfaceBorder}`, background: t.insetBg, color: t.textPrimary, fontSize: 13, fontVariantNumeric: 'tabular-nums' }} />
              <span style={{ fontSize: 11, color: version && !versionOk ? '#dc2626' : t.textSecondary }}>
                {version && !versionOk ? 'Write it as version + build number, e.g. 0.7.0+11.' : 'Filled from the file name (DGCRM-Calls-0.7.0-11-….apk). Version + build number, e.g. 0.7.0+11.'}
              </span>
            </label>
            {progress !== null && (
              <div aria-live="polite" style={{ display: 'grid', gap: 4 }}>
                <div style={{ height: 6, borderRadius: 999, background: t.insetBg, overflow: 'hidden' }}>
                  <div style={{ width: `${progress}%`, height: '100%', background: 'var(--grad-table-header)', transition: 'width 200ms' }} />
                </div>
                <span style={{ fontSize: 11.5, color: t.textSecondary }}>{progress < 100 ? `Uploading… ${progress}%` : 'Checking the file…'}</span>
              </div>
            )}
            <div>
              <button type="button" className="master-btn-primary" onClick={() => void upload()} disabled={!file || !versionOk || progress !== null || opening}
                style={{ opacity: !file || !versionOk || progress !== null ? 0.55 : 1 }}>
                <MdCloudUpload size={17} /> {progress !== null ? 'Uploading…' : 'Upload APK'}
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gap: 8 }}>
            <div style={label}>Available on the Leads page</div>
            {releases === null ? (
              <div style={{ fontSize: 12, color: t.textSecondary }}>Loading…</div>
            ) : releases.length === 0 ? (
              <div style={{ fontSize: 12, color: t.textSecondary }}>No APK uploaded yet, so the Calls app button is hidden on the Leads page.</div>
            ) : releases.map((r, i) => (
              <div key={r.version} className="flex items-center justify-between gap-2"
                style={{ padding: '8px 10px', borderRadius: 10, border: `1px solid ${t.surfaceBorder}`, background: i === 0 ? t.insetBg : t.surfaceBg }}>
                <span>
                  <span style={{ display: 'block', fontSize: 12.5, fontWeight: 700, color: t.textPrimary }}>{i === 0 ? 'Latest' : 'Previous'} · {versionLabel(r.version)}</span>
                  <span style={{ display: 'block', fontSize: 11, color: t.textSecondary }}>{day(r.uploaded_at)} · {mb(r.size)}</span>
                </span>
                <button type="button" onClick={() => void get(r)} disabled={busy != null} title="Download this APK"
                  style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700, border: `1px solid ${t.surfaceBorder}`, borderRadius: 8, padding: '5px 9px', background: t.surfaceBg, color: t.textPrimary, cursor: busy ? 'wait' : 'pointer' }}>
                  <MdDownload size={15} /> {busy === r.version ? '…' : 'Download'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default CallsAppModal;
