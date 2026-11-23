import { Suspense } from "react";
import JoinClient from "./JoinClient";

// Reads ?pt= and ?code= (useSearchParams), which needs a Suspense boundary.
export default function JoinPage() {
  return (
    <Suspense fallback={null}>
      <JoinClient />
    </Suspense>
  );
}
