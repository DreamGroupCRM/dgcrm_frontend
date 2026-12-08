// UAT — the client-testing copy of DGCRM (uat.<site>, its own masked
// database). Marks every page so nobody mistakes it for the live system:
// a ribbon at the top, and "[UAT]" in the browser tab. Shown when the API
// reports environment "uat" (GET /api/server-time) or the address starts
// with "uat." — never on the live site.
import React, { useEffect, useState } from 'react';
import axiosInstance from '../../services/axiosConfig';

const hostLooksUat = () => /^uat[.-]/i.test(window.location.hostname);

export const UatBanner: React.FC = () => {
  const [uat, setUat] = useState(hostLooksUat());

  useEffect(() => {
    let cancelled = false;
    axiosInstance.get('/server-time')
      .then((res) => { if (!cancelled && res.data?.data?.environment === 'uat') setUat(true); })
      .catch(() => { /* the host name check still applies */ });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!uat) return;
    const mark = () => { if (!document.title.startsWith('[UAT]')) document.title = `[UAT] ${document.title}`; };
    mark();
    const titleEl = document.querySelector('title');
    const obs = titleEl ? new MutationObserver(mark) : null;
    if (titleEl && obs) obs.observe(titleEl, { childList: true });
    return () => obs?.disconnect();
  }, [uat]);

  if (!uat) return null;
  return (
    <div role="status" aria-label="Test environment"
      style={{
        position: 'fixed', top: 0, left: '50%', transform: 'translateX(-50%)', zIndex: 100000, pointerEvents: 'none',
        background: '#b45309', color: '#fff', fontSize: 11.5, fontWeight: 800, letterSpacing: 0.3,
        padding: '3px 14px', borderRadius: '0 0 8px 8px', boxShadow: '0 2px 6px rgba(0,0,0,0.25)', whiteSpace: 'nowrap',
        maxWidth: 'calc(100vw - 16px)', overflow: 'hidden', textOverflow: 'ellipsis',
      }}>
      UAT · TEST ENVIRONMENT — data is masked, e-mails go to the test inbox
    </div>
  );
};

export default UatBanner;
