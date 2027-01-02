// Remembers where this phone was last: inside a trip (its id) or on the home list ("home").
const KEY = "lastTrip", OPENED = "openedTrip", LAUNCHED = "launched";
export const setLast = (v: string) => { try { localStorage.setItem(KEY, v); if (v !== "home") localStorage.setItem(OPENED, v); } catch { /* optional */ } };
export const getLast = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
// the trip last opened, even after going back to the list: shortcuts and shared receipts aim here
export const getOpened = () => { try { return localStorage.getItem(OPENED) ?? getLast(); } catch { return null; } };
// true only the first time the home page opens in this app session (a fresh launch), so pressing Back to home stays on home
export function isLaunch(): boolean {
  try { if (sessionStorage.getItem(LAUNCHED)) return false; sessionStorage.setItem(LAUNCHED, "1"); return true; } catch { return false; }
}
// signing out leaves nothing about your trips behind for whoever uses this phone next
const YOURS = /^(snap|outbox|defaults|mine|seen|plan):|^(homeTrips|lastTrip|openedTrip|myName|descHist|recentAdds)$/;
type Keys = Pick<Storage, "length" | "key" | "removeItem">;
export function forgetPhoneData(store: Keys) {
  for (const k of Array.from({ length: store.length }, (_, i) => store.key(i)!)) if (YOURS.test(k)) store.removeItem(k);
}
export const forgetLaunch = () => { try { sessionStorage.removeItem(LAUNCHED); } catch { /* optional */ } };
// where a fresh launch should go: the last trip if it is still open to this person, otherwise nowhere
export function resumeTarget(last: string | null, trips: { id: string; archived_at: string | null }[]): string | null {
  const t = last && last !== "home" ? trips.find((x) => x.id === last && !x.archived_at) : null;
  return t ? `/trip/${t.id}` : null;
}
