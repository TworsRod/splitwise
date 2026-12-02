"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase, ensureSignedIn } from "@/lib/supabase";
import { useAuth } from "./EmailSignIn";
import PullToRefresh from "./PullToRefresh";
import Account from "./Account";
import Overview from "./Overview";

function QuickSplit() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [friend, setFriend] = useState("");
  const [me, setMe] = useState("");
  const [currency, setCurrency] = useState("SGD");
  const [err, setErr] = useState("");
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
  useEffect(() => { setMe(localStorage.getItem("myName") ?? ""); }, []);
  if (!open) return <button className="w-full rounded border p-3" onClick={() => setOpen(true)}>Quick split with one friend</button>;
  return (
    <form className="space-y-3 rounded border p-3" onSubmit={async (e) => {
      e.preventDefault();
      try {
        await ensureSignedIn();
        const { data: code, error } = await supabase.rpc("create_trip", { trip_name: `${me} & ${friend}`, trip_currency: currency, my_name: me });
        if (error) throw error;
        const t = await supabase.from("trips").select("id").eq("invite_code", code).single();
        const p = await supabase.rpc("add_placeholder", { p_trip: t.data!.id, p_name: friend });
        if (p.error) throw p.error;
        localStorage.setItem("myName", me);
        router.push(`/trip/${t.data!.id}`);
      } catch (x) { setErr((x as Error).message); }
    }}>
      <p className="text-sm opacity-70">A two-person tab you can keep adding to over time, outside any trip.</p>
      <label className="block text-sm">Your name<input className="w-full rounded border p-2" required value={me} onChange={(e) => setMe(e.target.value)} /></label>
      <label className="block text-sm">Friend&apos;s name<input className="w-full rounded border p-2" required value={friend} onChange={(e) => setFriend(e.target.value)} /></label>
      <label className="block text-sm">Currency<input className="w-full rounded border p-2 uppercase" required minLength={3} maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} /></label>
      <div className="flex gap-2">
        <button className="flex-1 rounded bg-primary p-2 text-on-primary">Start tab</button>
        <button type="button" className="rounded border px-3" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      {err && <p role="alert" className="text-sm text-negative">{err}</p>}
    </form>
  );
}

type Trip = { id: string; name: string; currency: string; archived_at: string | null };

export default function Home() {
  const router = useRouter();
  const [trips, setTrips] = useState<Trip[]>([]);
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("SGD");
  const [me, setMe] = useState("");
  const [local, setLocal] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { ready } = useAuth();

  useEffect(() => {
    ensureSignedIn()
      .then(() => supabase.from("trips").select("id,name,currency,archived_at").order("created_at", { ascending: false }))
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
      if (local.length === 3) await supabase.rpc("set_local_currency", { p_trip: t.data!.id, p_currency: local });
      router.push(`/trip/${t.data!.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-md p-4 space-y-6">
      <PullToRefresh onRefresh={() => location.reload()} />
      <h1 className="text-2xl font-bold">Trip expenses</h1>
      <Account />
      <Overview />
      {trips.filter((t) => !t.archived_at).length > 0 && (
        <ul className="space-y-2">
          {trips.filter((t) => !t.archived_at).map((t) => (
            <li key={t.id}>
              <Link className="block rounded border p-3" href={`/trip/${t.id}`}>
                {t.name} <span className="text-sm opacity-60">({t.currency})</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {trips.some((t) => t.archived_at) && (
        <details className="text-sm">
          <summary className="cursor-pointer opacity-70">Archived trips</summary>
          <ul className="mt-2 space-y-2">
            {trips.filter((t) => t.archived_at).map((t) => (
              <li key={t.id}><Link className="block rounded border p-3 opacity-70" href={`/trip/${t.id}`}>{t.name}</Link></li>
            ))}
          </ul>
        </details>
      )}
      {ready ? <QuickSplit /> : <p className="rounded bg-notice p-3 text-sm text-notice-fg">Sign in with your email above to start a trip or log expenses. Joining a friend&apos;s trip works the same way.</p>}
      {ready && <form onSubmit={create} className="space-y-3">
        <h2 className="font-semibold">Start a new trip</h2>
        <label className="block text-sm">Trip name
          <input className="w-full rounded border p-2" placeholder="e.g. Bali 2027" required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block text-sm">Your name
          <input className="w-full rounded border p-2" required value={me} onChange={(e) => setMe(e.target.value)} />
        </label>
        <label className="block text-sm">Home currency (3 letters, e.g. SGD)
          <input className="w-full rounded border p-2 uppercase" required maxLength={3} minLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
        </label>
        <label className="block text-sm">Destination currency (optional, e.g. VND)
          <input className="w-full rounded border p-2 uppercase" maxLength={3} value={local} onChange={(e) => setLocal(e.target.value.toUpperCase())} />
          <span className="text-xs opacity-60">New expenses start in this currency. Balances stay in your home currency.</span>
        </label>
        <button disabled={busy} className="w-full rounded bg-primary p-2 text-on-primary disabled:opacity-50">Create trip</button>
      </form>}
      {error && <p className="text-negative text-sm">{error}</p>}
    </main>
  );
}
