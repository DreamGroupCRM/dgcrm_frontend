// UAT — true on the client-testing copy (the API reports environment "uat"
// on GET /api/server-time, or the address starts with "uat."). Never true
// on the live site. Asked once and remembered for the session.
import { useEffect, useState } from 'react';
import axiosInstance from '../services/axiosConfig';

const hostLooksUat = () => typeof window !== 'undefined' && /^uat[.-]/i.test(window.location.hostname);
let cached: Promise<boolean> | null = null;

export function loadIsUat(): Promise<boolean> {
  if (!cached) {
    cached = axiosInstance.get('/server-time')
      .then((res) => res.data?.data?.environment === 'uat' || hostLooksUat())
      .catch(() => hostLooksUat());
  }
  return cached;
}

export function useIsUat(): boolean {
  const [uat, setUat] = useState(hostLooksUat());
  useEffect(() => {
    let alive = true;
    loadIsUat().then((v) => { if (alive) setUat(v); });
    return () => { alive = false; };
  }, []);
  return uat;
}
