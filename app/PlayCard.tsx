import Link from "next/link";

// The way into the games: big enough that nobody has to hunt for them.
const GAMES = [
  { href: "/play", title: "Play Horn Hop", blurb: "Fly the unicorn through the clouds", bg: "from-[#7c4dff] to-[#0b7a6f]" },
  { href: "/skip", title: "Play Sky Skip", blurb: "Hop across comets and rainbow ribbons", bg: "from-[#d6479b] to-[#5b3fb0]" },
];

export default function PlayCard() {
  return (
    <>
      {GAMES.map((x) => (
        <Link key={x.href} href={x.href} className={`flex min-h-[72px] items-center gap-4 rounded-2xl bg-gradient-to-r ${x.bg} p-4 text-white shadow-sm`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/unicorn.svg" alt="" className="size-14 rounded-2xl" />
          <span className="flex-1">
            <span className="block text-lg font-bold">{x.title}</span>
            <span className="block text-sm opacity-90">{x.blurb}</span>
          </span>
          <span aria-hidden className="text-2xl">›</span>
        </Link>
      ))}
    </>
  );
}
