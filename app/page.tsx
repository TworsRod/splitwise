"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase, ensureSignedIn } from "@/lib/supabase";
import Account from "./Account";
import Overview from "./Overview";

type Trip = { id: string; name: string; currency: string };

export default function Home() {
  const router = useRouter();
  const [trips, setTrips] = useState<Trip[]>([]);
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("SGD");
  const [me, setMe] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ensureSignedIn()
      .then(() => supabase.from("trips").select("id,name,currency").order("created_at", { ascending: false }))
      .then((r) => setTrips(r.data ?? []))
      .catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
    setMe(localStorage.getItem("myName") ?? "");
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await ensureSignedIn();
      const { data, error } = await supabase.rpc("create_trip", {
        trip_name: name, trip_currency: currency, my_name: me,
      });
      if (error) throw error;
      localStorage.setItem("myName", me);
      const t = await supabase.from("trips").select("id").eq("invite_code", data).single();
      router.push(`/trip/${t.data!.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-md p-4 space-y-6">
      <h1 className="text-2xl font-bold">Trip expenses</h1>
      <Account />
      <Overview />
      {trips.length > 0 && (
        <ul className="space-y-2">
          {trips.map((t) => (
            <li key={t.id}>
              <Link className="block rounded border p-3" href={`/trip/${t.id}`}>
                {t.name} <span className="text-sm opacity-60">({t.currency})</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={create} className="space-y-3">
        <h2 className="font-semibold">Start a new trip</h2>
        <input className="w-full rounded border p-2" placeholder="Trip name (e.g. Bali 2027)" required value={name} onChange={(e) => setName(e.target.value)} />
        <input className="w-full rounded border p-2" placeholder="Your name" required value={me} onChange={(e) => setMe(e.target.value)} />
        <input className="w-full rounded border p-2 uppercase" placeholder="Home currency (SGD)" required maxLength={3} minLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
        <button disabled={busy} className="w-full rounded bg-black p-2 text-white disabled:opacity-50">Create trip</button>
      </form>
      {error && <p className="text-red-600 text-sm">{error}</p>}
    </main>
  );
}
