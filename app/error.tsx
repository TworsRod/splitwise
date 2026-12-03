"use client";
import ErrorCard from "./ErrorCard";

// Shown when a page crashes, instead of a blank screen.
export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-md p-4 pt-12">
      <ErrorCard title="Something went wrong" hint="Your data is safe. Try again, or go back to your trips." onRetry={reset} home />
    </main>
  );
}
