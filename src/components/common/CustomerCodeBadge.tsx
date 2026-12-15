// Client review — the Customer ID ("C002") shown as one consistent badge on
// Customer Details, Payment Due and Payment Received: a small rectangle
// (5px corners) with a soft indigo fill and border. Styles live in
// styles/master.css (.cust-code-badge) so light/dark follow html.dark.
// Pass onClick to make it a link (e.g. open the customer).
import React from 'react';

export const CustomerCodeBadge: React.FC<{
  code?: string | null;
  onClick?: () => void;
  title?: string;
  style?: React.CSSProperties;
}> = ({ code, onClick, title, style }) => {
  if (!code) return null;
  if (onClick) {
    return (
      <button type="button" className="cust-code-badge cust-code-badge--link" onClick={onClick} title={title ?? 'Open customer'} style={style}>
        {code}
      </button>
    );
  }
  return <span className="cust-code-badge" title={title ?? 'Customer ID'} style={style}>{code}</span>;
};

export default CustomerCodeBadge;
