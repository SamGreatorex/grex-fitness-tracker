"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/apiClient";
import styles from "./page.module.css";
import Pager, { byName, pageOf } from "./Pager";

const fmtDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

// Invite someone by email to be your in-person client: they sign up (free
// to them — your plan covers them) and run the programmes you build. Lists
// invites still waiting, to resend or cancel. Invites take a client place
// until they're accepted, cancelled or expire.
export default function InviteClients() {
  const [invites, setInvites] = useState(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(null); // "send" | invite id
  const [error, setError] = useState("");
  // The last invite sent: its link (shown once) and whether it was emailed.
  const [sent, setSent] = useState(null);
  const [copied, setCopied] = useState(false);
  const [page, setPage] = useState(0);

  const load = useCallback(async () => {
    try {
      setInvites((await api.get("/api/trainer/invites")).invites.sort(byName));
    } catch (err) {
      setError(err.message || "Could not load your invites.");
    }
  }, []);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  const send = async (to, toName) => {
    setBusy(to === email ? "send" : to);
    setError("");
    setCopied(false);
    try {
      const result = await api.post("/api/trainer/invites", { email: to, name: toName || undefined });
      setSent(result);
      setEmail("");
      setName("");
      await load();
    } catch (err) {
      setError(err.message || "Could not send the invite.");
    } finally {
      setBusy(null);
    }
  };

  const cancel = async (invite) => {
    setBusy(invite.id);
    setError("");
    try {
      await api.delete(`/api/trainer/invites/${invite.id}`);
      if (sent?.invite.id === invite.id) setSent(null);
      await load();
    } catch (err) {
      setError(err.message || "Could not cancel the invite.");
    } finally {
      setBusy(null);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(sent.link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const paging = pageOf(invites ?? [], page);

  return (
    <section className={styles.invite}>
      <h2 className={styles.sectionTitle}>Invite an in-person client</h2>
      <p className={styles.sectionHint}>
        They sign up free (your plan covers them) and run the programmes you build. They can chat with you, but can&apos;t build their own programmes or move to another trainer.
      </p>
      <form
        className={styles.inviteForm}
        onSubmit={(e) => {
          e.preventDefault();
          send(email, name);
        }}
      >
        <input
          className={styles.inviteInput}
          type="email"
          required
          placeholder="Their email"
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <input
          className={styles.inviteInput}
          type="text"
          placeholder="Their name (optional)"
          autoComplete="off"
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className={styles.secondaryButton} disabled={busy === "send"}>
          {busy === "send" ? "Sending…" : "Send invite"}
        </button>
      </form>

      {error && <p className={styles.error}>{error}</p>}

      {sent && (
        <div className={styles.inviteSent} role="status">
          <p>
            {sent.emailed ? `Invite emailed to ${sent.invite.email}.` : sent.emailProblem} You can also share this link — it&apos;s shown only
            now, and works until {fmtDate(sent.invite.expiresAt)}:
          </p>
          <div className={styles.linkRow}>
            <input className={styles.inviteInput} readOnly value={sent.link} onFocus={(e) => e.target.select()} aria-label="Invite link" />
            <button type="button" className={styles.secondaryButton} onClick={copy}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}

      {invites?.length > 0 && (
        <div>
        <h3 className={styles.listLabel}>Waiting to join ({invites.length})</h3>
        <ul className={styles.compactList}>
          {paging.pageItems.map((i) => (
            <li key={i.id} className={styles.compactRow}>
              <span className={styles.info}>
                <span className={styles.name}>{i.name || i.email}</span>
                <span className={styles.email}>
                  {i.name ? `${i.email} · ` : ""}Invited {fmtDate(i.invitedAt)} · expires {fmtDate(i.expiresAt)}
                </span>
              </span>
              <button type="button" className={styles.ghostButton} disabled={!!busy} onClick={() => send(i.email, i.name)}>
                {busy === i.email ? "Sending…" : "Resend"}
              </button>
              <button type="button" className={styles.ghostButton} disabled={!!busy} onClick={() => cancel(i)}>
                {busy === i.id ? "Cancelling…" : "Cancel"}
              </button>
            </li>
          ))}
        </ul>
        <Pager label="Invites" {...paging} total={invites.length} onChange={setPage} />
        </div>
      )}
    </section>
  );
}
