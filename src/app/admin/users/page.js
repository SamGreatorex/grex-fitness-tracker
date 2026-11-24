"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../../components/AuthProvider";
import { api } from "../../../lib/apiClient";
import { ROLES, ROLE_LABELS } from "../../../lib/profile";
import { formatHeight, formatWeight } from "../../../lib/units";
import AppHeader from "../../../components/AppHeader";
import Avatar from "../../../components/Avatar";
import Dropdown from "../../../components/Dropdown";
import { BRAND_LABELS } from "../../../components/CardForm";
import {
  PLANS,
  PLAN_KEYS,
  SUBSCRIPTION_STATUS,
  accessFor,
  currentPlanKey,
  formatPrice,
  isInPerson,
  isTrainerPlan,
  isTrialPlan,
} from "../../../lib/billing";
import { isFreeClient, isOnlineUser, isTrainerListed, trainerStats } from "../../../lib/adminUsers";
import styles from "./page.module.css";

// The lists along the top: everyone, trainers (with their client numbers),
// or members who signed up online and pay for themselves.
const VIEWS = [
  { value: "all", label: "All users" },
  { value: "trainers", label: "Trainers" },
  { value: "online", label: "Online users" },
];
const LEVEL_ORDER = { full: 0, near: 1, ok: 2 };

