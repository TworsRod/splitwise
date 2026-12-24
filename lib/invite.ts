/** The invite code in whatever was pasted: a whole link (old /join/CODE or new /join#CODE, maybe inside a chat message) or just the code. */
export function inviteCode(text: string): string | null {
  const t = text.trim();
  return (t.match(/\/join[/#]([A-Za-z0-9]{6,64})(?![A-Za-z0-9_=-])/) ?? t.match(/^([A-Za-z0-9]{6,64})$/))?.[1] ?? null;
}

// The code waits on the phone for a day, so it survives signing in by email (which can open a new page)
// without having to sit in the address.
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export function keepInvite(store: Store, code: string, now = Date.now()) {
  try { store.setItem("invite", JSON.stringify({ code, at: now })); } catch { /* private mode: this page still has it */ }
}
export function keptInvite(store: Store, now = Date.now()): string | null {
  try { const v = JSON.parse(store.getItem("invite") ?? "null"); return v && now - v.at < 864e5 ? v.code : null; } catch { return null; }
}
export function dropInvite(store: Store) {
  try { store.removeItem("invite"); } catch { /* optional */ }
}
