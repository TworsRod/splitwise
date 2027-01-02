"use client";
import { initial } from "@/lib/avatar";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase, ensureSignedIn } from "@/lib/supabase";
import { useAuth } from "./EmailSignIn";
import PullToRefresh from "./PullToRefresh";
import Account from "./Account";
import { useTripBalances } from "./useTripBalances";
import Money from "./Money";
import { coverColour, dateRange } from "@/lib/tripLook";
import { plain } from "@/lib/outbox";
import Sheet from "./Sheet";
import { makeTrip } from "./makeTrip";
import { planRestore } from "@/lib/restore";
import Hint from "./Hint";
import Tour from "./Tour";
import { usePhoneBrowser } from "./InstallSteps";
import ErrorCard from "./ErrorCard";
import { getLast, getOpened, isLaunch, resumeTarget, setLast } from "@/lib/lastTrip";
import { inviteCode, keepInvite } from "@/lib/invite";
import dynamic from "next/dynamic";
const CurrencyPicker = dynamic(() => import("./CurrencyPicker"), { loading: () => <div className="skeleton h-12" aria-hidden /> });

// create_trip answers with the invite code; joining your own trip again gives back its id (and keeps the code out of web addresses)
async function newTrip(trip_name: string, trip_currency: string, my_name: string): Promise<string> {
  const made = await supabase.rpc("create_trip", { trip_name, trip_currency, my_name });
  if (made.error) throw made.error;
  const t = await supabase.rpc("join_trip_as", { code: made.data, my_name });
  if (t.error) throw t.error;
  return t.data as string;
}

// Phones can't always open a link from a chat inside the Home Screen app, so it can be pasted instead.
function PasteInvite() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  return (
    <form className="space-y-1 text-sm" onSubmit={(e) => {
      e.preventDefault();
      const code = inviteCode(text);
      if (!code) return setErr("That doesn't look like an invite link from this app.");
      keepInvite(localStorage, code);
      router.push("/join");
    }}>
      <label htmlFor="invite" className="block font-medium">Have an invite link? Paste it here</label>
      <div className="flex gap-2">
        <input id="invite" className="min-h-[44px] min-w-0 flex-1 rounded-xl border bg-input-bg px-3" required autoComplete="off" autoCapitalize="none" spellCheck={false} value={text} onChange={(e) => { setText(e.target.value); setErr(""); }} />
        <button className="min-h-[44px] rounded-xl border bg-surface px-4 font-medium">Open</button>
      </div>
      {err && <p role="alert" className="text-negative">{err}</p>}
    </form>
  );
}

function QuickSplit() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [friend, setFriend] = useState("");
  const [me, setMe] = useState("");
  const [currency, setCurrency] = useState("SGD");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
  useEffect(() => { setMe(localStorage.getItem("myName") ?? ""); }, []);
  return (
    <>
      <button className="w-full rounded-xl border bg-surface p-3 font-medium" onClick={() => setOpen(true)}>Quick split with one friend</button>
      {open && (
        <Sheet title="Quick split" onClose={() => setOpen(false)}>
          <form className="space-y-4" onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true); setErr("");
            try {
              await ensureSignedIn();
              const id = await newTrip(`${me} & ${friend}`, currency, me);
              const p = await supabase.rpc("add_placeholder", { p_trip: id, p_name: friend });
              if (p.error) throw p.error;
              localStorage.setItem("myName", me);
              router.push(`/trip/${id}`);
            } catch (x) { setErr(plain((x as Error).message)); setBusy(false); }
          }}>
            <p className="text-sm text-subtle">A two-person tab you can keep adding to over time, outside any trip.</p>
            <label className="block text-sm font-medium">Your name<input className="mt-1 w-full rounded-xl border bg-input-bg p-3" required value={me} onChange={(e) => setMe(e.target.value)} /></label>
            <label className="block text-sm font-medium">Friend&apos;s name<input className="mt-1 w-full rounded-xl border bg-input-bg p-3" required value={friend} onChange={(e) => setFriend(e.target.value)} /></label>
            <div className="space-y-1 text-sm font-medium"><span>Currency</span><div><CurrencyPicker label="Currency" value={currency} onChange={setCurrency} /></div></div>
            {err && <p role="alert" className="text-sm text-negative">{err}</p>}
            <button disabled={busy} className="min-h-[48px] w-full rounded-xl bg-primary font-semibold text-on-primary disabled:opacity-50">Start tab</button>
          </form>
        </Sheet>
      )}
    </>
  );
}

