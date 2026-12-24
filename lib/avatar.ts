// Each person keeps the same colour everywhere: it comes from their member id, so no setup and nothing to store.
export function hueFor(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return (h * 137) % 360; // spreads similar ids apart around the colour wheel
}
// the first whole character: charAt(0) cuts an emoji in half and shows a broken box
export const initial = (name: string) => ([...new Intl.Segmenter().segment(name.trim())][0]?.segment ?? "?").toUpperCase();
