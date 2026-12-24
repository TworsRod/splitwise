"use client";
import { useParams } from "next/navigation";
import JoinTrip from "../JoinTrip";

// Links shared before the code moved behind the # still work.
export default function Page() {
  const { code } = useParams<{ code: string }>();
  return <JoinTrip code={code} />;
}
