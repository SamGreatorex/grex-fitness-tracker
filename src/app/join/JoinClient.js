"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "../../components/AuthProvider";
import Avatar from "../../components/Avatar";
import { api } from "../../lib/apiClient";
import { PLANS, accessFor } from "../../lib/billing";
import styles from "./join.module.css";

// Where a PT's invite link lands: /join?pt=<ptUserId>&code=<code>. Shows who
// invited them; signed out, they create an account (or sign in) with the
// invited email and come back here; signed in, they accept and become the
// PT's in-person client, then fill in their details on the home page.
export default function JoinClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pt = searchParams.get("pt") ?? "";
  const code = searchParams.get("code") ?? "";
  const { user, loading: sessionLoading, profile, setProfile, signOut } = useAuth();
  const [invite, setInvite] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        setInvite(await api.get("/api/invites", { pt, code }));
      } catch (err) {
        setLoadError(err.message || "This invite link isn't valid.");
      }
    })();
  }, [pt, code]);

  const here = `/join?${new URLSearchParams({ pt, code })}`;
  const loginHref = (signup) =>
    `/login?${new URLSearchParams({ redirect: here, ...(invite && { email: invite.email }), ...(signup && { signup: "1" }) })}`;

  const accept = async () => {
    setBusy(true);
    setError("");
    try {
      const { user: updated } = await api.post("/api/invites", { pt, code });
      setProfile(updated);
      router.replace("/");
    } catch (err) {
      setError(err.message || "Could not accept the invite.");
      setBusy(false);
    }
  };

  const trainerName = invite?.trainer.name || "Your trainer";
  const signedInEmail = profile?.email?.trim().toLowerCase();
  const wrongEmail = !!user && !!invite && !!signedInEmail && signedInEmail !== invite.email;
  // A plan they pay for themselves stops when they join.
  const access = profile ? accessFor(profile) : null;
  const ownPaidPlan = access?.hasAccess && PLANS[access.plan]?.pricePence > 0 ? PLANS[access.plan] : null;

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/f4tf-mark.png" alt="Fit4 The Future Online" width={680} height={474} className={styles.logo} />

        {loadError ? (
          <>
            <h1 className={styles.title}>Invite not found</h1>
            <p className={styles.text}>{loadError}</p>
          </>
        ) : !invite || sessionLoading ? (
          <p className={styles.text}>Loading your invite…</p>
        ) : (
          <>
            <div className={styles.trainer}>
              <Avatar src={invite.trainer.avatarUrl} name={invite.trainer.name} size={56} />
              <h1 className={styles.title}>{trainerName} has invited you to train with them</h1>
            </div>
            <p className={styles.text}>
              {invite.name ? `Hi ${invite.name}. ` : ""}They&apos;ll set up your programmes, and you run them and track your progress here. It&apos;s
              free for you — your trainer covers it.
            </p>

            {!user ? (
              <>
                <p className={styles.text}>
                  Create your account with <strong>{invite.email}</strong> to accept.
                </p>
                <a href={loginHref(true)} className={styles.primary}>
                  Create your account
                </a>
                <a href={loginHref(false)} className={styles.secondary}>
                  I already have an account
                </a>
              </>
            ) : wrongEmail ? (
              <>
                <p className={styles.error}>
                  This invite is for <strong>{invite.email}</strong>, but you&apos;re signed in as {profile.email}.
                </p>
                <button type="button" className={styles.secondary} onClick={signOut}>
                  Sign out and use {invite.email}
                </button>
              </>
            ) : (
              <>
                {ownPaidPlan && (
                  <p className={styles.note}>
                    Your {ownPaidPlan.name} plan stops when you join — you won&apos;t be charged for it again. You&apos;ll run the programmes{" "}
                    {trainerName === "Your trainer" ? "your trainer" : trainerName} builds; programmes you&apos;ve built yourself stay, but you
                    can&apos;t build new ones.
                  </p>
                )}
                {error && <p className={styles.error}>{error}</p>}
                <button type="button" className={styles.primary} disabled={busy} onClick={accept}>
                  {busy ? "Joining…" : `Join ${trainerName === "Your trainer" ? "your trainer" : trainerName}`}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