// A trainer's clients: free (in-person) vs online, invites waiting, and how
// close they are to their plan's client limit.
function TrainerStats({ stats, clients }) {
  const { free, online, pendingInvites, used, limit, remaining, level } = stats;
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div className={styles.trainerStats}>
      <span className={styles.statsCounts}>
        <span>
          <strong>{free}</strong> free {free === 1 ? "user" : "users"}
        </span>
        <span>
          <strong>{online}</strong> online {online === 1 ? "user" : "users"}
        </span>
        {pendingInvites > 0 && (
          <span>
            <strong>{pendingInvites}</strong> {pendingInvites === 1 ? "invite" : "invites"} pending
          </span>
        )}
      </span>
      {limit == null ? (
        <span className={styles.planDetail}>No client limit</span>
      ) : (
        <>
          <span className={styles.statsLimit}>
            <span>
              {used} of {limit} client places used
            </span>
            {level === "full" ? (
              <span className={`${styles.planBadge} ${styles.tone_bad}`}>At limit</span>
            ) : level === "near" ? (
              <span className={`${styles.planBadge} ${styles.tone_trial}`}>
                Near limit · {remaining} left
              </span>
            ) : null}
          </span>
          <span className={styles.meter} aria-hidden="true">
            <span className={`${styles.meterFill} ${styles[`meter_${level}`]}`} style={{ width: `${pct}%` }} />
          </span>
        </>
      )}
      {clients.length > 0 && (
        <details className={styles.clientList}>
          <summary>
            {clients.length} {clients.length === 1 ? "client" : "clients"}
          </summary>
          <ul>
            {clients.map((c) => (
              <li key={c.userId}>
                <span className={styles.clientWho}>
                  <span className={styles.clientName}>{c.name || "No name yet"}</span>
                  <span className={styles.email}>{c.email}</span>
                </span>
                <span className={`${styles.planBadge} ${isFreeClient(c) ? styles.tone_basic : styles.tone_pro}`}>
                  {isFreeClient(c) ? "Free" : "Online"}
                </span>
                <span className={styles.planDetail}>since {fmt(c.ptAssignedAt)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

const dateFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
const fmt = (iso) => (iso ? dateFormat.format(new Date(iso)) : "—");

// Which plan group a user is in, for the filter and counts.
const PLAN_GROUPS = [
  { value: PLAN_KEYS.TRIAL, label: "Trial" },
  { value: PLAN_KEYS.BASIC, label: "Basic" },
  { value: PLAN_KEYS.PRO, label: "Pro" },
  { value: PLAN_KEYS.IN_PERSON, label: "In-person" },
  { value: "trainer", label: "Trainer plans" },
  { value: "ended", label: "Ended / unpaid" },
  { value: "none", label: "No plan" },
  { value: "staff", label: "Admins" },
];

function planGroup(u) {
  const a = accessFor(u);
  if (a.staff) return "staff";
  if (a.needsPlan) return "none";
  // A paid month awaiting renewal still counts as on its plan.
  if (!a.hasAccess && !(u.subscription.status === SUBSCRIPTION_STATUS.ACTIVE && !u.subscription.cancelAtPeriodEnd)) return "ended";
  const plan = currentPlanKey(u.subscription);
  if (isTrialPlan(plan)) return PLAN_KEYS.TRIAL;
  if (isTrainerPlan(plan)) return "trainer";
  return plan;
}

// The plan badge and one line on where it stands, e.g. "Pro" + "Renews
// 8 Nov 2026 · £10.99/month".
function planSummary(u) {
  const a = accessFor(u);
  const sub = u.subscription;
  if (a.staff) return { badge: "Admin", tone: "muted", detail: "No plan needed" };
  if (!sub) return { badge: "No plan", tone: "muted", detail: "Hasn't chosen a plan yet" };
  const plan = PLANS[sub.plan];
  if (isInPerson(sub.plan)) {
    return a.hasAccess
      ? { badge: plan.name, tone: "basic", detail: `Free — paid for by their PT since ${fmt(sub.startedAt)}` }
      : { badge: plan.name, tone: "bad", detail: "Released by their PT — needs a plan of their own" };
  }
  if (sub.status === SUBSCRIPTION_STATUS.PAST_DUE) return { badge: plan.name, tone: "bad", detail: `Payment failed ${fmt(sub.failedAt)}` };
  // Renewals happen on the member's next visit, so a paid month that's run
  // out (and wasn't cancelled) is due to renew, not over.
  if (!a.hasAccess && sub.status === SUBSCRIPTION_STATUS.ACTIVE && !sub.cancelAtPeriodEnd) {
    // A booked plan change has already happened (see currentPlanKey).
    const now = PLANS[currentPlanKey(sub)];
    const tone = now.key === PLAN_KEYS.PRO || isTrainerPlan(now.key) ? "pro" : "basic";
    const detail =
      now.key !== sub.plan
        ? `Moved from ${plan.name} on ${fmt(sub.currentPeriodEnd)} — first ${now.name} payment on their next visit`
        : `Renewal due since ${fmt(sub.currentPeriodEnd)} — renews on their next visit`;
    return { badge: now.name, tone, detail };
  }
  if (!a.hasAccess) return { badge: plan.name, tone: "bad", detail: `Ended ${fmt(sub.endedAt ?? sub.trialEndsAt ?? sub.currentPeriodEnd)}` };
  if (sub.status === SUBSCRIPTION_STATUS.TRIALING) {
    return { badge: plan.name, tone: "trial", detail: `${a.trialDaysLeft} day${a.trialDaysLeft === 1 ? "" : "s"} left · ends ${fmt(sub.trialEndsAt)}` };
  }
  const tone = sub.plan === PLAN_KEYS.PRO || isTrainerPlan(sub.plan) ? "pro" : "basic";
  if (sub.cancelAtPeriodEnd) return { badge: plan.name, tone, detail: `Cancelled · access until ${fmt(sub.currentPeriodEnd)}` };
  if (sub.pendingPlan) return { badge: plan.name, tone, detail: `Moves to ${PLANS[sub.pendingPlan].name} on ${fmt(sub.currentPeriodEnd)}` };
  return { badge: plan.name, tone, detail: `Renews ${fmt(sub.currentPeriodEnd)} · ${formatPrice(plan.pricePence)}/month` };
}

export default function AdminUsersPage() {
  const { userId: myUserId, profile: me } = useAuth();
  const [users, setUsers] = useState(null);
  const [view, setView] = useState("all");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [planFilter, setPlanFilter] = useState("");
  const [savingUserId, setSavingUserId] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deletingUserId, setDeletingUserId] = useState(null);

  const load = useCallback(async () => {
    try {
      const { users } = await api.get("/api/admin/users");
      setUsers(users);
    } catch (err) {
      setError(err.message || "Could not load users.");
    }
  }, []);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  const updateUser = async (target, changes, failMessage) => {
    setSavingUserId(target.userId);
    setError("");
    try {
      const { user, releasedClients } = await api.patch(`/api/admin/users/${target.userId}`, changes);
      if (releasedClients) {
        // Their clients were unassigned server-side — refresh everyone.
        await load();
      } else {
        // Merged, so extras from the list (programmesBuilt) are kept.
        setUsers((list) => list.map((u) => (u.userId === user.userId ? { ...u, ...user } : u)));
      }
    } catch (err) {
      setError(err.message || failMessage);
    } finally {
      setSavingUserId(null);
    }
  };

  const changeRole = async (target, role) => {
    if (role === target.role) return;
    const who = target.name || target.email;
    if (role === ROLES.ADMIN && !window.confirm(`Make ${who} an admin? They'll be able to manage every user.`)) return;
    const isTrainer = target.role === ROLES.PT || target.role === ROLES.ADMIN;
    if (
      isTrainer &&
      role === ROLES.BASIC &&
      users.some((u) => u.ptUserId === target.userId) &&
      !window.confirm(`${who} has clients. Making them Basic will unassign all of their clients. Continue?`)
    ) {
      return;
    }
    await updateUser(target, { role }, `Could not change ${who}'s role.`);
  };

  const deleteUser = async (target) => {
    const who = target.name || target.email;
    const clientCount = users.filter((u) => u.ptUserId === target.userId).length;
    const message =
      `Permanently delete ${who}?\n\n` +
      "This removes their sign-in, profile, programmes, workout history and body measurements. " +
      (clientCount ? `Their ${clientCount} client${clientCount === 1 ? "" : "s"} will be left without a trainer. ` : "") +
      "This can't be undone.";
    if (!window.confirm(message)) return;

    setDeletingUserId(target.userId);
    setError("");
    setNotice("");
    try {
      await api.delete(`/api/admin/users/${target.userId}`);
      setNotice(`${who} has been deleted.`);
      // Reload: any clients they had are now unassigned.
      await load();
    } catch (err) {
      setError(`Couldn't finish deleting ${who}: ${err.message || "unknown error"}. You can try again.`);
    } finally {
      setDeletingUserId(null);
    }
  };

  // Anyone who can act as a PT.
  const trainers = useMemo(
    () => (users ?? []).filter((u) => u.role === ROLES.PT || u.role === ROLES.ADMIN),
    [users]
  );
  const nameById = useMemo(() => Object.fromEntries((users ?? []).map((u) => [u.userId, u.name || u.email])), [users]);

  // Each trainer's clients (not themselves), by name.
  const clientsById = useMemo(() => {
    const out = {};
    for (const u of users ?? []) {
      if (!u.ptUserId || u.ptUserId === u.userId) continue;
      (out[u.ptUserId] ??= []).push(u);
    }
    return out;
  }, [users]);

  // Client numbers for everyone listed as a trainer.
  const statsById = useMemo(() => {
    const out = {};
    for (const t of trainers) {
      const stats = trainerStats(t, users);
      if (isTrainerListed(t, stats.free + stats.online)) out[t.userId] = stats;
    }
    return out;
  }, [trainers, users]);

  const viewCounts = useMemo(
    () => ({
      all: users?.length ?? 0,
      trainers: Object.keys(statsById).length,
      online: (users ?? []).filter(isOnlineUser).length,
    }),
    [users, statsById]
  );
  const limitCounts = useMemo(() => {
    const c = { near: 0, full: 0 };
    for (const s of Object.values(statsById)) if (s.level !== "ok") c[s.level]++;
    return c;
  }, [statsById]);

  const filtered = useMemo(() => {
    if (!users) return null;
    const q = search.trim().toLowerCase();
    const list = users.filter(
      (u) =>
        (view !== "trainers" || !!statsById[u.userId]) &&
        (view !== "online" || isOnlineUser(u)) &&
        (!roleFilter || u.role === roleFilter) &&
        (!planFilter || planGroup(u) === planFilter) &&
        (!q || (u.name || "").toLowerCase().includes(q) || (u.email || "").toLowerCase().includes(q))
    );
    // Trainers at or near their limit first, then the fullest.
    if (view === "trainers") {
      const fill = (s) => (s.limit ? s.used / s.limit : -1);
      list.sort((a, b) => {
        const sa = statsById[a.userId];
        const sb = statsById[b.userId];
        return LEVEL_ORDER[sa.level] - LEVEL_ORDER[sb.level] || fill(sb) - fill(sa);
      });
    }
    return list;
  }, [users, view, statsById, search, roleFilter, planFilter]);

  const counts = useMemo(() => {
    const c = {};
    for (const u of users ?? []) c[u.role] = (c[u.role] ?? 0) + 1;
    return c;
  }, [users]);

  return (
    <>
      <AppHeader backHref="/admin" backLabel="Admin" />
      <main className={styles.main}>
        <h1 className={styles.title}>Users</h1>
        {users && (
          <div className={styles.views} role="tablist" aria-label="Which users">
            {VIEWS.map((v) => (
              <button
                key={v.value}
                type="button"
                role="tab"
                aria-selected={view === v.value}
                className={`${styles.view} ${view === v.value ? styles.viewActive : ""}`}
                onClick={() => setView(v.value)}
              >
                {v.label}
                <span className={styles.viewCount}>{viewCounts[v.value]}</span>
              </button>
            ))}
          </div>
        )}
        {users && view === "trainers" && (
          <p className={styles.subtitle}>
            Free users are in-person clients a trainer invited; online users signed up and pay for themselves. Both, plus
            invites waiting, count toward the trainer&apos;s client places.
            {(limitCounts.full > 0 || limitCounts.near > 0) &&
              ` ${[limitCounts.full && `${limitCounts.full} at their limit`, limitCounts.near && `${limitCounts.near} near it`]
                .filter(Boolean)
                .join(", ")}.`}
          </p>
        )}
        {users && view === "online" && (
          <p className={styles.subtitle}>Members who signed up online and pay for themselves — not trainers, admins or in-person clients.</p>
        )}
        {users && view === "all" && (
          <p className={styles.subtitle}>
            {users.length} {users.length === 1 ? "user" : "users"} ·{" "}
            {Object.values(ROLES)
              .map((r) => `${counts[r] ?? 0} ${ROLE_LABELS[r]}`)
              .join(" · ")}
          </p>
        )}
        <div className={styles.toolbar}>
          <input
            className={styles.search}
            type="search"
            placeholder="Search by name or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Dropdown
            className={styles.select}
            value={roleFilter}
            onChange={setRoleFilter}
            aria-label="Filter by role"
            options={[{ value: "", label: "All roles" }, ...Object.values(ROLES).map((r) => ({ value: r, label: ROLE_LABELS[r] }))]}
          />
          <Dropdown
            className={styles.select}
            value={planFilter}
            onChange={setPlanFilter}
            aria-label="Filter by plan"
            options={[{ value: "", label: "All plans" }, ...PLAN_GROUPS]}
          />
        </div>

        {error && <p className={styles.error}>{error}</p>}
        {notice && !error && <p className={styles.notice}>{notice}</p>}

        {!filtered ? (
          <p className={styles.empty}>Loading users…</p>
        ) : filtered.length === 0 ? (
          <p className={styles.empty}>No users match.</p>
        ) : (
          <ul className={styles.list}>
            {filtered.map((u) => {
              const isMe = u.userId === myUserId;
              const access = accessFor(u);
              const plan = planSummary(u);
              const sub = u.subscription;
              const card = sub?.paymentMethod;
              const payments = [...(u.payments ?? [])].reverse();
              const totalPaid = payments.filter((p) => p.status === "succeeded").reduce((sum, p) => sum + p.amountPence, 0);
              return (
                <li key={u.userId} className={styles.row}>
                  <Avatar src={u.avatarUrl} name={u.name} email={u.email} size={44} />
                  <div className={styles.info}>
                    <span className={styles.name}>
                      {u.name || "No name yet"}
                      {isMe && <span className={styles.you}>You</span>}
                    </span>
                    <span className={styles.email}>{u.email}</span>
                    <span className={styles.planLine}>
                      <span className={`${styles.planBadge} ${styles[`tone_${plan.tone}`]}`}>{plan.badge}</span>
                      <span className={styles.planDetail}>{plan.detail}</span>
                    </span>
                    {!access.staff && (
                      <span className={styles.planDetail}>
                        Programmes built: {u.programmesBuilt ?? 0}
                        {access.programmeLimit == null ? (access.needsPlan ? "" : " · unlimited") : ` of ${access.programmeLimit}`}
                      </span>
                    )}
                    {statsById[u.userId] && <TrainerStats stats={statsById[u.userId]} clients={clientsById[u.userId] ?? []} />}
                    <details className={styles.details}>
                      <summary>Profile & billing</summary>
                      <dl>
                        <dt>Address</dt>
                        <dd>{u.address || "—"}</dd>
                        <dt>Height</dt>
                        <dd>{formatHeight(u.heightCm, me?.heightUnit)}</dd>
                        <dt>Weight</dt>
                        <dd>{formatWeight(u.weightKg, me?.weightUnit)}</dd>
                        <dt>Joined</dt>
                        <dd>{u.createdAt ? dateFormat.format(new Date(u.createdAt)) : "—"}</dd>
                        {!access.staff && (
                          <>
                            <dt>Plan</dt>
                            <dd>
                              {!sub
                                ? "None"
                                : currentPlanKey(sub) !== sub.plan
                                  ? `${PLANS[currentPlanKey(sub)].name} · since ${fmt(sub.currentPeriodEnd)}`
                                  : `${PLANS[sub.plan].name} · since ${fmt(sub.startedAt)}`}
                            </dd>
                            <dt>Free trial</dt>
                            <dd>{u.trialUsedAt ? `Taken ${fmt(u.trialUsedAt)}` : "Not taken"}</dd>
                            <dt>Card</dt>
                            <dd>
                              {card
                                ? `${BRAND_LABELS[card.brand] ?? "Card"} •••• ${card.last4} · exp ${String(card.expMonth).padStart(2, "0")}/${String(card.expYear).slice(-2)}`
                                : "—"}
                            </dd>
                            <dt>Extra programmes</dt>
                            <dd>{u.extraProgrammeSlots ? `${u.extraProgrammeSlots} (bought in packs)` : "—"}</dd>
                            <dt>Total paid</dt>
                            <dd>{formatPrice(totalPaid)}</dd>
                          </>
                        )}
                      </dl>
                      {!access.staff && payments.length > 0 && (
                        <ul className={styles.payments}>
                          {payments.slice(0, 6).map((p) => (
                            <li key={p.id}>
                              <span>
                                {fmt(p.at)} · {p.description}
                              </span>
                              <span className={p.status === "succeeded" ? undefined : styles.paymentFailed}>
                                {p.status === "succeeded" ? formatPrice(p.amountPence) : `Failed — ${p.failureMessage ?? "declined"}`}
                              </span>
                            </li>
                          ))}
                          {payments.length > 6 && <li className={styles.planDetail}>…and {payments.length - 6} earlier</li>}
                        </ul>
                      )}
                      {!isMe && (
                        <button
                          type="button"
                          className={styles.deleteButton}
                          onClick={() => deleteUser(u)}
                          disabled={deletingUserId === u.userId}
                        >
                          {deletingUserId === u.userId ? "Deleting…" : "Delete user"}
                        </button>
                      )}
                    </details>
                  </div>
                  <div className={styles.controls}>
                    <div className={styles.controlLabel}>
                      <span aria-hidden="true">Role</span>
                      <Dropdown
                        className={styles.select}
                        value={u.role}
                        disabled={isMe || savingUserId === u.userId}
                        title={isMe ? "You can't change your own role" : undefined}
                        onChange={(role) => changeRole(u, role)}
                        aria-label={`Role for ${u.name || u.email}`}
                        options={Object.values(ROLES).map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
                      />
                    </div>
                    {/* Read-only: trainers take clients on (or invite them) from Trainer mode. */}
                    <div className={styles.controlLabel}>
                      <span>PT</span>
                      <span className={styles.ptName}>
                        {!u.ptUserId ? "No PT" : u.ptUserId === u.userId ? "Themselves" : nameById[u.ptUserId] ?? "Unknown"}
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </>
  );
}
