"use client";

import Link from "next/link";
import { useAuth } from "./AuthProvider";
import { accessFor } from "../lib/billing";
import styles from "./TrainerGraceBanner.module.css";

const fmtDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

// For a PT whose plan ended unpaid: they keep using the app for the grace
// month (see TRAINER_GRACE_MONTHS in lib/billing.js), so this is where they
// find out their clients will be released unless they pay.
export default function TrainerGraceBanner({ next = "/" }) {
  const { profile } = useAuth();
  const access = accessFor(profile);
  if (!access.inGrace) return null;
  return (
    <Link href={`/subscribe?for=trainer&next=${encodeURIComponent(next)}`} className={styles.banner} role="alert">
      <span>
        <strong>Your trainer plan hasn&apos;t been paid.</strong> Pay by {fmtDate(access.graceEndsAt)} or your account will be deactivated and
        all your clients released. You can&apos;t add clients until you pay.
      </span>
      <span className={styles.action}>Pay now →</span>
    </Link>
  );
}
