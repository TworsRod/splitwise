import { hueFor, initial } from "@/lib/avatar";

export default function Avatar({ id, name, size = "size-9" }: { id: string; name: string; size?: string }) {
  return <span className={`avatar grid ${size} shrink-0 place-items-center rounded-full text-sm font-semibold`} style={{ "--h": hueFor(id) } as React.CSSProperties} aria-hidden>{initial(name)}</span>;
}
