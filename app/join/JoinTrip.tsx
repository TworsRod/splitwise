"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase, ensureSignedIn } from "@/lib/supabase";
import { plain } from "@/lib/outbox";
import { dropInvite } from "@/lib/invite";
import EmailSignIn, { useAuth } from "../EmailSignIn";
import InstallSteps, { usePhoneBrowser } from "../InstallSteps";

type Preview = { name: string; unclaimed: { id: string; name: string }[] };

export default function JoinTrip({ code }: { code: string }) {
  const router = useRouter();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [claim, setClaim] = useState<string>(""); // "" = I'm someone new
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { user, ready } = useAuth();
  const phone = usePhoneBrowser();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
    setName(localStorage.getItem("myName") ?? "");
    ensureSignedIn()
      .then(() => supabase.rpc("trip_preview", { code }))
      // no signal isn't a bad link
      .then((r) => (r.error ? setError(plain(r.error.message)) : r.data ? setPreview(r.data as Preview) : setError("This invite link isn't valid.")))
      .catch((e) => setError(plain(e.message)));
  }, [code]);

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await ensureSignedIn();
      const mine = preview?.unclaimed.find((u) => u.id === claim)?.name ?? name;
      const { data, error } = await supabase.rpc("join_trip_as", { code, my_name: mine, claim: claim || null });
      if (error) throw error;
      localStorage.setItem("myName", mine);
      dropInvite(localStorage);
      router.replace(`/trip/${data}?joined=1`);
    } catch (err) {
      setError(plain((err as Error).message));
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-md space-y-4 p-4">
      <h1 className="text-2xl font-bold [overflow-wrap:anywhere]">You&apos;re invited{preview ? ` to ${preview.name}` : ""}</h1>
      {user && !ready && <EmailSignIn reason="First, sign in with your email" back={`/join/${code}`} invite={code} />}
      {user && !ready && phone === "" && <p className="text-sm text-subtle">You&apos;ll come straight back to this invite, then pick who you are.</p>}
      {ready && <form onSubmit={join} className="space-y-3">
        {preview && preview.unclaimed.length > 0 && (
          <fieldset className="space-y-1">
            <legend className="mb-1">Which one are you?</legend>
            {preview.unclaimed.map((u) => (
              <label key={u.id} className="flex items-center gap-2 rounded-xl border p-2 [overflow-wrap:anywhere]">
                <input type="radio" name="who" checked={claim === u.id} onChange={() => setClaim(u.id)} /> {u.name}
              </label>
            ))}
            <label className="flex items-center gap-2 rounded-xl border p-2 [overflow-wrap:anywhere]">
              <input type="radio" name="who" checked={claim === ""} onChange={() => setClaim("")} /> None of these, I&apos;m new
            </label>
          </fieldset>
        )}
        {claim === "" && (
          <label className="block text-sm font-medium">Your name<input className="mt-1 w-full rounded-xl border bg-input-bg p-3" required value={name} onChange={(e) => setName(e.target.value)} /></label>
        )}
        <button disabled={busy || !preview} className="w-full rounded-xl bg-primary p-2 text-on-primary disabled:opacity-50">Join trip</button>
      </form>}
      {error && <p role="alert" className="text-sm text-negative">{error}</p>}
      {error && <Link href="/" className="inline-flex min-h-[44px] items-center rounded-xl border px-5">Back to my trips</Link>}
      {ready && <InstallSteps />}
    </main>
  );
}
