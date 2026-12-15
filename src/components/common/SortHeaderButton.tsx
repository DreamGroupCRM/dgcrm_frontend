// Client review — a sortable table header (Building Details, Received Date):
// click cycles ascending → descending → off. White ▲▼ with a little gap; the
// active arrow stays full white, the other dims. Shared by Payment Received,
// Payment Due and Customer Details so every list sorts the same way.
import React from 'react';

export type SortDir = '' | 'asc' | 'desc';
export const nextSortDir = (d: SortDir): SortDir => (d === 'asc' ? 'desc' : d === 'desc' ? '' : 'asc');

export const SortHeaderButton: React.FC<{ label: string; dir: SortDir; onClick: () => void }> = ({ label, dir, onClick }) => (
  <button type="button" onClick={onClick}
    title={dir === 'asc' ? 'Sorted ascending (click for descending)' : dir === 'desc' ? 'Sorted descending (click to clear)' : `Sort by ${label}`}
    aria-label={`Sort by ${label}`}
    className="inline-flex items-center gap-1" style={{ background: 'none', border: 'none', padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap' }}>
    {label}
    <span style={{ display: 'inline-flex', flexDirection: 'column', gap: 2, lineHeight: 0.7, fontSize: 8, color: '#ffffff' }} aria-hidden="true">
      <span style={{ opacity: dir === 'desc' ? 0.55 : 1 }}>▲</span>
      <span style={{ opacity: dir === 'asc' ? 0.55 : 1 }}>▼</span>
    </span>
  </button>
);

export default SortHeaderButton;
