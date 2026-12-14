"use client";

import { useCallback, useEffect, useState } from "react";
import Avatar from "../../components/Avatar";
import { api } from "../../lib/apiClient";
import styles from "./subscribe.module.css";

// A PT's in-person clients (the only ones the client limit counts), each
// with a Release button — so they can get under a smaller plan's limit (works even while their plan has lapsed).
// `onReleased` runs after each release (to refresh the client count).
export default function ReleaseClients({ onReleased }) {
  const [clients, setClients] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setClients((await api.get("/api/trainer/clients")).clients.filter((c) => c.inPerson));
    } catch (err) {
      setError(err.message || "Could not load your clients.");
    }
  }, []);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  const release = async (client) => {
    setBusyId(client.userId);
    setError("");
    try {
      await api.delete(`/api/trainer/clients/${client.userId}`);
      setClients((list) => list.filter((c) => c.userId !== client.userId));
      await onReleased?.();
    } catch (err) {
      setError(err.message || "Could not release that client.");
    } finally {
      setBusyId(null);
    }
  };

  if (!clients) return <p className={styles.checkoutText}>{error || "Loading your clients…"}</p>;

  return (
    <>
      {error && <p className={styles.error}>{error}</p>}
      <ul className={styles.clientList}>
        {clients.map((c) => (
          <li key={c.userId} className={styles.clientRow}>
            <Avatar src={c.avatarUrl} name={c.name} email={c.email} size={36} />
            <span className={styles.clientInfo}>
              <span className={styles.clientName}>{c.name || "No name yet"}</span>
              <span className={styles.clientEmail}>{c.email}</span>
            </span>
            <button type="button" className={styles.releaseButton} disabled={busyId === c.userId} onClick={() => release(c)}>
              {busyId === c.userId ? "Releasing…" : "Release"}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
