// src/components/leads/AppDownloadButton.tsx
// V_31.0 (client review) — "Calls app" on the Leads page: download the
// latest DGCRM Calls APK (or the one before it, in case the new one has a
// problem). Shows nothing until the build workflow has uploaded one.
import React, { useEffect, useRef, useState } from 'react';
import { MdAndroid, MdDownload } from 'react-icons/md';
import { toast } from '@/utils/toast';
import type { AppTheme } from '../../styles/theme';
import { AppRelease, downloadAppRelease, fetchAppReleases, versionLabel } from '../../services/appReleaseService';

const mb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

const AppDownloadButton: React.FC<{ t: AppTheme; accent: string }> = ({ t, accent }) => {
  const [releases, setReleases] = useState<AppRelease[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => { fetchAppReleases().then(setReleases).catch(() => setReleases([])); }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  if (releases.length === 0) return null;
  const get = async (r: AppRelease) => {
    setBusy(r.version);
    try {
      await downloadAppRelease(r.version);
      toast.success(`Downloading DGCRM Calls ${versionLabel(r.version)}. Open the file on the phone to install it.`);
      setOpen(false);
    } catch (e: any) {
      toast.error(e?.response?.status === 404 ? 'This app file is not available any more.' : 'Could not download the app. Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div ref={wrap} style={{ position: 'relative' }}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="master-btn-primary"
        title="Download the DGCRM Calls app for Android phones"
        style={{ background: t.surfaceBg, color: accent, border: `1px solid ${accent}` }}>
        <MdAndroid size={17} /> Calls app
      </button>
      {open && (
        <div role="dialog" aria-label="DGCRM Calls app"
          style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 40, width: 300, background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 12, boxShadow: '0 14px 36px rgba(15,23,42,0.18)', padding: 12, display: 'grid', gap: 8 }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: t.textPrimary }}>DGCRM Calls app (Android)</div>
          {releases.map((r, i) => (
            <button key={r.version} type="button" disabled={busy != null} onClick={() => void get(r)}
              className="flex items-center justify-between gap-2"
              style={{ textAlign: 'left', padding: '8px 10px', borderRadius: 10, cursor: busy ? 'wait' : 'pointer', border: `1px solid ${i === 0 ? accent : t.surfaceBorder}`, background: i === 0 ? t.insetBg : t.surfaceBg, color: t.textPrimary }}>
              <span>
                <span style={{ display: 'block', fontSize: 12.5, fontWeight: 700 }}>{i === 0 ? 'Latest' : 'Previous'} · {versionLabel(r.version)}</span>
                <span style={{ display: 'block', fontSize: 11, color: t.textSecondary }}>{day(r.uploaded_at)} · {mb(r.size)}</span>
              </span>
              <MdDownload size={18} color={accent} aria-hidden="true" />
              {busy === r.version && <span className="sr-only">Downloading</span>}
            </button>
          ))}
          <div style={{ fontSize: 11, color: t.textSecondary, lineHeight: 1.45 }}>
            On the phone: open the downloaded file and allow installing from this source if asked. Updating keeps the phone's login.
          </div>
        </div>
      )}
    </div>
  );
};

export default AppDownloadButton;
