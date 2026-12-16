"use client";

import { loginHref } from "../../lib/loginRedirect";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "../../components/AuthProvider";
import AppHeader from "../../components/AppHeader";
import CardForm, { BRAND_LABELS } from "../../components/CardForm";
import ConfirmDialog from "../../components/ConfirmDialog";
import { useBilling } from "../../lib/useBilling";
import { PLANS, PLAN_KEYS, SUBSCRIPTION_STATUS, formatPrice, isClientPro, isInPerson, isTrainerClientPlan, isTrialPlan } from "../../lib/billing";
import styles from "./billing.module.css";

const fmtDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

// One line on where their plan stands.
function statusLine(sub, access) {
  if (!sub) return { text: "No plan yet.", tone: "warn" };
  const plan = PLANS[sub.plan];
  if (isInPerson(sub.plan)) {
    return access.hasAccess
      ? { text: "Free — your trainer covers it while you train with them.", tone: "ok" }
      : { text: "You're no longer with your trainer — choose a plan to keep using the app.", tone: "warn" };
  }
  switch (sub.status) {
    case SUBSCRIPTION_STATUS.TRIALING:
      return access.hasAccess
        ? { text: `${access.trialDaysLeft} day${access.trialDaysLeft === 1 ? "" : "s"} left — ends ${fmtDate(sub.trialEndsAt)}.`, tone: "ok" }
        : { text: `Ended ${fmtDate(sub.trialEndsAt)}.`, tone: "warn" };
    case SUBSCRIPTION_STATUS.ACTIVE:
      if (!access.hasAccess) return { text: "Renewal due — reload to update.", tone: "warn" };
      if (sub.trainerLeft) {
        return {
          text: `Your trainer's account has closed. You keep Pro features until ${fmtDate(sub.currentPeriodEnd)} and it won't renew — choose Basic or Pro to carry on after that.`,
          tone: "warn",
        };
      }
      if (sub.cancelAtPeriodEnd && isClientPro(sub.plan)) {
        return { text: `Cancelled — Pro features until ${fmtDate(sub.currentPeriodEnd)}, then you're back to a free in-person client.`, tone: "warn" };
      }
      if (sub.cancelAtPeriodEnd) return { text: `Cancelled — you have access until ${fmtDate(sub.currentPeriodEnd)}.`, tone: "warn" };
      if (isClientPro(sub.plan)) {
        return { text: `Renews ${fmtDate(sub.currentPeriodEnd)} for ${formatPrice(plan.pricePence)} — the Basic price, while you train with your trainer.`, tone: "ok" };
      }
      if (sub.pendingPlan) {
        return { text: `Moves to ${PLANS[sub.pendingPlan].name} on ${fmtDate(sub.currentPeriodEnd)} (${formatPrice(PLANS[sub.pendingPlan].pricePence)}/month).`, tone: "ok" };
      }
      return { text: `Renews ${fmtDate(sub.currentPeriodEnd)} for ${formatPrice(plan.pricePence)}.`, tone: "ok" };
    case SUBSCRIPTION_STATUS.PAST_DUE:
      return { text: "Your last payment failed — update your card to carry on.", tone: "bad" };
    default:
      return { text: `Ended ${sub.endedAt ? fmtDate(sub.endedAt) : ""}.`, tone: "warn" };
  }
}

