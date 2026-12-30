"use client";
import { useEffect, useState, type ReactNode } from "react";

export type Phone = "ios" | "android" | "";

// "ios" or "android" while the app is open in a phone's browser; "" on a laptop or from the Home Screen; null until known.
export function usePhoneBrowser() {
  const [phone, setPhone] = useState<Phone | null>(null);
  useEffect(() => {
    const ua = navigator.userAgent;
    const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const installed = (navigator as { standalone?: boolean }).standalone || matchMedia("(display-mode: standalone)").matches;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only the browser knows
    setPhone(installed ? "" : ios ? "ios" : /Android/.test(ua) ? "android" : "");
  }, []);
  return phone;
}

// Android offers its own install button; hold on to the offer so ours can use it.
type Offer = Event & { prompt: () => Promise<unknown> };
let offer: Offer | null = null;
if (typeof window !== "undefined") addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); offer = e as Offer; });

// Chat apps open links in a browser of their own, which can't add to the Home Screen.
const insideAnotherApp = (phone: Phone) => {
  const ua = navigator.userAgent;
  return /FBAN|FBAV|Instagram|Line\/|MicroMessenger|TikTok|musical_ly/.test(ua) || (phone === "ios" ? !/Safari\//.test(ua) : /; wv\)/.test(ua));
};

// A drawing of the bit of the phone's screen to look at, with the thing to tap ringed.
const Tap = ({ children }: { children: ReactNode }) => (
  <span className="relative inline-flex min-h-[32px] items-center justify-center gap-2 rounded-lg bg-surface px-3 font-semibold ring-[3px] ring-negative">
    {children}
    <span className="absolute -right-3 -top-3 rounded-full bg-negative px-1.5 text-[10px] font-bold leading-4 text-surface">TAP</span>
  </span>
);
const ShareIcon = () => (
  <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 15V3m0 0L8 7m4-4l4 4M7 11H5v10h14V11h-2" /></svg>
);
const Icon = () => <img src="/apple-icon.png" alt="" className="size-8 rounded-lg" />; // eslint-disable-line @next/next/no-img-element

const Num = ({ n, text }: { n: number; text: ReactNode }) => (
  <p className="flex gap-2"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-on-primary">{n}</span><span>{text}</span></p>
);

function Step({ n, text, children }: { n: number; text: ReactNode; children: ReactNode }) {
  return (
    <li className="space-y-2">
      <Num n={n} text={text} />
      <div aria-hidden className="ml-8 flex flex-wrap items-center gap-3 rounded-xl border bg-muted p-3 pr-4 text-xs">{children}</div>
    </li>
  );
}

const Other = ({ children }: { children: ReactNode }) => <span className="text-subtle">{children}</span>;

function CopyLink({ invite }: { invite?: string }) {
  const [msg, setMsg] = useState("");
  return (
    <>
      <button type="button" className="min-h-[44px] w-full rounded-xl border bg-surface px-4 font-medium" onClick={async () => {
        const link = invite ? `${location.origin}/join#${invite}` : location.origin;
        try { await navigator.clipboard.writeText(link); setMsg("Copied."); } catch { setMsg(link); }
      }}>{invite ? "Copy the invite link" : "Copy the app's link"}</button>
      <p role="status" className="text-subtle [overflow-wrap:anywhere]">{msg}</p>
    </>
  );
}

export function Steps({ phone, invite }: { phone: Phone; invite?: string }) {
  const last = invite
    ? <>Open <b>Splitwise</b> from your Home Screen, paste the invite link where it says <b>Have an invite link?</b>, then sign in with your email.</>
    : <>Open <b>Splitwise</b> from your Home Screen and sign in with your email.</>;
  const k = invite ? 1 : 0; // with an invite, copying it comes first: the Home Screen app can't see it otherwise
  return (
    <ol className="space-y-4">
      {invite && <li className="space-y-2"><Num n={1} text={<>Copy your invite link. You&apos;ll paste it in step 5.</>} /><div className="ml-8"><CopyLink invite={invite} /></div></li>}
      {phone === "android" ? (
        <>
          <Step n={1 + k} text={<>In Chrome, tap the <b>⋮</b> menu at the top right.</>}><Other>splitwise…</Other><Tap>⋮</Tap></Step>
          <Step n={2 + k} text={<>Tap <b>Add to Home screen</b> (or <b>Install app</b>).</>}><Other>Bookmarks</Other><Tap>Add to Home screen</Tap></Step>
          <Step n={3 + k} text={<>Tap <b>Install</b>.</>}><Other>Cancel</Other><Tap>Install</Tap></Step>
        </>
      ) : (
        <>
          <Step n={1 + k} text={<>Tap the <b>Share</b> button (square with an arrow). Can&apos;t see it? Tap <b>•••</b> next to the web address first, then <b>Share</b>.</>}><Other>splitwise…</Other><Tap>•••</Tap><Other>then</Other><Tap><ShareIcon /> Share</Tap></Step>
          <Step n={2 + k} text={<>Scroll down (or tap <b>View More</b>) and tap <b>Add to Home Screen</b>. Not there? Open this page in <b>Safari</b> first.</>}><Other>Copy</Other><Tap>＋ Add to Home Screen</Tap></Step>
          <Step n={3 + k} text={<>Tap <b>Add</b> at the top right.</>}><Other>Cancel</Other><Tap>Add</Tap></Step>
        </>
      )}
      <Step n={4 + k} text={last}><Tap><Icon /> Splitwise</Tap></Step>
    </ol>
  );
}

// What a phone browser gets where the sign-in form would be.
export function InstallGate({ phone, invite, folded }: { phone: Phone; invite?: string; folded?: boolean }) {
  const [inApp, setInApp] = useState(false);
  const [canInstall, setCanInstall] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only the browser knows
    setInApp(insideAnotherApp(phone)); setCanInstall(!!offer);
    const on = () => setCanInstall(true);
    addEventListener("beforeinstallprompt", on);
    return () => removeEventListener("beforeinstallprompt", on);
  }, [phone]);
  const body = (
    <div className="mt-3 space-y-3">
      <p className="text-subtle">Signing in only works in the app on your Home Screen, so you only have to do it once. It takes about 30 seconds.</p>
      {inApp && <p role="alert" className="rounded-xl bg-notice p-3 text-notice-fg">You&apos;re inside another app&apos;s browser. Copy the link and open it in <b>{phone === "ios" ? "Safari" : "Chrome"}</b> first.</p>}
      {canInstall && <button type="button" className="min-h-[48px] w-full rounded-xl bg-primary font-semibold text-on-primary" onClick={() => { offer?.prompt(); offer = null; setCanInstall(false); }}>Install the app</button>}
      {inApp && !invite && <CopyLink />}
      <Steps phone={phone} invite={invite} />
    </div>
  );
  const title = "Add the app to your Home Screen to sign in";
  return folded ? (
    <details className="rounded-2xl border border-primary bg-surface p-4 text-sm shadow-sm"><summary className="font-semibold">{title}</summary>{body}</details>
  ) : (
    <section aria-label={title} className="rounded-2xl border border-primary bg-surface p-4 text-sm shadow-sm"><h2 className="text-base font-semibold">{title}</h2>{body}</section>
  );
}

// For someone already signed in here in the browser. With onClose it shows open (just after joining), without it it waits to be tapped.
export default function InstallSteps({ onClose }: { onClose?: () => void }) {
  const phone = usePhoneBrowser();
  if (!phone) return null;
  return onClose ? (
    <section aria-label="Add to Home Screen" className="space-y-3 rounded-2xl border border-primary bg-surface p-4 text-sm shadow-sm">
      <p className="font-semibold">Keep the app on your Home Screen</p>
      <Steps phone={phone} />
      <button type="button" className="min-h-[44px] rounded-xl border px-4 font-medium" onClick={onClose}>Done</button>
    </section>
  ) : (
    <details className="rounded-2xl bg-surface p-4 text-sm shadow-sm">
      <summary className="font-semibold">Add the app to your Home Screen</summary>
      <div className="mt-3"><Steps phone={phone} /></div>
    </details>
  );
}
