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
  TRIAL_DAYS,
  accessFor,
  currentPlanKey,
  formatPrice,
  isInPerson,
  isTrainerPlan,
  isTrialPlan,
} from "../../../lib/billing";
import { isFreeClient, isOnlineUser, isTrainerListed, trainerStats } from "../../../lib/adminUsers";
import styles from "./page.module.css";
import { useConfirm } from "../../../components/ConfirmDialog";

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
              {used} of {limit} in-person places used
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
                  {isFreeClient(c) ? "Free" : c.subscription?.plan === PLAN_KEYS.CLIENT_PRO ? "In person · Pro" : "Online"}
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

// The Clients column in the Trainers view: places used and a small meter.
function ClientsSummary({ stats }) {
  const { used, limit, level } = stats;
  if (limit == null) return <span className={styles.nowrap}>{used} · no limit</span>;
  const pct = Math.min(100, Math.round((used / limit) * 100));
  return (
    <span className={styles.clientsCell}>
      <span className={`${styles.nowrap} ${level === "full" ? styles.textBad : level === "near" ? styles.textWarn : ""}`}>
        {used} / {limit}
      </span>
      <span className={styles.meter} aria-hidden="true">
        <span className={`${styles.meterFill} ${styles[`meter_${level}`]}`} style={{ width: `${pct}%` }} />
      </span>
    </span>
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
  { value: PLAN_KEYS.CLIENT_PRO, label: "Pro with trainer" },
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
  // PTs who didn't pay (see enforceTrainerPayment in lib/subscriptions.js).
  if (u.deactivatedAt) return { badge: "Deactivated", tone: "bad", detail: `Didn't pay — deactivated and clients released ${fmt(u.deactivatedAt)}` };
  if (u.trainerGrace && !a.hasAccess) {
    return {
      badge: PLANS[sub?.plan]?.name ?? "No plan",
      tone: "bad",
      detail: `Not paid since ${fmt(u.trainerGrace.endedAt)} · clients released ${fmt(u.trainerGrace.endsAt)} unless they pay`,
    };
  }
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
    const left = `${a.trialDaysLeft} day${a.trialDaysLeft === 1 ? "" : "s"} left · ends ${fmt(sub.trialEndsAt)}`;
    // Started when their PT released them from in-person training.
    const from = !sub.fromInPerson
      ? ""
      : sub.fromInPerson.reason === "trainer_deactivated"
        ? `Released when their PT was deactivated ${fmt(sub.fromInPerson.releasedAt)} · `
        : `Released by their PT ${fmt(sub.fromInPerson.releasedAt)} · `;
    return { badge: plan.name, tone: "trial", detail: from + left };
  }
  const tone = sub.plan === PLAN_KEYS.PRO || sub.plan === PLAN_KEYS.CLIENT_PRO || isTrainerPlan(sub.plan) ? "pro" : "basic";
  if (sub.plan === PLAN_KEYS.CLIENT_PRO) {
    const upgraded = `Upgraded in-person client since ${fmt(sub.startedAt)} · `;
    if (sub.trainerLeft) {
      return { badge: plan.name, tone, detail: `${upgraded}PT deactivated ${fmt(sub.trainerLeft.releasedAt)} · ends ${fmt(sub.currentPeriodEnd)}, then needs Basic or Pro` };
    }
    return sub.cancelAtPeriodEnd
      ? { badge: plan.name, tone, detail: `${upgraded}cancelled · back to free in-person ${fmt(sub.currentPeriodEnd)}` }
      : { badge: plan.name, tone, detail: `${upgraded}renews ${fmt(sub.currentPeriodEnd)} · ${formatPrice(plan.pricePence)}/month` };
  }
  // Was Pro with their trainer until the PT released them.
  if (sub.fromClientPro) {
    const released = `Released by their PT ${fmt(sub.fromClientPro.releasedAt)} · `;
    return sub.cancelAtPeriodEnd
      ? { badge: plan.name, tone, detail: `${released}access until ${fmt(sub.currentPeriodEnd)}` }
      : { badge: plan.name, tone, detail: `${released}renews ${fmt(sub.currentPeriodEnd)} · ${formatPrice(plan.pricePence)}/month` };
  }
  if (sub.cancelAtPeriodEnd) return { badge: plan.name, tone, detail: `Cancelled · access until ${fmt(sub.currentPeriodEnd)}` };
  if (sub.pendingPlan) return { badge: plan.name, tone, detail: `Moves to ${PLANS[sub.pendingPlan].name} on ${fmt(sub.currentPeriodEnd)}` };
  return { badge: plan.name, tone, detail: `Renews ${fmt(sub.currentPeriodEnd)} · ${formatPrice(plan.pricePence)}/month` };
}

