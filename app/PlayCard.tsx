import Link from "next/link";

// The way into Horn Hop: big enough that nobody has to hunt for it.
export default function PlayCard() {
  return (
    <Link href="/play" className="flex min-h-[72px] items-center gap-4 rounded-2xl bg-gradient-to-r from-[#7c4dff] to-[#0b7a6f] p-4 text-white shadow-sm">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.svg" alt="" className="size-14 rounded-2xl" />
      <span className="flex-1">
        <span className="block text-lg font-bold">Play Horn Hop</span>
        <span className="block text-sm opacity-90">Fly the unicorn through the clouds</span>
      </span>
      <span aria-hidden className="text-2xl">›</span>
    </Link>
  );
}
