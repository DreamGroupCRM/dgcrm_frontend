// src/components/leads/leadListBits.tsx
// V_32.0 (client review) — the small pieces of the Leads list: the lead
// source with its icon (badge + a filter dropdown that shows the icons),
// the lead's age in days, the stage tabs in the stage colours, and the
// "Next Follow-up" cell (next follow-up + last call: when, who, how).
import React, { useEffect, useRef, useState } from 'react';
import { FaFacebook, FaGlobe, FaHandshake, FaInstagram, FaUserFriends, FaWhatsapp, FaYoutube } from 'react-icons/fa';
import {
  MdCallMade, MdCallMissed, MdCallReceived, MdEvent, MdExpandMore, MdMoreHoriz, MdPhone, MdCheck, MdLayers, MdDirectionsWalk, MdPlace,
  MdViewList, MdFiberNew, MdPhoneCallback, MdLocationOn, MdHowToReg, MdVerified, MdRemoveCircleOutline, MdThumbDown, MdHome, MdArrowForward,
} from 'react-icons/md';
import DateInput from '../common/DateInput';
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

// ── Category (stage) filter with icons ──────────────────────────────────
const CATEGORY_LOOK: Record<string, { status: string | null; Icon: React.ComponentType<{ size?: number }> }> = {
  all: { status: null, Icon: MdViewList },
  new: { status: 'new', Icon: MdFiberNew },
  follow_up: { status: 'follow_up', Icon: MdPhoneCallback },
  site_visit: { status: 'site_visit_scheduled', Icon: MdLocationOn },
  visited: { status: 'visited', Icon: MdHowToReg },
  booked: { status: 'booked', Icon: MdVerified },
  not_booked: { status: 'not_booked', Icon: MdRemoveCircleOutline },
  not_interested: { status: 'not_interested', Icon: MdThumbDown },
  existing_customer: { status: 'existing_customer', Icon: MdHome },
};
/** The category's icon in its stage colour. */
export const CategoryIcon: React.FC<{ stage: string; size?: number }> = ({ stage, size = 15 }) => {
  const { family, accent } = useAppearanceTokens();
  const look = CATEGORY_LOOK[stage] ?? CATEGORY_LOOK.all;
  const color = look.status ? family(LEAD_STATUS_FAMILY[look.status] ?? 'accentInfo').fg : accent;
  const { Icon } = look;
  return <span aria-hidden="true" style={{ display: 'inline-flex', color }}><Icon size={size} /></span>;
};