export default function AdminUsersPage() {
  const [confirm, confirmDialog] = useConfirm();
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
  // The one user whose details row is open.
  const [expandedId, setExpandedId] = useState(null);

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
      const { user, releasedClients, planChanged } = await api.patch(`/api/admin/users/${target.userId}`, changes);
      if (releasedClients || planChanged) {
        // Their clients were unassigned, or their plan replaced, server-side — refresh everyone.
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
    if (
      role === ROLES.ADMIN &&
      !(await confirm({ title: "Make them an admin?", body: `${who} will be able to manage every user.`, confirmLabel: "Make admin" }))
    ) {
      return;
    }
    const isTrainer = target.role === ROLES.PT || target.role === ROLES.ADMIN;
    const hasClients = isTrainer && users.some((u) => u.ptUserId === target.userId);
    const toTrial = isTrainerPlan(target.subscription?.plan);
    if (role === ROLES.USER && (hasClients || toTrial)) {
      const plan = PLANS[target.subscription?.plan]?.name;
      const body = [
        hasClients && `${who} has clients. Making them a User will unassign all of their clients.`,
        toTrial &&
          `Their ${plan ? `${plan} ` : ""}trainer plan ends now and they start a ${TRIAL_DAYS}-day free trial as a member — they'll choose Basic or Pro after that.`,
      ]
        .filter(Boolean)
        .join(" ");
      const ok = await confirm({
        title: hasClients ? "Unassign their clients?" : "Move them to a free trial?",
        body,
        confirmLabel: "Make User",
        danger: true,
      });
      if (!ok) return;
    }
    await updateUser(target, { role }, `Could not change ${who}'s role.`);
  };

  const deleteUser = async (target) => {
    const who = target.name || target.email;
    const clientCount = users.filter((u) => u.ptUserId === target.userId).length;
    const message =
      "This removes their sign-in, profile, programmes, workout history and body measurements. " +
      (clientCount ? `Their ${clientCount} client${clientCount === 1 ? "" : "s"} will be left without a trainer. ` : "") +
      "This can't be undone.";
    if (!(await confirm({ title: `Delete ${who}?`, body: message, confirmLabel: "Delete user", danger: true }))) return;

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
            Free users are in-person clients a trainer invited; online users pay for themselves. Only in-person clients (free,
            or upgraded to Pro with their trainer) and invites waiting count toward a trainer&apos;s client places — Pro
            members they&apos;ve taken on don&apos;t.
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
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">User</th>
                <th scope="col">Plan</th>
                {view === "trainers" && <th scope="col">Clients</th>}
                <th scope="col">Role</th>
                <th scope="col">PT</th>
                <th scope="col" className={styles.num}>Programmes</th>
                <th scope="col">Joined</th>
                <th scope="col">
                  <span className={styles.srOnly}>Details</span>
                </th>
              </tr>
            </thead>
            {filtered.map((u) => {
              const isMe = u.userId === myUserId;
              const access = accessFor(u);
              const plan = planSummary(u);
              const sub = u.subscription;
              const card = sub?.paymentMethod;
              const payments = [...(u.payments ?? [])].reverse();
              const totalPaid = payments.filter((p) => p.status === "succeeded").reduce((sum, p) => sum + p.amountPence, 0);
              const stats = statsById[u.userId];
              const open = expandedId === u.userId;
              const detailsId = `user-details-${u.userId}`;
              return (
                // One <tbody> per user keeps the row and its details together.
                <tbody key={u.userId} className={`${styles.group} ${open ? styles.groupOpen : ""}`}>
                  <tr className={styles.row}>
                    <th scope="row" className={styles.userCell}>
                      <Avatar src={u.avatarUrl} name={u.name} email={u.email} size={36} />
                      <span className={styles.who}>
                        <span className={styles.name}>
                          <span className={styles.nameText}>{u.name || "No name yet"}</span>
                          {isMe && <span className={styles.you}>You</span>}
                        </span>
                        <span className={styles.email}>{u.email}</span>
                      </span>
                    </th>
                    <td data-label="Plan">
                      <span className={styles.planCell}>
                        <span className={`${styles.planBadge} ${styles[`tone_${plan.tone}`]}`}>{plan.badge}</span>
                        <span className={styles.planDetail}>{plan.detail}</span>
                      </span>
                    </td>
                    {view === "trainers" && (
                      <td data-label="Clients">
                        {stats ? <ClientsSummary stats={stats} /> : "—"}
                      </td>
                    )}
                    <td data-label="Role">
                      <Dropdown
                        className={styles.roleSelect}
                        value={u.role}
                        disabled={isMe || savingUserId === u.userId}
                        title={isMe ? "You can't change your own role" : undefined}
                        onChange={(role) => changeRole(u, role)}
                        aria-label={`Role for ${u.name || u.email}`}
                        options={Object.values(ROLES).map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
                      />
                    </td>
                    {/* Read-only: trainers take clients on (or invite them) from Trainer mode. */}
                    <td data-label="PT" className={styles.ptCell}>
                      {!u.ptUserId ? (
                        <span className={styles.dim}>No PT</span>
                      ) : u.ptUserId === u.userId ? (
                        "Themselves"
                      ) : (
                        nameById[u.ptUserId] ?? "Unknown"
                      )}
                    </td>
                    <td data-label="Programmes" className={styles.num}>
                      {access.staff ? (
                        <span className={styles.dim}>—</span>
                      ) : (
                        <>
                          {u.programmesBuilt ?? 0}
                          <span className={styles.dim}>
                            {access.programmeLimit == null ? (access.needsPlan ? "" : " / ∞") : ` / ${access.programmeLimit}`}
                          </span>
                        </>
                      )}
                    </td>
                    <td data-label="Joined" className={styles.nowrap}>
                      {fmt(u.createdAt)}
                    </td>
                    <td className={styles.toggleCell}>
                      <button
                        type="button"
                        className={styles.toggle}
                        aria-expanded={open}
                        aria-controls={detailsId}
                        onClick={() => setExpandedId(open ? null : u.userId)}
                      >
                        <span>{open ? "Hide" : "Details"}</span>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M6 9l6 6 6-6" />
                        </svg>
                      </button>
                    </td>
                  </tr>
                  {open && (
                    <tr className={styles.detailsRow} id={detailsId}>
                      <td colSpan={view === "trainers" ? 8 : 7}>
                        <div className={styles.details}>
                          {stats && <TrainerStats stats={stats} clients={clientsById[u.userId] ?? []} />}
                          <h3 className={styles.detailsHeading}>Profile & billing</h3>
                          <dl>
                            <div>
                              <dt>Address</dt>
                              <dd>{u.address || "—"}</dd>
                            </div>
                            <div>
                              <dt>Height</dt>
                              <dd>{formatHeight(u.heightCm, me?.heightUnit)}</dd>
                            </div>
                            <div>
                              <dt>Weight</dt>
                              <dd>{formatWeight(u.weightKg, me?.weightUnit)}</dd>
                            </div>
                            {!access.staff && (
                              <>
                                <div>
                                  <dt>Plan</dt>
                                  <dd>
                                    {!sub
                                      ? "None"
                                      : currentPlanKey(sub) !== sub.plan
                                        ? `${PLANS[currentPlanKey(sub)].name} · since ${fmt(sub.currentPeriodEnd)}`
                                        : `${PLANS[sub.plan].name} · since ${fmt(sub.startedAt)}`}
                                  </dd>
                                </div>
                                <div>
                                  <dt>Free trial</dt>
                                  <dd>{u.trialUsedAt ? `Taken ${fmt(u.trialUsedAt)}` : "Not taken"}</dd>
                                </div>
                                <div>
                                  <dt>Card</dt>
                                  <dd>
                                    {card
                                      ? `${BRAND_LABELS[card.brand] ?? "Card"} •••• ${card.last4} · exp ${String(card.expMonth).padStart(2, "0")}/${String(card.expYear).slice(-2)}`
                                      : "—"}
                                  </dd>
                                </div>
                                <div>
                                  <dt>Extra programmes</dt>
                                  <dd>{u.extraProgrammeSlots ? `${u.extraProgrammeSlots} (bought in packs)` : "—"}</dd>
                                </div>
                                <div>
                                  <dt>Total paid</dt>
                                  <dd>{formatPrice(totalPaid)}</dd>
                                </div>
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
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              );
            })}
          </table>
        )}
      </main>
      {confirmDialog}
    </>
  );
}
