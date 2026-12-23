import { createClient } from "@supabase/supabase-js";
import { captchaOptions } from "./captcha";

export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
);

// Friends never see a login form: the first visit quietly creates an anonymous
// account that this browser remembers. The invite link is what grants access.
// One at a time: several screens ask at once on a first visit, which made several accounts.
let signingIn: ReturnType<typeof signIn> | null = null;
export function ensureSignedIn() {
  return (signingIn ??= signIn().finally(() => { signingIn = null; }));
}
async function signIn() {
  const { data, error } = await supabase.auth.getSession();
  if (data.session) return data.session.user;
  // a saved sign-in that can't be refreshed right now must not be replaced by a new anonymous account
  if (error) throw error;
  const { data: res, error: failed } = await supabase.auth.signInAnonymously({ options: await captchaOptions() });
  if (failed) throw failed;
  return res.user!;
}
