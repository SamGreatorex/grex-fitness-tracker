"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { api } from "../../../../lib/apiClient";
import { useAuth } from "../../../../components/AuthProvider";
import { formatHeight, formatWeight } from "../../../../lib/units";
import { TRIAL_DAYS } from "../../../../lib/billing";
import AppHeader from "../../../../components/AppHeader";
import Avatar from "../../../../components/Avatar";
import ConfirmDialog from "../../../../components/ConfirmDialog";
import { useClient } from "../../useClient";
import ClientProgress from "./ClientProgress";
import styles from "../../page.module.css";

// One client: how they're getting on (headline numbers, where they are in
// each programme, recent workouts, trends) plus their programmes to edit.
export default function TrainerClientPage() {
  const { userId } = useParams();
  const router = useRouter();
  const { client, error: clientError } = useClient(userId);
  // Shown in the trainer's own chosen units.
  const { profile: me } = useAuth();
  const [progress, setProgress] = useState(null);
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [releaseError, setReleaseError] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    // Only fetch once we know they're our client — the API would refuse anyway.
    if (!client) return;
    (async () => {
      try {
        setProgress(await api.get(`/api/trainer/clients/${userId}/progress`));
      } catch (err) {
        setError(err.message || "Could not load their progress.");
      }
    })();
  }, [userId, client]);

  const release = async () => {
    setReleasing(true);
    setReleaseError("");
    try {
      await api.delete(`/api/trainer/clients/${userId}`);
      router.push("/trainer");
    } catch (err) {
      setReleaseError(err.message || "Could not release client.");
      setReleasing(false);
    }
  };

  const displayName = client?.name || client?.email || "Client";

  return (
    <>
      <AppHeader backHref="/trainer" backLabel="Clients" />
      <main className={styles.main}>
        {client === null ? (
          <p className={styles.empty}>This user isn&apos;t one of your clients.</p>
        ) : (
          <>
            <div className={styles.clientHeader}>
              <Avatar src={client?.avatarUrl} name={client?.name} email={client?.email} size={64} />
              <div className={styles.info}>
                <h1 className={styles.title}>{displayName}</h1>
                {client && (
                  <span className={styles.meta}>
                    {[
                      client.email,
                      client.heightCm != null && formatHeight(client.heightCm, me?.heightUnit),
                      client.weightKg != null && formatWeight(client.weightKg, me?.weightUnit),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                )}
              </div>
              {/* Not for an admin who is their own trainer — nobody to message. */}
              {client && client.userId !== me?.userId && (
                <Link href={`/chat/${userId}`} className={`${styles.secondaryButton} ${styles.messageButton}`}>
                  Message
                </Link>
              )}
              {client && (
                <button type="button" className={styles.ghostButton} onClick={() => setConfirmRelease(true)}>
                  Release client
                </button>
              )}
            </div>

            {(error || clientError) && <p className={styles.error}>{error || clientError}</p>}

            {!progress ? (
              !(error || clientError) && <p className={styles.empty}>Loading their progress…</p>
            ) : (
              <ClientProgress userId={userId} data={progress} weightUnit={me?.weightUnit} />
            )}
          </>
        )}
      </main>

      {confirmRelease && client && (
        <ConfirmDialog
          title={`Release ${displayName}?`}
          confirmLabel="Release client"
          busyLabel="Releasing…"
          danger
          busy={releasing}
          error={releaseError}
          onConfirm={release}
          onCancel={() => {
            setConfirmRelease(false);
            setReleaseError("");
          }}
        >
          {client.upgraded ? (
            <>
              <p>
                They&apos;re your in-person client on Pro with their trainer, so they&apos;ll move to Basic at the same price for the
                rest of their paid month, and we&apos;ll email them to explain.
              </p>
              <p>
                Programmes they built stay theirs. Programmes you built become read only — they can make the user-led ones editable
                again within Basic&apos;s limit.
              </p>
            </>
          ) : client.inPerson ? (
            <>
              <p>
                They&apos;re your in-person client, so they&apos;ll move onto a free {TRIAL_DAYS}-day trial and we&apos;ll email them
                to explain.
              </p>
              <p>
                Their workout history stays with them. All their programmes become read only — they can make the user-led ones
                editable again within their plan&apos;s limit, but trainer-led ones stay view only.
              </p>
            </>
          ) : (
            <p>They&apos;ll go back to the available list for any PT to take on. Their programmes stay with them.</p>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
