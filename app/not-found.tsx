import ErrorCard from "./ErrorCard";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-md p-4 pt-12">
      <ErrorCard title="Page not found" hint="That link doesn't lead anywhere. It may have been mistyped." home />
    </main>
  );
}
