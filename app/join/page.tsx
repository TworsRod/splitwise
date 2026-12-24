"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { keepInvite, keptInvite } from "@/lib/invite";
import JoinTrip from "./JoinTrip";

// /join#CODE: what follows the # is never sent to a server, so the invite code stays out of its logs.
export default function Page() {
  const [code, setCode] = useState<string | null>(null); // null until the address has been read
  useEffect(() => {
    const read = () => {
      const sent = /^#([A-Za-z0-9]{6,64})$/.exec(location.hash)?.[1]; // signing in also uses the #, but never looks like a code
      if (sent) { keepInvite(localStorage, sent); history.replaceState(null, "", location.pathname); }
      setCode((was) => sent ?? was ?? keptInvite(localStorage) ?? "");
    };
    read();
    addEventListener("hashchange", read); // another invite pasted into the same tab
    return () => removeEventListener("hashchange", read);
  }, []);
  if (code === null) return null;
  if (code) return <JoinTrip key={code} code={code} />;
  return (
    <main className="mx-auto w-full max-w-md space-y-4 p-4">
      <h1 className="text-2xl font-bold">That link isn&apos;t complete</h1>
      <p className="text-sm">Ask your friend to send the invite link again, or paste it on your trips page.</p>
      <Link href="/" className="inline-flex min-h-[44px] items-center rounded-xl border px-5">Go to my trips</Link>
    </main>
  );
}
