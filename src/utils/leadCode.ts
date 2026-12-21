// V_32.0 (client review) — a lead's Lead ID ("L0012"): its own id with an L
// in front, so every lead has one and it never changes. Searchable on the
// Leads page. Same rule as the backend's shared/leadCode.ts.
export const leadCode = (id: number | string): string => `L${String(id).padStart(4, '0')}`;

// V_32.0 (client review) — the lead sources on the Leads page filter and the
// Add Lead form (value = key; same list as the backend's LEAD_SOURCE_KEYS).
// Older leads may hold the same source written differently ("Channel
// Partner"); sourceKey() matches them to these keys.
export const LEAD_SOURCE_OPTIONS: { value: string; label: string }[] = [
  { value: 'phone-call', label: 'Phone Call' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'channel-partner', label: 'Channel Partner' },
  { value: 'website', label: 'Website' },
  { value: 'referral', label: 'Referral' },
  { value: 'walk-in', label: 'Walk-in' },
  { value: 'other', label: 'Other' },
];
/** "Channel Partner" / "channel_partner" → "channel-partner". */
export const sourceKey = (s: string | null | undefined): string => String(s ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-');
/** The label for a stored source — a known key's label, else the text as stored. */
export const sourceLabel = (s: string | null | undefined): string =>
  LEAD_SOURCE_OPTIONS.find((o) => o.value === sourceKey(s))?.label ?? String(s ?? '');
