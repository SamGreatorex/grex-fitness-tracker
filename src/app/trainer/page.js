"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { api } from "../../lib/apiClient";
import { useAuth } from "../../components/AuthProvider";
import AppHeader from "../../components/AppHeader";
import TrainerGraceBanner from "../../components/TrainerGraceBanner";
import Avatar from "../../components/Avatar";
import InviteClients from "./InviteClients";
import Pager, { byName, pageOf } from "./Pager";
import { PLANS } from "../../lib/billing";
import styles from "./page.module.css";

function matches(user, q) {
  return !q || (user.name || "").toLowerCase().includes(q) || (user.email || "").toLowerCase().includes(q);
}

// Trainer mode home: your clients (open one to manage their programmes),
// inviting in-person clients by email, and Pro members with no PT yet, who
// you can take on as clients. Users who belong to another PT never appear
// here.
export default function TrainerHome() {
  // Admins can appear in their own lists (they're allowed to train themselves).
  const { userId: myUserId } = useAuth();
  const [data, setData] = useState(null);
  const [search, setSearch] = useState("");
  const [clientPage, setClientPage] = useState(0);
  const [availablePage, setAvailablePage] = useState(0);
  const [busyUserId, setBusyUserId] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await api.get("/api/trainer/clients"));
    } catch (err) {
      setError(err.message || "Could not load clients.");
    }
  }, []);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  const takeOn = async (u) => {
    setBusyUserId(u.userId);
    setError("");
    try {
      await api.post(`/api/trainer/clients/${u.userId}`);
    } catch (err) {
      // 409: another PT got there first — the reload below drops them from the list.
      setError(err.message || `Could not add ${u.name || u.email}.`);
    } finally {
      await load();
      setBusyUserId(null);
    }
  };

  const q = search.trim().toLowerCase();
  const clients = useMemo(() => data?.clients.filter((u) => matches(u, q)).sort(byName), [data, q]);
  const available = useMemo(() => data?.available.filter((u) => matches(u, q)).sort(byName), [data, q]);
  const clientPaging = pageOf(clients ?? [], clientPage);
  const availablePaging = pageOf(available ?? [], availablePage);
  // In-person client places their plan allows (limit null = no limit, e.g.
  // admins). Pro members they take on don't use a place.
  const allowance = data?.allowance;
  const full = allowance?.limit != null && allowance.used >= allowance.limit;

  return (
    <>
      <AppHeader />
      <main className={styles.main}>
        <h1 className={styles.title}>Trainer</h1>
        <TrainerGraceBanner next="/trainer" />
        <div className={styles.headerRow}>
          <p className={styles.subtitle}>Manage your clients and build their programmes.</p>
          <Link href="/trainer/templates" className={styles.ghostButton}>
            Programme templates
          </Link>
        </div>

        <input
          className={styles.search}
          type="search"
          placeholder="Search by name or email"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setClientPage(0);
            setAvailablePage(0);
          }}
        />

        {error && <p className={styles.error}>{error}</p>}

        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>
            My clients{data ? ` (${data.clients.length})` : ""}
          </h2>
          {allowance?.limit != null && (
            <Link href="/subscribe?next=/trainer" className={styles.planLink}>
              {full ? "Need more? Change plan" : "Change plan"}
            </Link>
          )}
        </div>
        {allowance?.limit != null && (
          <p className={styles.sectionHint}>
            {allowance.used} of {allowance.limit} in-person places used. Pro members you take on don&apos;t use a place.
          </p>
        )}
        {!clients ? (
          <p className={styles.empty}>Loading…</p>
        ) : clients.length === 0 ? (
          <p className={styles.empty}>
            {data.clients.length === 0 ? "No clients yet — take someone on from the list below." : "No clients match."}
          </p>
        ) : (
          <>
          <ul className={styles.compactList}>
            {clientPaging.pageItems.map((c) => (
              <li key={c.userId}>
                <Link href={`/trainer/clients/${c.userId}`} className={styles.compactRow}>
                  <Avatar src={c.avatarUrl} name={c.name} email={c.email} size={32} />
                  <span className={styles.info}>
                    <span className={styles.name}>
                      {c.name || "No name yet"}
                      {c.userId === myUserId && <span className={styles.youBadge}>You</span>}
                      {c.inPerson ? (
                        <span className={styles.badge}>{c.upgraded ? "In person · Pro" : "In person"}</span>
                      ) : (
                        // Members who pay for themselves — Pro (or, for an admin's own list, their plan).
                        c.plan && <span className={`${styles.badge} ${styles.proBadge}`}>{PLANS[c.plan]?.name ?? "Pro"}</span>
                      )}
                    </span>
                    <span className={styles.email}>{c.email}</span>
                  </span>
                  <span className={styles.chevron} aria-hidden="true">
                    ›
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Pager label="Clients" {...clientPaging} total={clients.length} onChange={setClientPage} />
          </>
        )}

        <InviteClients />

        <div className={`${styles.sectionHeader} ${styles.sectionSpaced}`}>
          <h2 className={styles.sectionTitle}>
            Available{data ? ` (${data.available.length})` : ""}
          </h2>
        </div>
        <p className={styles.sectionHint}>
          Pro members without a PT. Take someone on to start building their programmes — they don&apos;t use one of your in-person
          places.
        </p>
        {!available ? (
          <p className={styles.empty}>Loading…</p>
        ) : available.length === 0 ? (
          <p className={styles.empty}>{data.available.length === 0 ? "Everyone has a PT right now." : "No users match."}</p>
        ) : (
          <>
          <ul className={styles.compactList}>
            {availablePaging.pageItems.map((u) => (
              <li key={u.userId} className={styles.compactRow}>
                <Avatar src={u.avatarUrl} name={u.name} email={u.email} size={32} />
                <span className={styles.info}>
                  <span className={styles.name}>
                    {u.name || "No name yet"}
                    {u.userId === myUserId && <span className={styles.youBadge}>You</span>}
                  </span>
                  <span className={styles.email}>{u.email}</span>
                </span>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  disabled={busyUserId === u.userId}
                  onClick={() => takeOn(u)}
                >
                  {busyUserId === u.userId ? "Adding…" : "Take on"}
                </button>
              </li>
            ))}
          </ul>
          <Pager label="Available users" {...availablePaging} total={available.length} onChange={setAvailablePage} />
          </>
        )}
      </main>
    </>
  );
}
