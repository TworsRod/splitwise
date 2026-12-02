"use client";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase, ensureSignedIn } from "@/lib/supabase";

export default function Join() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
  useEffect(() => setName(localStorage.getItem("myName") ?? ""), []);

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await ensureSignedIn();
      const { data, error } = await supabase.rpc("join_trip", { code, my_name: name });
      if (error) throw error;
      localStorage.setItem("myName", name);
      router.replace(`/trip/${data}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-md p-4 space-y-4">
      <h1 className="text-2xl font-bold">You&apos;re invited</h1>
      <p>Pop in your name and you&apos;re in. No password needed.</p>
      <form onSubmit={join} className="space-y-3">
        <input className="w-full rounded border p-2" placeholder="Your name" required value={name} onChange={(e) => setName(e.target.value)} />
        <button disabled={busy} className="w-full rounded bg-black p-2 text-white disabled:opacity-50">Join trip</button>
      </form>
      {error && <p className="text-red-600 text-sm">{error}</p>}
    </main>
  );
}
