// Client review — marks a booking that has a Joint Owner (Payment Due,
// Payment Received, Customer Details): a small round "J" that takes almost
// no room. Hover / focus shows the name; the customer on the row is the
// Primary Owner.
import React from 'react';

export const JointOwnerBadge: React.FC<{ name?: string | null }> = ({ name }) => {
  if (!name) return null;
  return (
    <span tabIndex={0} title={`Joint Owner: ${name}`} aria-label={`Joint Owner: ${name}`}
      className="inline-flex items-center justify-center"
      style={{ marginLeft: 4, width: 15, height: 15, borderRadius: '50%', fontSize: 9, fontWeight: 800, lineHeight: 1, background: '#7c3aed', color: '#ffffff', verticalAlign: 'middle', flexShrink: 0, cursor: 'help' }}>
      J
    </span>
  );
};

export default JointOwnerBadge;
