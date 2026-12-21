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
  // "0.8.0-12", not "0.8.0+12": IIS refuses a URL with "+" in its path (404).
  const res = await axiosInstance.get(`/app-releases/calls/${encodeURIComponent(version.replace('+', '-'))}/file`, {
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

/** "DGCRM-Calls-0.7.0-11-ec791c4.apk" → "0.7.0+11" (the build workflow's file name); '' if it does not say. */
export const versionFromFileName = (name: string): string => {
  const m = /(\d{1,3}\.\d{1,3}\.\d{1,3})[-+_](\d{1,6})(?!\d)/.exec(name);
  return m ? `${m[1]}+${m[2]}` : '';
};

/** Client review — Admin / Super Admin upload an APK by hand (Settings → Calls App). */
export async function uploadAppRelease(file: File, version: string, onProgress?: (pct: number) => void): Promise<{ version: string; size: number }> {
  const res = await axiosInstance.post('/app-releases/calls/upload', file, {
    headers: { 'Content-Type': 'application/vnd.android.package-archive', 'X-App-Version': version },
    timeout: 15 * 60 * 1000,
    onUploadProgress: (e) => { if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100)); },
  });
  return { version: res.data.version, size: res.data.size };
}
