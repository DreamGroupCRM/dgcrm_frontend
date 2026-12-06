// V_31.0 — pick several options from a list: each choice shows as a chip
// with its own × and a "Clear all" link. Used by Payment Received's
// Building Name filter.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MdClose, MdKeyboardArrowDown, MdSearch } from 'react-icons/md';

export interface MultiSelectTheme {
  inputBg: string; inputBorder: string; inputText: string; textSecondary: string; surfaceBg: string; surfaceBorder: string; insetBg: string;
}

export const MultiSelectChips: React.FC<{
  t: MultiSelectTheme;
  label: string;
  options: { value: string; label: string }[];
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}> = ({ t, label, options, value, onChange, placeholder = '--Select--' }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const labelOf = useMemo(() => new Map(options.map((o) => [o.value, o.label])), [options]);
  const shown = options.filter((o) => !query.trim() || o.label.toLowerCase().includes(query.trim().toLowerCase()));
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);

  return (
    <div ref={boxRef} style={{ position: 'relative' }}>
      <div className="flex items-center justify-between" style={{ marginBottom: 5 }}>
        <label style={{ fontSize: 10.5, fontWeight: 700, color: t.textSecondary, textTransform: 'uppercase', letterSpacing: 0.3 }}>{label}</label>
        {value.length > 0 && (
          <button type="button" onClick={() => onChange([])}
            style={{ background: 'none', border: 'none', padding: 0, fontSize: 10.5, fontWeight: 700, color: '#dc2626', cursor: 'pointer' }}>
            Clear all
          </button>
        )}
      </div>
      <div role="combobox" aria-label={label} tabIndex={0} aria-haspopup="listbox" aria-expanded={open}
        onClick={() => setOpen((o) => !o)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((o) => !o); } }}
        className="flex items-center flex-wrap gap-1"
        style={{ minHeight: 38, background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 10, padding: '4px 28px 4px 6px', cursor: 'pointer', position: 'relative' }}>
        {value.length === 0 && <span style={{ fontSize: 12, color: t.inputText, padding: '0 4px' }}>{placeholder}</span>}
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-md"
            style={{ background: '#dbeafe', color: '#1d4ed8', fontSize: 11, fontWeight: 700, padding: '2px 4px 2px 7px', maxWidth: '100%' }}>
            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{labelOf.get(v) ?? v}</span>
            <button type="button" aria-label={`Remove ${labelOf.get(v) ?? v}`} onClick={(e) => { e.stopPropagation(); toggle(v); }}
              style={{ background: 'none', border: 'none', padding: 0, display: 'flex', cursor: 'pointer', color: '#1d4ed8' }}>
              <MdClose size={13} />
            </button>
          </span>
        ))}
        <MdKeyboardArrowDown size={16} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', color: t.textSecondary, pointerEvents: 'none' }} />
      </div>
      {open && (
        <div role="listbox" aria-multiselectable="true"
          style={{ position: 'absolute', zIndex: 40, top: '100%', left: 0, right: 0, marginTop: 4, background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 10, boxShadow: '0 10px 28px rgba(0,0,0,0.15)', padding: 6 }}>
          <div className="flex items-center gap-1.5" style={{ background: t.insetBg, borderRadius: 8, padding: '5px 8px', marginBottom: 4 }}>
            <MdSearch size={14} style={{ color: t.textSecondary }} />
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search"
              style={{ background: 'transparent', border: 'none', outline: 'none', fontSize: 12, color: t.inputText, width: '100%' }} />
          </div>
          <div style={{ maxHeight: 220, overflowY: 'auto' }}>
            {shown.length === 0 && <div style={{ fontSize: 12, color: t.textSecondary, padding: 8 }}>No matches</div>}
            {shown.map((o) => (
              <label key={o.value} className="flex items-center gap-2" style={{ fontSize: 12, color: t.inputText, padding: '6px 8px', borderRadius: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={value.includes(o.value)} onChange={() => toggle(o.value)} />
                {o.label}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default MultiSelectChips;
