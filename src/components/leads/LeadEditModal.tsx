// V_32.0 (client review, 21 Dec) — Edit Lead is a small popup on the list
// (no separate page; View and Edit are one): Name, the mobile number (fixed,
// it came from the call or the Add form — the server refuses a change too),
// another number to reach them, and Address. Category and the next follow-up
// change from the list's Category popup; Source and Project stay as added.
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MdClose, MdEdit, MdLock } from 'react-icons/md';
import type { AppTheme } from '../../styles/theme';
import type { Lead } from '../../types/index';
import { fetchLeadById, updateLead } from '../../services/leadService';
import { PhoneInput } from '../common/PhoneInput';
import { toast } from '../../utils/toast';
import { leadCode } from '../../utils/leadCode';

export const LeadEditModal: React.FC<{ t: AppTheme; accent: string; lead: Lead; onClose: () => void; onSaved: () => void }> = ({ t, accent, lead, onClose, onSaved }) => {
  const [name, setName] = useState(lead.name ?? '');
  const [altCode, setAltCode] = useState('+91');
  const [alt, setAlt] = useState('');
  const [address, setAddress] = useState(lead.address ?? '');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    fetchLeadById(String(lead.id))
      .then((r) => {
        if (!live || !r?.data) return;
        const l = r.data as Lead & { alternate_number?: string | null; alternate_country_code?: string | null };
        setName(l.name ?? '');
        setAlt(l.alternate_number ?? '');
        setAltCode(l.alternate_country_code || '+91');
        setAddress(l.address ?? '');
      })
      .catch(() => undefined)
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [lead.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = async () => {
    setError('');
    if (!name.trim()) { setError('Enter the name.'); return; }
    const altDigits = alt.replace(/\D/g, '');
    if (altDigits && altDigits.length !== 10) { setError('Another number must be 10 digits.'); return; }
    if (altDigits && altDigits === String(lead.mobile_number ?? '').replace(/\D/g, '').slice(-10)) { setError('Another number is the same as the mobile number.'); return; }
    setSaving(true);
    try {
      await updateLead(String(lead.id), {
        name: name.trim(), address: address.trim(),
        alternate_country_code: altDigits ? altCode : '', alternate_number: altDigits,
      } as Parameters<typeof updateLead>[1]);
      toast.success('Lead saved.');
      onSaved();
      onClose();
    } catch (e: unknown) {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg || 'Could not save the lead. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const label: React.CSSProperties = { display: 'grid', gap: 5, fontSize: 12.5, fontWeight: 700, color: t.textPrimary };
  const input: React.CSSProperties = { width: '100%', padding: '9px 11px', borderRadius: 8, border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.inputText, fontSize: 14, boxSizing: 'border-box' };

  return createPortal(
    <div className="fixed inset-0 flex items-center justify-center p-4" style={{ zIndex: 1200, background: 'rgba(0,0,0,0.45)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Edit lead ${lead.name}`} onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', maxWidth: 440, borderRadius: 14, background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, boxShadow: '0 20px 50px rgba(0,0,0,0.25)' }}>
        <div className="flex items-center gap-2" style={{ padding: '14px 16px', borderBottom: `1px solid ${t.divider}` }}>
          <span className="flex items-center justify-center" style={{ width: 30, height: 30, borderRadius: 8, background: accent, color: '#fff' }}><MdEdit size={16} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: t.textPrimary }}>Edit lead</div>
            <div style={{ fontSize: 12, color: t.textSecondary }}>{leadCode(lead.id)}</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', cursor: 'pointer', color: t.textSecondary, display: 'flex' }}><MdClose size={20} /></button>
        </div>
        <div style={{ padding: 16, display: 'grid', gap: 12, opacity: loading ? 0.6 : 1 }}>
          <label style={label}>
            Full Name *
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} style={input} autoFocus />
          </label>
          <div style={label}>
            Mobile Number
            <div className="flex items-center gap-2" title="The number the lead came with cannot be changed. Add another number below."
              style={{ ...input, background: t.insetBg, color: t.textSecondary, cursor: 'not-allowed' }}>
              <MdLock size={14} /> {lead.mobile_country_code || '+91'} {lead.mobile_number || '—'}
            </div>
          </div>
          <div style={label}>
            Another number (optional)
            <PhoneInput theme={t} placeholder="Another number to reach them" code={altCode} onCodeChange={setAltCode} number={alt} onNumberChange={setAlt} />
          </div>
          <label style={label}>
            Address
            <input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={250} placeholder="Where are they calling from?" style={input} />
          </label>
          {error && <div role="alert" style={{ color: '#dc2626', fontSize: 12.5, fontWeight: 600 }}>{error}</div>}
          <div className="flex items-center justify-end gap-2" style={{ marginTop: 4 }}>
            <button type="button" onClick={onClose} style={{ padding: '8px 14px', borderRadius: 8, border: `1px solid ${t.inputBorder}`, background: t.surfaceBg, color: t.textPrimary, fontWeight: 700, cursor: 'pointer' }}>Cancel</button>
            <button type="button" onClick={() => void save()} disabled={saving || loading} className="master-btn-primary">{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default LeadEditModal;
