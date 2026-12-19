// src/components/common/StatusBadge.tsx
// Client review — a payment's status as a round badge: white tick on green =
// Approved, white X on red = UnApproved. Shared by Payment Received and the
// Payment History table so both look the same.
import React from 'react';
import { MdCheck, MdClose } from 'react-icons/md';

export const STATUS_BADGE_COLORS = { approved: '#16a34a', pending: '#dc2626' } as const;

export const StatusBadge: React.FC<{ approved: boolean; size?: number }> = ({ approved, size = 20 }) => (
  <span aria-hidden="true" style={{
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: size, height: size, borderRadius: '50%',
    background: approved ? STATUS_BADGE_COLORS.approved : STATUS_BADGE_COLORS.pending, color: '#fff', flexShrink: 0,
  }}>
    {approved ? <MdCheck size={Math.round(size * 0.72)} style={{ display: 'block' }} /> : <MdClose size={Math.round(size * 0.72)} style={{ display: 'block' }} />}
  </span>
);

export default StatusBadge;
