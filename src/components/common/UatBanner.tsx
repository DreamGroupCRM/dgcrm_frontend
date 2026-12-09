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
  // Desktop: a slim ribbon at the top centre (over the header's empty middle).
  // Phones / tablets (< 1024px) have no free space in the header, so there
  // it is a small "UAT" tag in the bottom-left corner instead, and never
  // covers the page's own header. Clicks always pass through it.
  return (
    <>
      <style>{`
        .uat-ribbon { position: fixed; top: 0; left: 50%; transform: translateX(-50%); z-index: 100000; pointer-events: none;
          background: #b45309; color: #fff; font-size: 11.5px; font-weight: 800; letter-spacing: 0.3px;
          padding: 3px 14px; border-radius: 0 0 8px 8px; box-shadow: 0 2px 6px rgba(0,0,0,0.25); white-space: nowrap; }
        .uat-ribbon .uat-short { display: none; }
        @media (max-width: 1023px) {
          .uat-ribbon { top: auto; bottom: 8px; left: 8px; transform: none; padding: 2px 8px; border-radius: 6px;
            font-size: 10.5px; opacity: 0.9; }
          .uat-ribbon .uat-long { display: none; }
          .uat-ribbon .uat-short { display: inline; }
        }
      `}</style>
      <div role="status" aria-label="Test environment" className="uat-ribbon">
        <span className="uat-long">UAT · TEST ENVIRONMENT — data is masked, e-mails go to the test inbox</span>
        <span className="uat-short">UAT</span>
      </div>
    </>
  );
};

export default UatBanner;
