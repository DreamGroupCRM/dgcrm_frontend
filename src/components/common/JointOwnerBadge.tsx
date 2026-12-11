// Client review — marks a booking that has a Joint Owner (Payment Due,
// Payment Received, Customer Details). Hover / focus shows the name; the
// customer on the row is the Primary Owner.
import React from 'react';
import { MdPeopleAlt } from 'react-icons/md';

export const JointOwnerBadge: React.FC<{ name?: string | null }> = ({ name }) => {
  if (!name) return null;
  return (
    <span tabIndex={0} title={`Joint Owner: ${name}`} aria-label={`Joint Owner: ${name}`}
      className="inline-flex items-center gap-0.5"
      style={{ marginLeft: 6, padding: '1px 6px', borderRadius: 999, fontSize: 9.5, fontWeight: 800, background: '#ede9fe', color: '#6d28d9', verticalAlign: 'middle', whiteSpace: 'nowrap', cursor: 'help' }}>
      <MdPeopleAlt size={12} aria-hidden="true" /> Joint
    </span>
  );
};

export default JointOwnerBadge;
