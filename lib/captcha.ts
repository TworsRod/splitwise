// Cloudflare Turnstile (free bot check). Does nothing until NEXT_PUBLIC_TURNSTILE_SITE_KEY is set, so the app works the same without it.
// Supabase checks the token on sign-in once "CAPTCHA protection" is switched on in its dashboard.
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
type TS = { render: (el: HTMLElement, o: Record<string, unknown>) => string; remove: (id: string) => void };
let script: Promise<TS | null> | null = null;

const load = () => script ??= new Promise<TS | null>((done) => {
  const w = window as unknown as { turnstile?: TS };
  if (w.turnstile) return done(w.turnstile);
  const s = document.createElement("script");
  s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  s.async = true;
  s.onload = () => done(w.turnstile ?? null);
  s.onerror = () => { script = null; done(null); }; // blocked (ad blocker, offline): carry on without a token
  document.head.appendChild(s);
});

/** A fresh one-use token for a sign-in call, or {} when the check is off or couldn't run (Supabase then answers with its own message). */
export async function captchaOptions(): Promise<{ captchaToken?: string }> {
  if (!SITE_KEY || typeof document === "undefined") return {};
  const ts = await Promise.race([load(), new Promise<null>((r) => setTimeout(() => r(null), 10000))]);
  if (!ts) return {};
  const box = document.createElement("div"); // only visible if Cloudflare needs a tap from the person
  box.className = "fixed inset-x-0 bottom-28 z-50 flex justify-center";
  document.body.appendChild(box);
  return new Promise((done) => {
    let id = "";
    const end = (token?: string) => { try { ts.remove(id); } catch { /* already gone */ } box.remove(); done(token ? { captchaToken: token } : {}); };
    const timer = setTimeout(end, 60000);
    id = ts.render(box, { sitekey: SITE_KEY, appearance: "interaction-only", callback: (t: string) => { clearTimeout(timer); end(t); }, "error-callback": () => { clearTimeout(timer); end(); } });
  });
}
