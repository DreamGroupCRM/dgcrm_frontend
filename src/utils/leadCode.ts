// V_32.0 (client review) — a lead's Lead ID ("L0012"): its own id with an L
// in front, so every lead has one and it never changes. Searchable on the
// Leads page. Same rule as the backend's shared/leadCode.ts.
export const leadCode = (id: number | string): string => `L${String(id).padStart(4, '0')}`;
