// An uploaded photo that cannot be loaded (file missing on this server —
// e.g. on UAT, where only the database is copied and not the uploaded
// files — or a deleted file) used to show the browser's broken-image icon.
// Every <img> pointing at an uploaded file (/api/files/...) now falls back
// to a neutral picture instead: a person silhouette for avatars / small
// photos, a "photo not available" tile for larger previews. One listener
// for the whole app (an <img> error does not bubble, so it is caught in
// the capture phase), so no page needs its own handling. A component's own
// onError (e.g. WhoStrip's initials) still runs as before.

const svg = (body: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(body)}`;

export const AVATAR_PLACEHOLDER = svg(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
  '<rect width="64" height="64" fill="#e2e8f0"/>' +
  '<circle cx="32" cy="25" r="11" fill="#94a3b8"/>' +
  '<path d="M12 56c2-11 10-17 20-17s18 6 20 17z" fill="#94a3b8"/></svg>');

export const PHOTO_PLACEHOLDER = svg(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120">' +
  '<rect width="160" height="120" fill="#f1f5f9"/>' +
  '<rect x="58" y="34" width="44" height="34" rx="4" fill="none" stroke="#94a3b8" stroke-width="3"/>' +
  '<circle cx="70" cy="45" r="4" fill="#94a3b8"/><path d="M60 66l13-12 9 8 7-6 11 10z" fill="#94a3b8"/>' +
  '<text x="80" y="90" font-family="sans-serif" font-size="11" fill="#64748b" text-anchor="middle">Photo not available</text></svg>');

/** Which placeholder suits this <img>: avatar for round / small images. */
export function placeholderFor(img: HTMLImageElement): string {
  const cls = typeof img.className === 'string' ? img.className : '';
  const w = img.width || img.clientWidth || parseInt(img.style.width || '0', 10) || 0;
  return /rounded-full|avatar/i.test(cls) || (w > 0 && w <= 96) ? AVATAR_PLACEHOLDER : PHOTO_PLACEHOLDER;
}

export function installBrokenImageFallback(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('error', (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement)) return;
    // The placeholder is a data: URI, so it can never match again — no loop,
    // and a later real photo set on the same <img> is still handled.
    const src = img.getAttribute('src') || '';
    if (!src.includes('/api/files/')) return;
    img.src = placeholderFor(img);
  }, true);
}
