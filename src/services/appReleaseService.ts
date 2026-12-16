// src/services/appReleaseService.ts
// V_31.0 (client review) — the DGCRM Calls Android app, downloaded from the
// Leads page. The app's build workflow uploads each new APK to the CRM
// (backend modules/appReleases); the latest and the one before it are kept.
import axiosInstance from './axiosConfig';

export interface AppRelease { version: string; sha256: string; size: number; uploaded_at: string }

export async function fetchAppReleases(): Promise<AppRelease[]> {
  const res = await axiosInstance.get('/app-releases/calls');
  return res.data?.success ? (res.data.data as AppRelease[]) : [];
}

/** "0.7.0+11" → "0.7.0 (build 11)" */
export const versionLabel = (v: string) => {
  const [name, build] = v.split('+');
  return build ? `${name} (build ${build})` : name;
};

/** Downloads one kept APK ("latest" or an exact version) with the login's session. */
export async function downloadAppRelease(version: string): Promise<void> {
  const res = await axiosInstance.get(`/app-releases/calls/${encodeURIComponent(version)}/file`, {
    responseType: 'blob',
    // An APK is tens of MB: give slow office connections time.
    timeout: 10 * 60 * 1000,
  });
  const blob = new Blob([res.data], { type: 'application/vnd.android.package-archive' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `DGCRM-Calls-${version.replace('+', '-')}.apk`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
