// V_31.0 — a small hover tooltip. Rendered in a portal at a fixed position
// so a table's own scroll box never clips it; the native `title` stays on
// the child for keyboard / screen-reader users.
import React, { useState } from 'react';
import { createPortal } from 'react-dom';

export const HoverTip: React.FC<{ text: string; children: React.ReactNode }> = ({ text, children }) => {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  if (!text) return <>{children}</>;
  return (
    <span
      onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPos({ x: r.left + r.width / 2, y: r.top }); }}
      onMouseLeave={() => setPos(null)}
      onFocus={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPos({ x: r.left + r.width / 2, y: r.top }); }}
      onBlur={() => setPos(null)}
      style={{ display: 'inline-flex' }}
    >
      {children}
      {pos && createPortal(
        <span role="tooltip" style={{
          position: 'fixed', left: pos.x, top: pos.y - 8, transform: 'translate(-50%, -100%)', zIndex: 10000,
          maxWidth: 320, padding: '7px 10px', borderRadius: 8, background: '#1e293b', color: '#fff',
          fontSize: 11.5, fontWeight: 600, lineHeight: 1.45, boxShadow: '0 6px 20px rgba(0,0,0,0.25)', pointerEvents: 'none', whiteSpace: 'pre-line', textAlign: 'left',
        }}>{text}</span>,
        document.body,
      )}
    </span>
  );
};
