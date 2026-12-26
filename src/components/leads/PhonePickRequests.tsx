// 26 Dec (client) — on the Leads page, for the Admin and Sales Heads: names
// picked on a DGCRM Calls phone that wait for approval. Until approved, that
// phone's calls stay with the name approved before (or with nobody).
import React, { useCallback, useEffect, useState } from 'react';
import { MdPhoneAndroid } from 'react-icons/md';
import { toast } from '@/utils/toast';
import { decidePhonePick, fetchPhonePicks, PhonePick } from '../../services/liveCallService';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });

const PhonePickRequests: React.FC = () => {
  const [picks, setPicks] = useState<PhonePick[]>([]);
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    try { setPicks((await fetchPhonePicks()).picks); } catch { setPicks([]); }
  }, []);
  useEffect(() => {
    void load();
    const id = window.setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    return () => window.clearInterval(id);
  }, [load]);

  const decide = async (p: PhonePick, approve: boolean) => {
    setBusy(p.id);
    try {
      await decidePhonePick(p.id, approve);
      toast.success(approve ? `${p.employee_name} can now use the phone` : 'Request rejected');
      await load();
    } catch (e) {
      toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Could not save. Try again.');
    } finally { setBusy(null); }
  };

  if (!picks.length) return null;
  return (
    <div role="region" aria-label="Phone name requests"
      style={{ margin: '0 0 12px', border: '1px solid #fcd34d', background: '#fffbeb', borderRadius: 12, padding: '10px 12px', display: 'grid', gap: 8 }}>
      <div className="flex items-center gap-2" style={{ fontSize: 13, fontWeight: 800, color: '#92400e' }}>
        <MdPhoneAndroid size={17} /> Calls app — waiting for your approval ({picks.length})
      </div>
      {picks.map((p) => (
        <div key={p.id} className="flex items-center gap-2 flex-wrap" style={{ fontSize: 13, color: '#1f2937' }}>
          <span style={{ flex: '1 1 260px' }}>
            <b>{p.employee_name}</b> picked their name on {p.device_label || 'a phone'}
            {p.current_name ? <> (now: {p.current_name})</> : null}
            <span style={{ color: '#6b7280' }}> · {when(p.requested_at)}</span>
          </span>
          <button type="button" disabled={busy === p.id} onClick={() => void decide(p, true)}
            style={{ padding: '5px 12px', borderRadius: 8, border: 'none', background: '#15803d', color: '#fff', fontWeight: 700, fontSize: 12.5, cursor: 'pointer' }}>Approve</button>
          <button type="button" disabled={busy === p.id} onClick={() => void decide(p, false)}
            style={{ padding: '5px 12px', borderRadius: 8, border: '1px solid #fca5a5', background: '#fff', color: '#b91c1c', fontWeight: 700, fontSize: 12.5, cursor: 'pointer' }}>Reject</button>
        </div>
      ))}
    </div>
  );
};

export default PhonePickRequests;
