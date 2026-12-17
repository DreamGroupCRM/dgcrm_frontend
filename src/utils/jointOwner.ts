// Client review — a booking's Joint Owner. The server keeps their First
// Name in joint_owner_name (a Joint Owner saved before the name was split
// has the whole name there) and Middle / Last Name in their own fields.
// The customer portal gets only the full name, in joint_owner_name.
export const jointOwnerFullName = (c: { joint_owner_name?: string | null; joint_owner_middle_name?: string | null; joint_owner_last_name?: string | null } | null | undefined): string | null => {
  if (!c) return null;
  const name = [c.joint_owner_name, c.joint_owner_middle_name, c.joint_owner_last_name].map((v) => (v ?? '').trim()).filter(Boolean).join(' ');
  return name || null;
};
