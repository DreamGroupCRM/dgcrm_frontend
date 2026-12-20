// src/components/leads/leadListBits.tsx
// V_32.0 (client review) — the small pieces of the Leads list: the lead
// source with its icon (badge + a filter dropdown that shows the icons),
// the lead's age in days, the stage tabs in the stage colours, and the
// "Next Follow-up" cell (next follow-up + last call: when, who, how).
import React, { useEffect, useRef, useState } from 'react';
import { FaFacebook, FaGlobe, FaHandshake, FaInstagram, FaUserFriends, FaWhatsapp, FaYoutube } from 'react-icons/fa';
import { MdCallMade, MdCallMissed, MdCallReceived, MdEvent, MdExpandMore, MdMoreHoriz, MdPhone, MdCheck, MdLayers, MdDirectionsWalk } from 'react-icons/md';
import type { AppTheme } from '../../styles/theme';
import { LEAD_STATUS_FAMILY, useAppearanceTokens } from '../../styles/appearanceTokens';
import { LEAD_SOURCE_OPTIONS, sourceKey, sourceLabel } from '../../utils/leadCode';

// ── Lead source ─────────────────────────────────────────────────────────
const SOURCE_LOOK: Record<string, { color: string; Icon: React.ComponentType<{ size?: number }> }> = {
  'phone-call': { color: '#0f766e', Icon: MdPhone },
  instagram: { color: '#c13584', Icon: FaInstagram },
  whatsapp: { color: '#16a34a', Icon: FaWhatsapp },
  facebook: { color: '#1877f2', Icon: FaFacebook },
  youtube: { color: '#dc2626', Icon: FaYoutube },
  'channel-partner': { color: '#a16207', Icon: FaHandshake },
  website: { color: '#0284c7', Icon: FaGlobe },
  referral: { color: '#7c3aed', Icon: FaUserFriends },
  'walk-in': { color: '#64748b', Icon: MdDirectionsWalk },
  other: { color: '#475569', Icon: MdMoreHoriz },
};
const lookOf = (source: string | null | undefined) => SOURCE_LOOK[sourceKey(source)] ?? SOURCE_LOOK.other;

/** The source's icon in its brand colour. */
export const SourceIcon: React.FC<{ source: string | null | undefined; size?: number }> = ({ source, size = 15 }) => {
  const { color, Icon } = lookOf(source);
  return <span aria-hidden="true" style={{ display: 'inline-flex', color }}><Icon size={size} /></span>;
};

/** Icon + name in a soft badge of the source's colour. */
export const SourceBadge: React.FC<{ source: string | null | undefined }> = ({ source }) => {
  if (!source) return <span>—</span>;
  const { color } = lookOf(source);
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 9px 3px 7px', borderRadius: 8, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', color, background: `${color}14`, border: `1px solid ${color}40` }}>
      <SourceIcon source={source} size={14} />
      {sourceLabel(source)}
    </span>
  );
};

/** "All Sources" filter as a dropdown that shows each source's icon (a native <select> cannot). */
export const SourceFilter: React.FC<{ t: AppTheme; value: string; onChange: (v: string) => void; style?: React.CSSProperties }> = ({ t, value, onChange, style }) => {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const current = LEAD_SOURCE_OPTIONS.find((o) => o.value === value);
  const item = (v: string, label: string, icon: React.ReactNode) => (
    <button key={v || 'all'} type="button" role="option" aria-selected={value === v}
      onClick={() => { onChange(v); setOpen(false); }}
      style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', padding: '9px 12px', border: 0, background: value === v ? t.insetBg : 'transparent', color: t.textPrimary, fontSize: 13, fontWeight: value === v ? 700 : 500, cursor: 'pointer', textAlign: 'left' }}>
      <span style={{ width: 18, display: 'inline-flex', justifyContent: 'center' }}>{icon}</span>
      <span style={{ flex: 1 }}>{label}</span>
      {value === v && <MdCheck size={15} />}
    </button>
  );
  return (
    <div ref={box} style={{ position: 'relative', ...style }}>
      <button type="button" aria-label="Source" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 8, padding: '8px 10px', color: t.inputText, fontSize: 12.5, cursor: 'pointer', textAlign: 'left' }}>
        {current ? <SourceIcon source={current.value} /> : <MdLayers size={15} />}
        <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{current ? current.label : 'All Sources'}</span>
        <MdExpandMore size={16} />
      </button>
      {open && (
        <div role="listbox" aria-label="Source"
          style={{ position: 'absolute', zIndex: 60, top: 'calc(100% + 4px)', left: 0, minWidth: '100%', width: 220, maxHeight: 340, overflowY: 'auto', background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 10, boxShadow: '0 12px 32px rgba(15,23,42,0.18)', padding: '4px 0' }}>
          {item('', 'All Sources', <MdLayers size={15} />)}
          {LEAD_SOURCE_OPTIONS.map((o) => item(o.value, o.label, <SourceIcon source={o.value} />))}
        </div>
      )}
    </div>
  );
};

// ── Lead age ────────────────────────────────────────────────────────────
/** Whole days since the lead came in (0 = today). */
export const leadAgeDays = (createdAt: string | null | undefined, now = Date.now()): number | null => {
  if (!createdAt) return null;
  const ms = new Date(createdAt).getTime();
  if (Number.isNaN(ms)) return null;
  return Math.max(0, Math.floor((now - ms) / 86_400_000));
};

