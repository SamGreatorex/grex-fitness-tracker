"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../../components/AuthProvider";
import { accessFor } from "../../lib/billing";

// Trainer mode needs a live trainer plan (admins don't). A PT without one
// — never chosen, trial over, lapsed, or still on a member plan — is sent to
// choose one. UX only: the API enforces the same rule (requireTrainer).
export default function TrainerPlanGate({ children }) {
  const router = useRouter();
  const { profile, refreshProfile } = useAuth();
  const checking = useRef(false);
  const allowed = !!profile && accessFor(profile).canCoach;

  useEffect(() => {
    if (!profile || allowed || checking.current) return;
    // The profile may be out of date (e.g. just renewed), so check a fresh copy first.
    checking.current = true;
    (async () => {
      try {
        const fresh = await refreshProfile();
        if (!accessFor(fresh).canCoach) router.replace("/subscribe?next=/trainer");
      } catch {
        // Couldn't check — the API still enforces it.
      } finally {
        checking.current = false;
      }
    })();
  }, [profile, allowed, refreshProfile, router]);

  return allowed ? children : null;
}
