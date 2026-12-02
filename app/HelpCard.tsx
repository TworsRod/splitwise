// Plain steps for the two moments people get locked out: a new phone, and the Home Screen app (it keeps its own sign-in, separate from Safari).
export default function HelpCard() {
  return (
    <details className="rounded-2xl bg-surface p-4 text-sm shadow-sm">
      <summary className="font-semibold">New phone, or can&apos;t see your trips?</summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li>Open the app and sign in with the same email you used before.</li>
        <li>Type the 6-digit code from the email. On an iPhone, the Home Screen app can&apos;t open the emailed link, so the code is the way in.</li>
        <li>Your trips come back, with everything in them.</li>
      </ol>
      <p className="mt-2 text-subtle">If you never added an email, your trips only exist on the phone you joined from. Open the app there, sign in with your email, and then sign in on the new phone.</p>
      <p className="mt-2 text-subtle">Added the app to your Home Screen? It keeps its own sign-in, separate from Safari, so sign in once more inside it.</p>
    </details>
  );
}