/** "All Categories" filter as a dropdown with each category's icon (V_32.0, client review). */
export const CategoryFilter: React.FC<{ t: AppTheme; value: string; options: { key: string; label: string }[]; onChange: (v: string) => void; style?: React.CSSProperties }> = ({ t, value, options, onChange, style }) => {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const current = options.find((o) => o.key === value) ?? options[0];
  return (
    <div ref={box} style={{ position: 'relative', ...style }}>
      <button type="button" aria-label="Category" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 8, padding: '8px 10px', color: t.inputText, fontSize: 12.5, cursor: 'pointer', textAlign: 'left' }}>
        <CategoryIcon stage={current?.key ?? 'all'} />
        <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{current?.label ?? 'All Categories'}</span>
        <MdExpandMore size={16} />
      </button>
      {open && (
        <div role="listbox" aria-label="Category"
          style={{ position: 'absolute', zIndex: 60, top: 'calc(100% + 4px)', left: 0, minWidth: '100%', width: 220, maxHeight: 360, overflowY: 'auto', background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 10, boxShadow: '0 12px 32px rgba(15,23,42,0.18)', padding: '4px 0' }}>
          {options.map((o) => (
            <button key={o.key} type="button" role="option" aria-selected={value === o.key}
              onClick={() => { onChange(o.key); setOpen(false); }}
              style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', padding: '9px 12px', border: 0, background: value === o.key ? t.insetBg : 'transparent', color: t.textPrimary, fontSize: 13, fontWeight: value === o.key ? 700 : 500, cursor: 'pointer', textAlign: 'left' }}>
              <span style={{ width: 18, display: 'inline-flex', justifyContent: 'center' }}><CategoryIcon stage={o.key} /></span>
              <span style={{ flex: 1 }}>{o.label}</span>
              {value === o.key && <MdCheck size={15} />}
            </button>
          ))}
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
  // V_32.0 (client review, 21 Dec) — the day it came in, small, under the
  // age (in place of a Created On column).
  const day = createdAt ? new Date(createdAt) : null;
  const dayLabel = day && !Number.isNaN(day.getTime())
    ? day.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
  return (
    <span title={`Lead came in ${d === 0 ? 'today' : `${d} day${d === 1 ? '' : 's'} ago`}${dayLabel ? ` (${dayLabel})` : ''}`}
      style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', height: 18, padding: '0 7px', borderRadius: 6, fontSize: 10.5, fontWeight: 800, whiteSpace: 'nowrap', background: bg, color: fg }}>
        {`${d} day${d === 1 ? '' : 's'}`}
      </span>
      {dayLabel && <span style={{ fontSize: 10, color: '#64748b', fontWeight: 600, whiteSpace: 'nowrap' }}>{dayLabel}</span>}
    </span>
  );
};

// ── Stage tabs ──────────────────────────────────────────────────────────
export const StageTab: React.FC<{ status: string | null; label: string; count: number | null; active: boolean; hint?: string; onClick: () => void }> = ({ status, label, count, active, hint, onClick }) => {
  // V_32.0 (client review) — every tab on one light background, its count in
  // a badge of the stage colour; the picked tab is filled in that colour.
  const { family, accent } = useAppearanceTokens();
  const c = status ? family(LEAD_STATUS_FAMILY[status] ?? 'accentInfo') : { bg: `${accent}14`, fg: accent };
  return (
    <button type="button" onClick={onClick} aria-pressed={active} title={hint}
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 40, padding: '7px 14px',
        borderRadius: 8, fontSize: 14, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
        border: `1px solid ${active ? c.fg : '#dbe3ea'}`, background: active ? c.fg : '#f4f7f9', color: active ? '#fff' : '#1f2937',
        boxShadow: active ? `0 3px 10px ${c.fg}40` : 'none', transition: 'background .15s, box-shadow .15s',
      }}>
      {label}
      {count != null && (
        <span style={{ minWidth: 24, padding: '0 7px', borderRadius: 999, fontSize: 12, lineHeight: '20px', fontWeight: 800,
          background: active ? '#fff' : c.fg, color: active ? c.fg : '#fff', fontVariantNumeric: 'tabular-nums' }}>{count}</span>
      )}
    </button>
  );
};

