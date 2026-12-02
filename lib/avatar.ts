// Each person keeps the same colour everywhere: it comes from their member id, so no setup and nothing to store.
export function hueFor(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return (h * 137) % 360; // spreads similar ids apart around the colour wheel
}
export const initial = (name: string) => (name.trim().charAt(0) || "?").toUpperCase();
