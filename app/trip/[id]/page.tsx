"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabase, ensureSignedIn } from "@/lib/supabase";

type Trip = { name: string; currency: string; invite_code: string };

export default function TripPage() {
  const { id } = useParams<{ id: string }>();
  const [trip, setTrip] = useState<Trip | null>(null);
  const [members, setMembers] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    ensureSignedIn()
      .then(async () => {
        const t = await supabase.from("trips").select("name,currency,invite_code").eq("id", id).single();
        if (t.error) throw new Error("Trip not found, or you haven't joined it.");
        setTrip(t.data);
        const m = await supabase.from("members").select("id,name").eq("trip_id", id).order("created_at");
        setMembers(m.data ?? []);
      })
      .catch((e) => setError(e.message));
  }, [id]);

  if (error) return <main className="p-4 text-red-600">{error}</main>;
  if (!trip) return <main className="p-4">Loading…</main>;

  const link = `${location.origin}/join/${trip.invite_code}`;
  return (
    <main className="mx-auto max-w-md p-4 space-y-4">
      <h1 className="text-2xl font-bold">{trip.name} <span className="text-base opacity-60">({trip.currency})</span></h1>
      <button
        className="w-full rounded bg-black p-2 text-white"
        onClick={async () => {
          if (navigator.share) await navigator.share({ title: trip.name, url: link }).catch(() => {});
          else { await navigator.clipboard.writeText(link); setCopied(true); }
        }}
      >
        {copied ? "Link copied!" : "Invite friends"}
      </button>
      <ul className="space-y-1">{members.map((m) => <li key={m.id}>{m.name}</li>)}</ul>
      <p className="text-sm opacity-60">Expenses coming in the next step.</p>
    </main>
  );
}