// ── One calendar for From – To ──────────────────────────────────────────
const fmtYmd = (ymd: string) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '');
const ymdShift = (base: string, days: number) => { const d = new Date(`${base}T00:00:00`); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** "Last month" = the whole previous month; "Last 2 months" = the two whole months before this one. */
export const datePresets = (today: string): { label: string; from: string; to: string }[] => {
  const y = Number(today.slice(0, 4)); const m = Number(today.slice(5, 7)) - 1;
  const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const first = (back: number) => ymd(new Date(y, m - back, 1));
  const lastOfPrev = ymd(new Date(y, m, 0));
  return [
    { label: 'Today', from: today, to: today },
    { label: 'Yesterday', from: ymdShift(today, -1), to: ymdShift(today, -1) },
    { label: 'Last 7 days', from: ymdShift(today, -6), to: today },
    { label: 'Last 15 days', from: ymdShift(today, -14), to: today },
    { label: 'This Month', from: first(0), to: today },
    { label: 'Last Month', from: first(1), to: lastOfPrev },
    { label: 'Last 2 Months', from: first(2), to: lastOfPrev },
    { label: 'Last 3 Months', from: first(3), to: lastOfPrev },
  ];
};

/**
 * V_32.0 (client review) — one "Created" date control: a single button
 * opens a small panel that asks From and To (with quick picks). No future
 * days; From never after To.
 */
export const DateRangeFilter: React.FC<{ t: AppTheme; from: string; to: string; today: string; onChange: (from: string, to: string) => void; style?: React.CSSProperties; buttonBg?: string; buttonBorder?: string; align?: 'left' | 'right' }> = ({ t, from, to, today, onChange, style, buttonBg, buttonBorder, align = 'right' }) => {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(from); const [tt, setT] = useState(to);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) { setF(from); setT(to); } }, [open, from, to]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      // The calendars of the two date boxes open in their own portal.
      if (box.current?.contains(el) || el.closest?.('[data-date-calendar], [role="dialog"], [role="grid"]')) return;
      setOpen(false);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const label = from || to ? `${fmtYmd(from) || 'From date'} – ${fmtYmd(to) || 'To date'}` : 'From date – To date';
  const quick = (a: string, b: string) => { onChange(a, b); setOpen(false); };
  const chipStyle: React.CSSProperties = { padding: '5px 10px', borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer', border: `1px solid ${t.surfaceBorder}`, background: t.insetBg, color: t.textPrimary };
  return (
    <div ref={box} style={{ position: 'relative', ...style }}>
      <button type="button" aria-label="Created date range" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', background: buttonBg ?? t.inputBg, border: `1px solid ${buttonBorder ?? t.inputBorder}`, borderRadius: 8, padding: '8px 10px', color: from || to ? t.inputText : t.textSecondary, fontSize: 12.5, fontWeight: buttonBg ? 600 : 400, cursor: 'pointer', textAlign: 'left' }}>
        <MdEvent size={16} style={{ color: t.textPrimary, flexShrink: 0 }} />
        <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontVariantNumeric: 'tabular-nums' }}>{label}</span>
        <MdExpandMore size={16} />
      </button>
      {open && (
        <div role="group" aria-label="Pick From and To"
          style={{ position: 'absolute', zIndex: 70, top: 'calc(100% + 4px)', ...(align === 'left' ? { left: 0 } : { right: 0 }), width: 'min(400px, calc(100vw - 24px))', background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 12, boxShadow: '0 14px 36px rgba(15,23,42,0.2)', padding: 12, display: 'grid', gap: 10 }}>
          {/* V_32.0 (client review) — quick picks in two rows. */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
            {datePresets(today).map((pr) => (
              <button key={pr.label} type="button" style={{ ...chipStyle, padding: '6px 4px', textAlign: 'center', fontSize: 11.5, whiteSpace: 'nowrap' }} onClick={() => quick(pr.from, pr.to)}>{pr.label}</button>
            ))}
          </div>
          {/* 1 Jan 2027 (client) — custom dates: From at the left, To at the right, one row. */}
          <div style={{ fontSize: 11.5, fontWeight: 800, color: t.textSecondary, textTransform: 'uppercase', letterSpacing: 0.4, borderTop: `1px solid ${t.surfaceBorder}`, paddingTop: 8 }}>Custom date</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 8 }}>
          <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700, color: t.textSecondary }}>From
            <DateInput t={t} value={f} onChange={(v) => { setF(v); if (v && tt && v > tt) setT(v); }} max={tt && tt < today ? tt : today} calendarZIndex={1400} aria-label="Created from"
              style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 8, padding: '7px 8px', color: t.inputText, fontSize: 13, width: '100%' }} />
          </label>
          <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700, color: t.textSecondary, textAlign: 'right' }}>To
            <DateInput t={t} value={tt} onChange={setT} min={f || undefined} max={today} calendarZIndex={1400} aria-label="Created to"
              style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 8, padding: '7px 8px', color: t.inputText, fontSize: 13, width: '100%' }} />
          </label>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button type="button" onClick={() => quick('', '')} style={{ ...chipStyle, padding: '8px 10px' }}>Clear</button>
            <button type="button" className="master-btn-primary" style={{ justifyContent: 'center' }} onClick={() => quick(f, tt)}>Apply</button>
          </div>
        </div>
      )}
    </div>
  );
};

// ── Next Follow-up cell ─────────────────────────────────────────────────
const CLOSED = ['booked', 'not_interested', 'wrong_number', 'cancelled', 'not_booked', 'visited'];
const OUTCOME_LABEL: Record<string, string> = {
  interested: 'Interested', not_interested: 'Not interested', call_later: 'Call later', wrong_number: 'Wrong number', existing_customer: 'Existing customer',
};
const pad = (n: number) => String(n).padStart(2, '0');
/**
 * 1 Jan 2027 (client) — a follow-up is overdue only once its whole day has
 * gone (from midnight), never because its time passed earlier that day.
 */
