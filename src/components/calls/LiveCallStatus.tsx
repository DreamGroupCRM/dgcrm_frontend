// V_31.0 (client review) — the header's small "Live" dot for the phone call
// popups: green = connected, grey = reconnecting, and a note when this login
// gets no popups (not linked to an employee). Clicking it turns on browser
// alerts, so a call also shows while the CRM tab is in the background.
import React, { useEffect, useState } from 'react';
import { getLiveStatus, LiveStatus, subscribeLiveStatus } from '../../services/liveCallService';

const permissionOf = (): NotificationPermission | 'unsupported' =>
  (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

const LiveCallStatus: React.FC<{ isDark: boolean }> = ({ isDark }) => {
  const [status, setStatus] = useState<LiveStatus>(getLiveStatus());
  const [permission, setPermission] = useState(permissionOf());
  useEffect(() => subscribeLiveStatus(setStatus), []);

  if (status.state === 'starting') return null;
  // The call tables are not set up on this server: nothing to show.
  if (status.state === 'off' && status.reason !== 'no_employee') return null;

  const off = status.state === 'off';
  const live = status.state === 'live';
  const color = live ? '#16a34a' : off ? '#94a3b8' : '#f59e0b';
  const label = live ? 'Live' : off ? 'Calls off' : 'Reconnecting';
  const canAsk = live && permission === 'default';
  const title = off
    ? 'Call popups are off for this login: it is not linked to an employee. Popups come to the employee picked on the DGCRM Calls phone.'
    : live
      ? `Call popups connected.${permission === 'granted' ? ' Browser alerts are on.' : permission === 'denied' ? ' Browser alerts are blocked in this browser\'s site settings.' : ' Click to turn on browser alerts for calls.'}`
      : 'Reconnecting to call popups…';

  const ask = async () => {
    if (!canAsk) return;
    try { setPermission(await Notification.requestPermission()); } catch { /* unsupported */ }
  };

  return (
    <button type="button" onClick={ask} title={title} aria-label={title}
      className="flex items-center gap-1.5"
      style={{
        border: `1px solid ${isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.12)'}`, borderRadius: 999,
        padding: '3px 9px', background: 'transparent', cursor: canAsk ? 'pointer' : 'default',
        fontSize: 11.5, fontWeight: 600, color: isDark ? '#cbd5e1' : '#334155', whiteSpace: 'nowrap',
      }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: color, boxShadow: live ? `0 0 0 3px ${color}33` : undefined }} />
      {label}
      {canAsk && <span style={{ fontWeight: 500, opacity: 0.85 }}>· Turn on alerts</span>}
    </button>
  );
};

export default LiveCallStatus;