// Each person gets their own copy, so experimenting never changes anyone else's. Made once; after that the button opens it.
function SampleTrip({ existing }: { existing?: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  async function open() {
    if (existing) return router.push(`/trip/${existing}`);
    setBusy(true); setMsg("Setting up the sample trip…");
    try {
      await ensureSignedIn();
      const { sampleBackup } = await import("@/lib/sample");
      const plan = planRestore(sampleBackup(localStorage.getItem("myName") ?? ""), "sample")!;
      const { newTrip, failed, firstErr } = await makeTrip(plan, "m0", plan.name, setMsg, "Adding");
      if (failed) { setMsg(`The sample trip is missing some items: ${plain(firstErr)}`); setBusy(false); return; }
      router.push(`/trip/${newTrip}`);
    } catch (x) { setMsg(`Couldn't make the sample trip: ${plain((x as Error).message)}`); setBusy(false); }
  }
  return (
    <div className="space-y-1">
      <button disabled={busy} onClick={open} className="min-h-[48px] w-full rounded-xl border bg-surface p-3 font-medium disabled:opacity-50">{existing ? "Open the sample trip" : "Try a sample trip"}</button>
      <p role="status" className="text-center text-xs text-subtle">{msg || "Made-up data, in your own copy. Change anything you like."}</p>
    </div>
  );
}

type Trip = { id: string; name: string; currency: string; archived_at: string | null; emoji: string | null; hue: number | null; start_on?: string | null; end_on?: string | null };

export default function Home() {
  const router = useRouter();
  const [trips, setTrips] = useState<Trip[]>([]);
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("SGD");
  const [me, setMe] = useState("");
  const [local, setLocal] = useState("");
  const [from, setFrom] = useState(""); // a past trip to bring the people from
  const [error, setError] = useState("");
  const [loadErr, setLoadErr] = useState("");
  const [loaded, setLoaded] = useState(false); // until the list has answered, an empty one says nothing
  const [busy, setBusy] = useState(false);
  const { user, ready } = useAuth();
  const bal = useTripBalances();
  const phone = usePhoneBrowser();

  // the trip list from last time shows at once (except on a launch that may jump straight to a trip); the fresh one replaces it
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
  useEffect(() => { try { const c = JSON.parse(localStorage.getItem("homeTrips") ?? "null"); if (Array.isArray(c) && ((getLast() ?? "home") === "home" || sessionStorage.getItem("launched"))) setTrips(c); } catch { /* optional */ } }, []);
  useEffect(() => {
    // on a fresh launch (or from a Home Screen shortcut) go straight back to the last trip
    const resume = (list: Trip[]) => {
      const go = new URLSearchParams(location.search).get("go"); // from a Home Screen shortcut: "add" or "settle"
      const launch = isLaunch(); // always asked, so the launch is marked as used
      const target = go ? resumeTarget(getOpened(), list) : launch ? resumeTarget(getLast(), list) : null;
      if (target) router.replace(go ? `${target}?go=${go}` : target);
      return !!target;
    };
    ensureSignedIn()
      .then(() => supabase.from("trips").select("id,name,currency,archived_at,emoji,hue,start_on,end_on").order("created_at", { ascending: false }))
      .then((r) => {
        if (r.error) throw new Error(r.error.message);
        const list = r.data ?? [];
        if (resume(list)) return;
        setLast("home"); setTrips(list); setLoaded(true); try { localStorage.setItem("homeTrips", JSON.stringify(list)); } catch { /* optional */ }
      })
      .catch((e) => { // no signal or a server hiccup: keep last time's list, don't replace it with nothing
        let list: Trip[] = [];
        try { list = JSON.parse(localStorage.getItem("homeTrips") ?? "[]"); } catch { /* unreadable copy */ }
        if (resume(list)) return;
        setTrips(list); setLoaded(true); setLoadErr(plain(e.message));
      });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
    setMe(localStorage.getItem("myName") ?? "");
  }, [router]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const mine = await ensureSignedIn();
      const id = await newTrip(name, currency, me);
      localStorage.setItem("myName", me);
      if (local.length === 3) await supabase.rpc("set_local_currency", { p_trip: id, p_currency: local });
      if (from) {
        // the same people, waiting to be claimed from the invite link; anyone who doesn't copy can be added in the trip
        const past = await supabase.from("members").select("name,user_id").eq("trip_id", from).is("removed_at", null).order("created_at");
        for (const p of past.data ?? []) if (p.user_id !== mine.id) await supabase.rpc("add_placeholder", { p_trip: id, p_name: p.name });
      }
      router.push(`/trip/${id}`);
    } catch (err) {
      setError(plain((err as Error).message));
      setBusy(false);
    }
  }

  const active = trips.filter((t) => !t.archived_at);
  const sample = active.find((t) => t.name === "Sample trip")?.id;
  const [creating, setCreating] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const field = "mt-1 w-full rounded-xl border bg-input-bg p-3";
  return (
    <main className="mx-auto w-full max-w-md space-y-5 p-4 pb-24">
      <PullToRefresh onRefresh={() => location.reload()} />
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">Trips</h1>
        {ready && (
          <button aria-label="Account and settings" onClick={() => setAccountOpen(true)} className="grid size-11 place-items-center rounded-full border bg-surface">
            <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6" /></svg>
          </button>
        )}
      </div>
      {!ready && !loadErr && user && phone === "" && <p className="rounded-xl bg-notice p-3 text-sm text-notice-fg">You&apos;re not signed in with your email, so your trips aren&apos;t showing. Sign in below with the email you used before to see them, or to start a trip. Joining a friend&apos;s trip works the same way.</p>}
      {!ready && <Account />}
      {accountOpen && <Sheet title="Account" onClose={() => setAccountOpen(false)} tall><Account /></Sheet>}
      {ready && <Tour />}
      {active.length > 0 && <Hint id="pull">Pull down to refresh. The app reopens on your last trip.</Hint>}
      {active.length > 0 && (
        <ul className="space-y-2">
          {active.map((t) => (
            <li key={t.id}>
              <Link className="flex min-h-[64px] items-center gap-3 rounded-2xl bg-surface p-4 shadow-sm" href={`/trip/${t.id}`}>
                <span className="grid size-10 place-items-center rounded-full bg-primary text-lg font-bold text-on-primary" style={{ background: coverColour(t.hue) }} aria-hidden>{t.emoji || initial(t.name)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{t.name}</span>
                  {(t.start_on || t.end_on) && <span className="block truncate text-xs text-subtle">{dateRange(t.start_on ?? null, t.end_on ?? null)}</span>}
                </span>
                <span className="text-right text-sm tabular-nums">
                  {bal[t.id] === undefined ? <span className="text-subtle">{t.currency}</span>
                    : bal[t.id] === 0 ? <span className="text-subtle">Settled up</span>
                    : <span className={bal[t.id] > 0 ? "text-positive" : "text-negative"}><span className="block text-xs">{bal[t.id] > 0 ? "you're owed" : "you owe"}</span><Money cents={Math.abs(bal[t.id])} cur={t.currency} className="font-semibold" /></span>}
                </span>
                <span className="opacity-40" aria-hidden>›</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {ready && !loaded && trips.length === 0 && <div className="skeleton h-16" aria-hidden />}
      {ready && loaded && trips.length === 0 && !loadErr && (
        <div className="rounded-2xl bg-surface p-6 text-center shadow-sm">
          <p className="text-lg font-semibold">No trips yet</p>
          <p className="mt-1 text-sm text-subtle">Start one, then share the invite link with your friends. Or open a link a friend sent you.</p>
        </div>
      )}
      {ready && loaded && trips.length === 0 && !loadErr && <SampleTrip />}
      {trips.some((t) => t.archived_at) && (
        <details className="text-sm">
          <summary className="cursor-pointer text-subtle">Archived trips</summary>
          <ul className="mt-2 space-y-2">
            {trips.filter((t) => t.archived_at).map((t) => (
              <li key={t.id}><Link className="block rounded-xl bg-surface p-3 text-subtle shadow-sm [overflow-wrap:anywhere]" href={`/trip/${t.id}`}>{t.name}</Link></li>
            ))}
          </ul>
        </details>
      )}
      {/* with trips listed, these live behind "New trip"; a newcomer sees the invite box straight away */}
      {(ready ? loaded && trips.length === 0 : phone === "") && <PasteInvite />}
      {loadErr && <ErrorCard title="Can't load your trips" hint={loadErr} onRetry={() => location.reload()} />}
      {ready && (
        <>
          <button onClick={() => setCreating(true)} className="fixed inset-x-0 bottom-5 mx-auto flex min-h-[52px] w-fit items-center rounded-full bg-primary px-6 font-semibold text-on-primary shadow-lg">New trip</button>
          {creating && (
            <Sheet title="Start a new trip" onClose={() => setCreating(false)} tall>
              <form onSubmit={create} className="space-y-4">
                <label className="block text-sm font-medium">Trip name
                  <input className={field} placeholder="e.g. Bali 2027" required value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <label className="block text-sm font-medium">Your name
                  <input className={field} required value={me} onChange={(e) => setMe(e.target.value)} />
                </label>
                <div className="space-y-1 text-sm font-medium"><span>Home currency</span>
                  <div><CurrencyPicker label="Home currency" value={currency} onChange={setCurrency} pinned={local ? [local] : []} /></div>
                  <p className="text-xs font-normal text-subtle">Balances and settling up use this.</p></div>
                <div className="space-y-1 text-sm font-medium"><span>Destination currency (optional)</span>
                  <div><CurrencyPicker label="Destination currency" value={local} onChange={setLocal} pinned={[currency]} allowNone="No destination currency" /></div>
                  <p className="text-xs font-normal text-subtle">New expenses start in this currency.</p></div>
                {trips.length > 0 && (
                  <label className="block text-sm font-medium">Bring people from a past trip (optional)
                    <select className={field} value={from} onChange={(e) => setFrom(e.target.value)}>
                      <option value="">Start with just me</option>
                      {trips.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </label>
                )}
                {error && <p role="alert" className="text-sm text-negative">{error}</p>}
                <button disabled={busy} className="min-h-[48px] w-full rounded-xl bg-primary font-semibold text-on-primary disabled:opacity-50">Create trip</button>
              </form>
              <div className="mt-6 space-y-3 border-t pt-4">
                <QuickSplit />
                {trips.length > 0 && <SampleTrip existing={sample} />}
                {trips.length > 0 && <PasteInvite />}
              </div>
            </Sheet>
          )}
        </>
      )}
    </main>
  );
}