export const dayPassed = (iso: string | null | undefined, now = new Date()): boolean => {
  if (!iso) return false;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  return d.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
};
/**
 * 22 Dec (client) — always the date with the year ("22 Dec 2026, 3:00 PM"),
 * never "Today" / "Yesterday" / "Tomorrow": no confusion about which day.
 */
export const whenLabel = (iso: string): string => {
  const d = new Date(iso);
  const h = d.getHours(); const time = `${((h + 11) % 12) + 1}:${pad(d.getMinutes())} ${h < 12 ? 'AM' : 'PM'}`;
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}, ${time}`;
};
const talk = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

export interface LastCallInfo { at: string; direction: string; duration_sec: number; outcome: string | null; note: string | null; employee: string | null }

export const NextFollowUpCell: React.FC<{ t: AppTheme; status: string; nextAt: string | null | undefined; lastCall: LastCallInfo | null | undefined }> = ({ t, status, nextAt, lastCall }) => {
  const next = nextAt && !Number.isNaN(new Date(nextAt).getTime()) ? nextAt : null;
  const overdue = !!next && dayPassed(next) && !CLOSED.includes(status);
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

// ── Last Comment / Follow-up columns (V_32.0, client review) ────────────
/** The remark part of a stored remark ("Stage: …\nRemark: text" → "text"; old "Follow-up · … · text" → "text"). */
export const remarkText = (raw: string): { stage: string | null; text: string } => {
  const lines = raw.split('\n');
  const st = /^Stage: (.+)$/.exec(lines[0] ?? '');
  if (st) return { stage: st[1], text: lines.find((l) => l.startsWith('Remark: '))?.slice(8).trim() ?? '' };
  const parts = raw.split(' · ');
  if (parts.length >= 2 && /^(New|Follow-up|Site Visit|Visited|Booked|Not Booked|Not Interested)$/.test(parts[0])) {
    const rest = parts.slice(1).filter((p) => !/^(Next call|Site visit) /.test(p) && !p.startsWith('Reason: '));
    return { stage: parts[0], text: rest.join(' · ') };
  }
  return { stage: null, text: raw.trim() };
};

/** What was said last time (the latest remark), clamped to 2 lines. */
export const LastCommentCell: React.FC<{ t: AppTheme; remark: { text: string; at: string; employee: string | null } | null | undefined }> = ({ t, remark }) => {
  if (!remark) return <span style={{ fontSize: 12, color: t.textSecondary }}>No comment yet</span>;
  const { stage, text } = remarkText(remark.text);
  return (
    <div style={{ display: 'grid', gap: 3, minWidth: 0 }} title={text || undefined}>
      <div style={{ fontSize: 13, lineHeight: 1.35, color: t.textPrimary, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }}>
        {text || <span style={{ color: t.textSecondary }}>{stage ?? '—'}</span>}
      </div>
      {stage && text && <span style={{ fontSize: 10.5, fontWeight: 700, color: t.textSecondary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{stage.replace(' → ', ' → ')}</span>}
    </div>
  );
};

/** The date only, with the year ("25 Dec 2026"). */
const dayLabelOf = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};
/** "3:05 PM" */
const timeLabelOf = (iso: string): string => {
  const d = new Date(iso);
  const h = d.getHours();
  return `${((h + 11) % 12) + 1}:${pad(d.getMinutes())} ${h < 12 ? 'AM' : 'PM'}`;
};

/**
 * 1 Jan 2027 (client) — the Follow-up column in two lines:
 *   line 1: how many days the lead is pending (badge, left) · "Last call → date | time" (right, purple)
 *   line 2: the day the lead came in (badge, left) · "Next call → date | time" (right, blue; red once its day has gone)
 * (no employee name: the Assign To column is right beside it)
 * The age badge and its date moved here from the Name column.
 */
export const FollowUpCell: React.FC<{ t: AppTheme; status: string; createdAt?: string | null; nextAt: string | null | undefined; lastRemark: { at: string; employee: string | null } | null | undefined; lastCall: LastCallInfo | null | undefined }> = ({ t, status, createdAt, nextAt, lastRemark, lastCall }) => {
  const next = nextAt && !Number.isNaN(new Date(nextAt).getTime()) ? nextAt : null;
  const overdue = !!next && dayPassed(next) && !CLOSED.includes(status);
  const last = [lastRemark ? { at: lastRemark.at, who: lastRemark.employee } : null, lastCall ? { at: lastCall.at, who: lastCall.employee } : null]
    .filter((x): x is { at: string; who: string | null } => !!x && !Number.isNaN(new Date(x.at).getTime()))
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())[0];
  const age = leadAgeDays(createdAt);
  const [ageBg, ageFg] = age == null ? ['', ''] : age <= 3 ? ['#dcfce7', '#166534'] : age <= 10 ? ['#fef9c3', '#854d0e'] : age <= 30 ? ['#ffedd5', '#9a3412'] : ['#fee2e2', '#991b1b'];
  const cameIn = dayLabelOf(createdAt);
  const badge: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', height: 20, padding: '0 7px', borderRadius: 6, fontSize: 10.5, fontWeight: 800, whiteSpace: 'nowrap' };
  const sep = <span style={{ opacity: 0.55, fontWeight: 400 }}>|</span>;
  const arrow = <MdArrowForward size={12} aria-hidden="true" style={{ margin: '0 2px', flexShrink: 0 }} />;
  const pill: React.CSSProperties = { justifySelf: 'end', display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 8px', borderRadius: 7, fontSize: 11.5, fontWeight: 600, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'auto auto', justifyContent: 'space-between', columnGap: 10, rowGap: 6, alignItems: 'center' }}>
      {/* Line 1 */}
      <span style={{ justifySelf: 'start' }}>
        {age != null && (
          <span title={`Pending since ${age === 0 ? 'today' : `${age} day${age === 1 ? '' : 's'}`}`} style={{ ...badge, background: ageBg, color: ageFg }}>
            {`${age} day${age === 1 ? '' : 's'}`}
          </span>
        )}
      </span>
      {last ? (
        <span title="Last call: date | time" style={{ ...pill, background: isDarkBg(t) ? 'rgba(147,51,234,0.18)' : '#f3e8ff', color: isDarkBg(t) ? '#e9d5ff' : '#6b21a8', border: `1px solid ${isDarkBg(t) ? 'rgba(216,180,254,0.35)' : '#e9d5ff'}` }}>
          <b style={{ fontWeight: 800 }}>Last call</b> {arrow} {dayLabelOf(last.at)} {sep} {timeLabelOf(last.at)}
        </span>
      ) : <span style={{ ...pill, background: t.insetBg, color: t.textSecondary, border: `1px solid ${t.surfaceBorder}` }}><b style={{ fontWeight: 800 }}>Last call</b> {arrow} Not yet</span>}
      {/* Line 2 */}
      <span style={{ justifySelf: 'start' }}>
        {cameIn && <span title="Lead came in" style={{ ...badge, background: t.insetBg, color: t.textSecondary, border: `1px solid ${t.surfaceBorder}` }}>{cameIn}</span>}
      </span>
      {next ? (
        <span title={overdue ? 'Next call (date passed)' : 'Next call'} style={{ ...pill,
          background: overdue ? '#fee2e2' : isDarkBg(t) ? 'rgba(14,165,233,0.18)' : '#e0f2fe', color: overdue ? '#b91c1c' : isDarkBg(t) ? '#bae6fd' : '#075985', border: `1px solid ${overdue ? '#fecaca' : isDarkBg(t) ? 'rgba(125,211,252,0.35)' : '#bae6fd'}` }}>
          <b style={{ fontWeight: 800 }}>Next call</b> {arrow} {dayLabelOf(next)} {sep} {timeLabelOf(next)}{overdue && <span style={{ fontSize: 9.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.3 }}>· Overdue</span>}
        </span>
      ) : <span style={{ ...pill, background: t.insetBg, color: t.textSecondary, border: `1px solid ${t.surfaceBorder}` }}><b style={{ fontWeight: 800 }}>Next call</b> {arrow} Not set</span>}
    </div>
  );
};

/** Lead ID, phone and city as small badges under the name. */
/** The Lead ID ("L0012") badge. */
export const LeadIdBadge: React.FC<{ isDark: boolean; code: string }> = ({ isDark, code }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', height: 19, padding: '0 7px', borderRadius: 6, fontSize: 11, fontWeight: 800, whiteSpace: 'nowrap',
    background: isDark ? 'rgba(99,102,241,0.2)' : '#eef2ff', color: isDark ? '#c7d2fe' : '#4338ca', border: `1px solid ${isDark ? 'rgba(165,180,252,0.35)' : '#c7d2fe'}` }}>{code}</span>
);

export const ContactBadges: React.FC<{ t: AppTheme; isDark: boolean; code?: string; mobile?: string | null; place?: string | null; tel?: boolean }> = ({ t, isDark, code, mobile, place, tel }) => {
  const badge: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 3, height: 19, padding: '0 7px', borderRadius: 6, fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' };
  return (
    <span className="flex items-center gap-1.5" style={{ flexWrap: 'wrap' }}>
      {code && <LeadIdBadge isDark={isDark} code={code} />}
      {mobile && (tel
        ? <a href={`tel:${mobile}`} style={{ ...badge, background: t.insetBg, color: t.textPrimary, border: `1px solid ${t.surfaceBorder}`, fontVariantNumeric: 'tabular-nums', textDecoration: 'none' }}><MdPhone size={11} /> {mobile}</a>
        : <span style={{ ...badge, background: t.insetBg, color: t.textPrimary, border: `1px solid ${t.surfaceBorder}`, fontVariantNumeric: 'tabular-nums' }}><MdPhone size={11} /> {mobile}</span>)}
      {place && <span title={place} style={{ ...badge, background: isDark ? 'rgba(16,185,129,0.15)' : '#ecfdf5', color: isDark ? '#6ee7b7' : '#047857', border: `1px solid ${isDark ? 'rgba(110,231,183,0.3)' : '#a7f3d0'}` }}><MdPlace size={11} /> {place}</span>}
    </span>
  );
};

/** True when the theme's page surface is dark (for the tinted badges). */
const isDarkBg = (t: AppTheme): boolean => {
  const m = /^#([0-9a-f]{6})$/i.exec(String(t.surfaceBg).trim());
  if (!m) return false;
  const n = parseInt(m[1], 16);
  return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 < 128;
};

// ── Filter boxes on top of the Leads page (1 Jan 2027, client) ──────────
/** One small coloured box: the name, its count as a badge and its share of all leads. */
export const LeadBox: React.FC<{ t: AppTheme; label: string; icon?: React.ReactNode; hint?: string; count: number; total: number; color: string; active: boolean; onClick: () => void }> = ({ t, label, icon, hint, count, total, color, active, onClick }) => {
  const pct = total > 0 ? Math.round((count / total) * 1000) / 10 : 0;
  return (
    <button type="button" onClick={onClick} aria-pressed={active} title={hint ? `${hint} — ${count} (${pct}%)` : `${count} (${pct}%)`} className="lv-box"
      style={{ border: `1.5px solid ${active ? color : `${color}55`}`, background: active ? color : isDarkBg(t) ? `${color}26` : `${color}12`,
        boxShadow: active ? `0 4px 12px ${color}45` : 'none', color: active ? '#fff' : t.textPrimary }}>
      <span className="lv-box-name" style={{ color: active ? '#fff' : isDarkBg(t) ? t.textPrimary : color }}>{icon}{label}</span>
      <span className="lv-box-nums">
        <span className="lv-box-count" style={{ background: active ? '#fff' : color, color: active ? color : '#fff' }}>{count}</span>
        <span className="lv-box-pct" style={{ color: active ? 'rgba(255,255,255,0.92)' : t.textSecondary }}>{pct}%</span>
      </span>
    </button>
  );
};

/** The Follow-up filter: Overdue / Today / Upcoming Follow-up, each count in a coloured circle. */
export type FollowUpDueKey = 'overdue' | 'today' | 'upcoming';
const DUE_LOOK: Record<FollowUpDueKey, { label: string; color: string; bg: string }> = {
  overdue: { label: 'Overdue Follow-up', color: '#dc2626', bg: '#fee2e2' },
  today: { label: 'Today Follow-up', color: '#2563eb', bg: '#dbeafe' },
  upcoming: { label: 'Upcoming Follow-up', color: '#059669', bg: '#d1fae5' },
};
export const FollowUpFilter: React.FC<{ t: AppTheme; value: FollowUpDueKey | null; counts: Record<FollowUpDueKey, number>; onChange: (v: FollowUpDueKey | null) => void; style?: React.CSSProperties }> = ({ t, value, counts, onChange, style }) => {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const cur = value ? DUE_LOOK[value] : null;
  const circle = (n: number, color: string) => (
    <span style={{ minWidth: 22, height: 22, padding: '0 6px', borderRadius: 999, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 800, background: color, color: '#fff', fontVariantNumeric: 'tabular-nums', boxSizing: 'border-box' }}>{n}</span>
  );
  return (
    <div ref={box} style={{ position: 'relative', ...style }}>
      <button type="button" aria-label="Follow-up" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', background: cur ? cur.bg : t.inputBg, border: `1px solid ${cur ? cur.color : t.inputBorder}`, borderRadius: 8, padding: '8px 10px',
          color: cur ? cur.color : t.inputText, fontSize: 12.5, fontWeight: cur ? 700 : 400, cursor: 'pointer', textAlign: 'left' }}>
        <MdEvent size={15} />
        <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{cur ? cur.label : 'Follow-up'}</span>
        {value && circle(counts[value], cur!.color)}
        <MdExpandMore size={16} />
      </button>
      {open && (
        <div role="listbox" aria-label="Follow-up"
          style={{ position: 'absolute', zIndex: 60, top: 'calc(100% + 4px)', left: 0, minWidth: '100%', width: 230, background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 10, boxShadow: '0 12px 32px rgba(15,23,42,0.18)', padding: '4px 0' }}>
          <button type="button" role="option" aria-selected={!value} onClick={() => { onChange(null); setOpen(false); }}
            style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', padding: '9px 12px', border: 0, background: !value ? t.insetBg : 'transparent', color: t.textPrimary, fontSize: 13, fontWeight: !value ? 700 : 500, cursor: 'pointer', textAlign: 'left' }}>
            <span style={{ flex: 1 }}>Follow-up (all)</span>{!value && <MdCheck size={15} />}
          </button>
          {(Object.keys(DUE_LOOK) as FollowUpDueKey[]).map((k) => (
            <button key={k} type="button" role="option" aria-selected={value === k} onClick={() => { onChange(k); setOpen(false); }}
              style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', padding: '9px 12px', border: 0, background: value === k ? DUE_LOOK[k].bg : 'transparent', color: value === k ? DUE_LOOK[k].color : t.textPrimary, fontSize: 13, fontWeight: value === k ? 700 : 500, cursor: 'pointer', textAlign: 'left' }}>
              <span style={{ flex: 1 }}>{DUE_LOOK[k].label}</span>
              {circle(counts[k], DUE_LOOK[k].color)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

/**
 * 1 Jan 2027 (client) — the Assign To column: when a Head gave the lead to
 * someone in their team, "Head → Employee" as badges; otherwise the names.
 */
export const AssignToCell: React.FC<{ t: AppTheme; assignedTo: string | null | undefined; byHead?: string | null }> = ({ t, assignedTo, byHead }) => {
  const names = String(assignedTo ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!names.length) return <span style={{ color: t.textSecondary }}>—</span>;
  const head = byHead?.trim() || null;
  const to = head ? names.filter((n) => n !== head) : names;
  if (!head || !to.length) return <span>{names.join(', ')}</span>;
  const dark = isDarkBg(t);
  const badge = (bg: string, fg: string, bd: string): React.CSSProperties => ({ display: 'inline-flex', alignItems: 'center', height: 20, padding: '0 7px', borderRadius: 6, fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap', background: bg, color: fg, border: `1px solid ${bd}` });
  return (
    <span title={`${head} (Head) assigned to ${to.join(', ')}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
      <span style={badge(dark ? 'rgba(245,158,11,0.2)' : '#fef3c7', dark ? '#fcd34d' : '#92400e', dark ? 'rgba(252,211,77,0.35)' : '#fde68a')}>{head}</span>
      <MdArrowForward size={14} aria-label="assigned to" style={{ color: t.textSecondary, flexShrink: 0 }} />
      {to.map((n) => <span key={n} style={badge(dark ? 'rgba(59,130,246,0.2)' : '#dbeafe', dark ? '#bfdbfe' : '#1e40af', dark ? 'rgba(147,197,253,0.35)' : '#bfdbfe')}>{n}</span>)}
    </span>
  );
};