/** "Today" / "1 day" / "23 days" — green while new, amber, orange, red once a month old. */
export const LeadAgeBadge: React.FC<{ createdAt: string | null | undefined }> = ({ createdAt }) => {
  const d = leadAgeDays(createdAt);
  if (d == null) return null;
  const [bg, fg] = d <= 3 ? ['#dcfce7', '#166534'] : d <= 10 ? ['#fef9c3', '#854d0e'] : d <= 30 ? ['#ffedd5', '#9a3412'] : ['#fee2e2', '#991b1b'];
  return (
    <span title={`Lead came in ${d === 0 ? 'today' : `${d} day${d === 1 ? '' : 's'} ago`}`}
      style={{ display: 'inline-flex', alignItems: 'center', height: 18, padding: '0 7px', borderRadius: 6, fontSize: 10.5, fontWeight: 800, whiteSpace: 'nowrap', background: bg, color: fg }}>
      {d === 0 ? 'Today' : `${d} day${d === 1 ? '' : 's'}`}
    </span>
  );
};

// ── Stage tabs ──────────────────────────────────────────────────────────
export const StageTab: React.FC<{ status: string | null; label: string; count: number | null; active: boolean; hint?: string; onClick: () => void }> = ({ status, label, count, active, hint, onClick }) => {
  // V_32.0 (client review) — every tab white with black text; only the
  // picked one takes its stage colour (blue, yellow, green, red…).
  const { family, accent } = useAppearanceTokens();
  const c = status ? family(LEAD_STATUS_FAMILY[status] ?? 'accentInfo') : { bg: `${accent}14`, fg: accent };
  return (
    <button type="button" onClick={onClick} aria-pressed={active} title={hint}
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 34, padding: '6px 11px',
        borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
        border: `1px solid ${active ? c.fg : '#d1d5db'}`, background: active ? c.fg : '#fff', color: active ? '#fff' : '#111827',
        boxShadow: active ? `0 3px 10px ${c.fg}40` : 'none', transition: 'background .15s, box-shadow .15s',
      }}>
      {label}
      {count != null && (
        <span style={{ minWidth: 20, padding: '0 6px', borderRadius: 6, fontSize: 11.5, lineHeight: '18px', background: active ? 'rgba(255,255,255,0.25)' : '#f3f4f6', color: active ? '#fff' : '#111827', fontVariantNumeric: 'tabular-nums' }}>{count}</span>
      )}
    </button>
  );
};

// ── Next Follow-up cell ─────────────────────────────────────────────────
const CLOSED = ['booked', 'not_interested', 'wrong_number', 'cancelled', 'not_booked', 'visited'];
const OUTCOME_LABEL: Record<string, string> = {
  interested: 'Interested', not_interested: 'Not interested', call_later: 'Call later', wrong_number: 'Wrong number', existing_customer: 'Existing customer',
};
const pad = (n: number) => String(n).padStart(2, '0');
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
/** "Today, 3:00 PM" / "Tomorrow, 11:00 AM" / "22 Dec, 3:00 PM". */
export const whenLabel = (iso: string): string => {
  const d = new Date(iso); const now = new Date(); const tm = new Date(now); tm.setDate(now.getDate() + 1); const ys = new Date(now); ys.setDate(now.getDate() - 1);
  const h = d.getHours(); const time = `${((h + 11) % 12) + 1}:${pad(d.getMinutes())} ${h < 12 ? 'AM' : 'PM'}`;
  const day = sameDay(d, now) ? 'Today' : sameDay(d, tm) ? 'Tomorrow' : sameDay(d, ys) ? 'Yesterday'
    : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
  return `${day}, ${time}`;
};
const talk = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

export interface LastCallInfo { at: string; direction: string; duration_sec: number; outcome: string | null; note: string | null; employee: string | null }

export const NextFollowUpCell: React.FC<{ t: AppTheme; status: string; nextAt: string | null | undefined; lastCall: LastCallInfo | null | undefined }> = ({ t, status, nextAt, lastCall }) => {
  const next = nextAt && !Number.isNaN(new Date(nextAt).getTime()) ? nextAt : null;
  const overdue = !!next && new Date(next).getTime() < Date.now() && !CLOSED.includes(status);
  const missed = lastCall && (lastCall.direction === 'missed' || lastCall.direction === 'rejected');
  const DirIcon = missed ? MdCallMissed : lastCall?.direction === 'outgoing' ? MdCallMade : MdCallReceived;
  return (
    <div style={{ display: 'grid', gap: 5, minWidth: 0 }}>
      {next ? (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, justifySelf: 'start', padding: '3px 8px', borderRadius: 7, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap',
          background: overdue ? '#fee2e2' : '#e0f2fe', color: overdue ? '#b91c1c' : '#075985', border: `1px solid ${overdue ? '#fecaca' : '#bae6fd'}` }}>
          <MdEvent size={14} /> {whenLabel(next)}{overdue && <span style={{ fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.3 }}>· Overdue</span>}
        </span>
      ) : <span style={{ fontSize: 12, color: t.textSecondary }}>No follow-up set</span>}
      {lastCall && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11.5, color: t.textSecondary }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: missed ? '#b91c1c' : t.textPrimary, fontWeight: 600 }} title={missed ? 'Missed call' : lastCall.direction === 'outgoing' ? 'Outgoing call' : 'Incoming call'}>
            <DirIcon size={13} /> {whenLabel(lastCall.at)}
          </span>
          {lastCall.employee && <span>· {lastCall.employee}</span>}
          {!missed && Number(lastCall.duration_sec) > 0 && <span>· {talk(Number(lastCall.duration_sec))}</span>}
          {lastCall.outcome && OUTCOME_LABEL[lastCall.outcome] && (
            <span style={{ padding: '0 6px', borderRadius: 5, background: t.insetBg, border: `1px solid ${t.surfaceBorder}`, color: t.textPrimary, fontWeight: 600 }}>{OUTCOME_LABEL[lastCall.outcome]}</span>
          )}
        </div>
      )}
    </div>
  );
};