// Plan & billing: where their plan stands, programmes used (and buying more
// on Basic), card on file, cancelling / resuming, and payment history.
export default function BillingPage() {
  const router = useRouter();
  const { user, loading: sessionLoading } = useAuth();
  const { data, error: loadError, act } = useBilling();
  const [busy, setBusy] = useState(null); // which action is running
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [cardFor, setCardFor] = useState(null); // null | "update_card" | "buy_pack"
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [upgrading, setUpgrading] = useState(false); // showing the card form for the client upgrade

  useEffect(() => {
    if (!sessionLoading && !user) router.replace(loginHref());
  }, [sessionLoading, user, router]);

  if (sessionLoading || !user) return null;

  const run = async (action, details) => {
    setBusy(action);
    setError("");
    setMessage("");
    try {
      setMessage(await act(action, details));
      setCardFor(null);
      setConfirmCancel(false);
      setUpgrading(false);
    } catch (err) {
      setError(err.message || "Something went wrong — please try again.");
    } finally {
      setBusy(null);
    }
  };

  const sub = data?.subscription;
  const access = data?.access;
  const plan = sub ? PLANS[sub.plan] : null;
  const status = data && statusLine(sub, access);
  const card = sub?.paymentMethod;
  // A live paid monthly plan (not a trial or an in-person client) — can be cancelled or resumed.
  // (Not an upgrade whose trainer's account closed: that just runs out.)
  const canManagePaidPlan = !!access?.hasAccess && sub?.status === SUBSCRIPTION_STATUS.ACTIVE && !isInPerson(sub.plan) && !sub.trainerLeft;
  // An in-person client still with their PT: they can't pick another plan,
  // only take the discounted upgrade (or, once upgraded, cancel it).
  const withTrainer = !!access?.hasAccess && isTrainerClientPlan(sub?.plan) && !sub.trainerLeft;
  const standing = data?.trainerStanding;
  const canUpgrade = withTrainer && isInPerson(sub.plan);
  const upgradePlan = PLANS[PLAN_KEYS.CLIENT_PRO];
  const upgrade = (paymentMethod) => run("subscribe", { plan: PLAN_KEYS.CLIENT_PRO, ...(paymentMethod && { paymentMethod }) });

  return (
    <>
      {/* Home, unless their plan has ended — the app would only send them
          straight back to choose one, so Settings instead. */}
      {access && !access.staff && !access.hasAccess ? (
        <AppHeader backHref="/settings" backLabel="Settings" />
      ) : (
        <AppHeader backHref="/" backLabel="Programs" />
      )}
      <main className={styles.main}>
        <h1 className={styles.title}>Plan & billing</h1>

        {!data ? (
          <p className={styles.muted}>{loadError || "Loading…"}</p>
        ) : access.staff ? (
          <p className={styles.muted}>Admin accounts have full access without a plan.</p>
        ) : (
          <>
            {message && <p className={styles.success}>{message}</p>}
            {error && <p className={styles.error}>{error}</p>}
            {standing?.deactivatedAt ? (
              <p className={styles.error}>
                Your trainer account was deactivated on {fmtDate(standing.deactivatedAt)} because we didn&apos;t receive payment, and your clients
                were released. Choose a trainer plan to reactivate it.
              </p>
            ) : standing?.graceEndsAt ? (
              <p className={styles.error}>
                Your plan ended on {fmtDate(standing.endedAt)}. Your clients can use the app until {fmtDate(standing.graceEndsAt)}. Choose a plan
                before then, or your account will be deactivated and all your clients released.
              </p>
            ) : null}

            <section className={styles.card}>
              <div className={styles.planRow}>
                <div>
                  <p className={styles.label}>Your plan</p>
                  <p className={styles.planName}>
                    {plan ? plan.name : "None"}
                    {plan?.pricePence > 0 && <span className={styles.price}> · {formatPrice(plan.pricePence)}/month</span>}
                  </p>
                </div>
                {!withTrainer && (
                  <Link href="/subscribe?next=/billing" className={styles.secondary}>
                    {access.hasAccess ? "Change plan" : "Choose a plan"}
                  </Link>
                )}
              </div>
              {canManagePaidPlan && (sub.cancelAtPeriodEnd || sub.pendingPlan) ? (
                // Cancelled, or moving plan: the status and the way to undo it, together.
                <div className={styles.notice}>
                  <p className={`${styles.status} ${styles[status.tone]}`}>{status.text}</p>
                  <button type="button" className={styles.primary} disabled={!!busy} onClick={() => run("resume")}>
                    {busy === "resume" ? "Saving…" : sub.pendingPlan ? `Stay on ${plan.name}` : "Keep my plan"}
                  </button>
                </div>
              ) : (
                <p className={`${styles.status} ${styles[status.tone]}`}>{status.text}</p>
              )}
              {/* A quiet text link, not a button — the confirm dialog says what cancelling means. */}
              {canManagePaidPlan && !sub.cancelAtPeriodEnd && (
                <button type="button" className={styles.cancelLink} disabled={!!busy} onClick={() => setConfirmCancel(true)}>
                  Cancel plan
                </button>
              )}
            </section>

            {canUpgrade && (
              <section className={`${styles.card} ${styles.upgradeCard}`}>
                <p className={styles.label}>Upgrade</p>
                <p className={styles.planName}>
                  {upgradePlan.name}
                  <span className={styles.price}> · {formatPrice(upgradePlan.pricePence)}/month</span>
                </p>
                <p className={styles.muted}>
                  Everything Pro has, at the Basic price, while you train with your trainer. They stay your trainer and can see and help
                  with everything you do.
                </p>
                <ul className={styles.featureList}>
                  <li>Build as many programmes of your own as you like</li>
                  <li>Run them, edit them and track your progress</li>
                  <li>Keep running the programmes your trainer builds, and chat with them</li>
                  <li>Cancel any time — you go back to being a free in-person client</li>
                </ul>
                {upgrading ? (
                  <CardForm
                    submitLabel={`Pay ${formatPrice(upgradePlan.pricePence)} and upgrade`}
                    busy={busy === "subscribe"}
                    onSubmit={(paymentMethod) => upgrade(paymentMethod)}
                  />
                ) : (
                  <div className={styles.actions}>
                    {card && (
                      <button type="button" className={styles.primary} disabled={!!busy} onClick={() => upgrade()}>
                        {busy === "subscribe"
                          ? "Processing…"
                          : `Upgrade for ${formatPrice(upgradePlan.pricePence)} · ${BRAND_LABELS[card.brand] ?? "card"} •••• ${card.last4}`}
                      </button>
                    )}
                    <button
                      type="button"
                      className={card ? styles.secondary : styles.primary}
                      disabled={!!busy}
                      onClick={() => setUpgrading(true)}
                    >
                      {card ? "Use another card" : `Upgrade for ${formatPrice(upgradePlan.pricePence)}/month`}
                    </button>
                  </div>
                )}
              </section>
            )}

            {data.clients && (
              <section className={styles.card}>
                <p className={styles.label}>In-person clients</p>
                <p className={styles.planName}>
                  {data.clients.used}
                  <span className={styles.price}> of {data.clients.limit}</span>
                </p>
                {access.canCoach && data.clients.used >= data.clients.limit && (
                  <p className={styles.muted}>
                    Your plan is full. <Link href="/subscribe?next=/billing">Move to a bigger plan</Link> to invite more in-person clients.
                  </p>
                )}
                <p className={styles.muted}>Pro members you take on don&apos;t count towards this.</p>
              </section>
            )}

            {!isInPerson(sub?.plan) && (
            <section className={styles.card}>
              <p className={styles.label}>Programmes you&apos;ve built</p>
              <p className={styles.planName}>
                {data.programmes.used}
                {data.programmes.limit == null ? <span className={styles.price}> · unlimited</span> : <span className={styles.price}> of {data.programmes.limit}</span>}
              </p>
              {data.extraProgrammeSlots > 0 && <p className={styles.muted}>Includes {data.extraProgrammeSlots} extra from top-ups.</p>}
              {access.canBuyPack && (
                <>
                  <p className={styles.muted}>
                    Need more? Add {data.pack.programmes} programmes for {formatPrice(data.pack.pricePence)} (one-off), or move to Pro for unlimited.
                  </p>
                  {cardFor === "buy_pack" ? (
                    <CardForm
                      submitLabel={`Pay ${formatPrice(data.pack.pricePence)}`}
                      busy={busy === "buy_pack"}
                      onSubmit={(paymentMethod) => run("buy_pack", { paymentMethod })}
                    />
                  ) : (
                    <div className={styles.actions}>
                      {card ? (
                        <button type="button" className={styles.primary} disabled={!!busy} onClick={() => run("buy_pack")}>
                          {busy === "buy_pack"
                            ? "Processing…"
                            : `Add ${data.pack.programmes} for ${formatPrice(data.pack.pricePence)} · ${BRAND_LABELS[card.brand] ?? "card"} •••• ${card.last4}`}
                        </button>
                      ) : null}
                      <button type="button" className={styles.secondary} disabled={!!busy} onClick={() => setCardFor("buy_pack")}>
                        {card ? "Use another card" : `Add ${data.pack.programmes} for ${formatPrice(data.pack.pricePence)}`}
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
            )}

            {sub && !isTrialPlan(sub.plan) && !isInPerson(sub.plan) && (
              <section className={styles.card}>
                <p className={styles.label}>Card</p>
                {card ? (
                  <p className={styles.planName}>
                    {BRAND_LABELS[card.brand] ?? "Card"} •••• {card.last4}
                    <span className={styles.price}>
                      {" "}
                      · expires {String(card.expMonth).padStart(2, "0")}/{String(card.expYear).slice(-2)}
                    </span>
                  </p>
                ) : (
                  <p className={styles.muted}>No card on file.</p>
                )}
                {cardFor === "update_card" ? (
                  <CardForm
                    submitLabel={sub.status === SUBSCRIPTION_STATUS.PAST_DUE ? `Save card & pay ${formatPrice(plan.pricePence)}` : "Save card"}
                    busy={busy === "update_card"}
                    onSubmit={(paymentMethod) => run("update_card", { paymentMethod })}
                  />
                ) : (
                  <div className={styles.actions}>
                    <button type="button" className={styles.secondary} disabled={!!busy} onClick={() => setCardFor("update_card")}>
                      Update card
                    </button>
                  </div>
                )}
              </section>
            )}

            <h2 className={styles.sectionTitle}>Payments</h2>
            {data.payments.length === 0 ? (
              <p className={styles.muted}>No payments yet.</p>
            ) : (
              <ul className={styles.payments}>
                {data.payments.map((p) => (
                  <li key={p.id} className={styles.payment}>
                    <span>
                      <span className={styles.paymentDesc}>{p.description}</span>
                      <span className={styles.muted}>
                        {fmtDate(p.at)}
                        {p.card ? ` · ${p.card}` : ""}
                        {p.status !== "succeeded" && p.failureMessage ? ` · ${p.failureMessage}` : ""}
                      </span>
                    </span>
                    <span className={p.status === "succeeded" ? styles.paymentAmount : styles.paymentFailed}>
                      {p.status === "succeeded" ? formatPrice(p.amountPence) : "Failed"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {access.hasAccess && (
              <Link href="/" className={styles.backHome}>
                Back to programs
              </Link>
            )}
            <p className={styles.testNote}>Test mode — payments are simulated and no money is taken.</p>
          </>
        )}
      </main>

      {confirmCancel && sub && (
        <ConfirmDialog
          title="Cancel your plan?"
          confirmLabel="Cancel plan"
          cancelLabel="Keep plan"
          busyLabel="Cancelling…"
          danger
          busy={busy === "cancel"}
          error={error}
          onConfirm={() => run("cancel")}
          onCancel={() => setConfirmCancel(false)}
        >
          {isClientPro(sub.plan) ? (
            <p>
              You&apos;ll keep {plan.name} until <strong>{fmtDate(sub.currentPeriodEnd)}</strong> and won&apos;t be charged again. After
              that you go back to being a free in-person client: you keep your trainer, chat and the programmes you&apos;ve built,
              but can&apos;t build new ones.
            </p>
          ) : (
            <p>
              You&apos;ll keep {plan.name} until <strong>{fmtDate(sub.currentPeriodEnd)}</strong> and won&apos;t be charged again. After
              that you&apos;ll need to choose a plan to keep using the app.
            </p>
          )}
          {sub.plan === PLAN_KEYS.PRO && <p>Your trainer and chat end when Pro does.</p>}
          {plan.clientLimit != null &&
            (data.clientsReleasedAt ? (
              <p>
                Your clients then get one more month: you and they keep using the app (you just can&apos;t add new clients). If you
                haven&apos;t chosen a plan by <strong>{fmtDate(data.clientsReleasedAt)}</strong>, your account is deactivated and all your
                clients are released.
              </p>
            ) : (
              <p>Trainer mode closes then.</p>
            ))}
        </ConfirmDialog>
      )}
    </>
  );
}
