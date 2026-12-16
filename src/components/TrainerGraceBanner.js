"use client";

import Link from "next/link";
import { useAuth } from "./AuthProvider";
import { accessFor } from "../lib/billing";
import styles from "./TrainerGraceBanner.module.css";

const fmtDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

// Billing notices about a trainer's unpaid plan, shown on the home screen:
// - to the PT in their grace month (see TRAINER_GRACE_MONTHS in
//   lib/billing.js): their clients will be released unless they pay;
// - to an upgraded client whose trainer was deactivated: they keep Pro until
//   the period end, then must choose a plan of their own.
export default function TrainerGraceBanner({ next = "/" }) {
  const { profile } = useAuth();
  const access = accessFor(profile);
  const sub = profile?.subscription;

  if (access.inGrace) {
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

  if (access.hasAccess && sub?.trainerLeft && sub.currentPeriodEnd) {
    return (
      <Link href={`/subscribe?next=${encodeURIComponent(next)}`} className={`${styles.banner} ${styles.warn}`} role="status">
        <span>
          <strong>Your trainer&apos;s account has closed.</strong> You keep Pro features until {fmtDate(sub.currentPeriodEnd)} and it won&apos;t
          renew — choose Basic or Pro to carry on after that.
        </span>
        <span className={styles.action}>Choose a plan →</span>
      </Link>
    );
  }

  return null;
}
