"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "../../components/AuthProvider";
import AppHeader from "../../components/AppHeader";
import PlanPicker, { AudienceSwitch } from "../../components/PlanPicker";
import CardForm, { BRAND_LABELS } from "../../components/CardForm";
import ReleaseClients from "./ReleaseClients";
import { useBilling } from "../../lib/useBilling";
import { SIGNUP_PLAN_KEY } from "../../lib/loginRedirect";
import {
  AUDIENCES,
  PLANS,
  PLAN_KEYS,
  PLAN_ORDER,
  SUBSCRIPTION_STATUS,
  TRIAL_DAYS,
  TRIAL_PLAN,
  formatPrice,
  isInPerson,
  isTrialPlan,
} from "../../lib/billing";
import styles from "./subscribe.module.css";
import Logo from "../../components/Logo";

const fmtDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

// Why they're here, in one line.
function headline(data) {
  const { access, subscription } = data;
  const trainer = data.audience === AUDIENCES.TRAINER;
  if (access.needsPlan) {
    return trainer
      ? { title: "Choose your trainer plan", text: "Trainer accounts now have a plan, priced by how many clients you train. You can change plan any time." }
      : { title: "Choose your plan", text: "Pick how you'd like to use F4TF. You can change plan any time." };
  }
  const standing = data.trainerStanding;
  if (standing?.deactivatedAt) {
    return {
      title: "Your trainer account has been deactivated",
      text: `We didn't receive payment, so on ${fmtDate(standing.deactivatedAt)} your account was deactivated and your clients were released. Choose a trainer plan to reactivate it.`,
    };
  }
  if (standing?.graceEndsAt) {
    return {
      title: "Pay now to keep your clients",
      text: `Your plan ended on ${fmtDate(standing.endedAt)}. Your clients can use the app until ${fmtDate(standing.graceEndsAt)}. If you haven't chosen a plan by then, your account will be deactivated and all your clients released.`,
      warning: true,
    };
  }
  if (subscription?.status === SUBSCRIPTION_STATUS.PAST_DUE) {
    return { title: "Your payment didn't go through", text: "Your last renewal failed. Choose a plan and add a card to carry on." };
  }
  if (!access.hasAccess && subscription?.trainerLeft) {
    return {
      title: "Choose a plan to carry on",
      text: "Your trainer's account has closed, so your discounted Pro has ended. Choose Basic or Pro to keep using the app — your programmes and history are all still here.",
    };
  }
  if (!access.hasAccess && isInPerson(subscription?.plan)) {
    return {
      title: "Your trainer has ended your sessions",
      text: "You're no longer an in-person client, so choose a plan to keep using the app — your programmes and history are all still here.",
    };
  }
  if (!access.hasAccess && isTrialPlan(subscription?.plan)) {
    return { title: "Your free trial has ended", text: "Choose a monthly plan to keep using the app — your programmes and history are all still here." };
  }
  if (!access.hasAccess) {
    return { title: "Your plan has ended", text: "Choose a plan to pick up where you left off — your programmes and history are all still here." };
  }
  if (trainer && !access.canCoach) {
    return { title: "Choose your trainer plan", text: "Trainer mode needs a trainer plan, priced by how many clients you train." };
  }
  return { title: "Change plan", text: "Upgrading starts your new plan straight away." };
}

// Choose (or renew / change) a plan. Sign-up sends people here with
// ?plan=<key>&from=signup — the plan they already picked, so it isn't asked
// again: a free trial starts straight away, a paid plan opens at its
// checkout (with a link to choose another). The app also sends people here
// whenever their trial or plan has ended (and PTs, when they've no trainer
// plan). ?for=trainer opens on the trainer plans. ?next= is where to go
// afterwards.
export default function SubscribeClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: sessionLoading, profile, signOut } = useAuth();
  const { data, error: loadError, act, reload } = useBilling();
  const [chosen, setChosen] = useState(searchParams.get("plan"));
  const [pickedAudience, setPickedAudience] = useState(
    searchParams.get("for") === AUDIENCES.TRAINER ? AUDIENCES.TRAINER : PLANS[searchParams.get("plan")]?.audience ?? null
  );
  // Straight from sign-up with a plan picked: don't show the picker again
  // unless they ask to change it.
  const fromSignup = searchParams.get("from") === "signup" && !!PLANS[searchParams.get("plan")];
  const [changingPlan, setChangingPlan] = useState(false);
  const autoStarted = useRef(false);
  const [useNewCard, setUseNewCard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Only paths within the app — "//host" or "https://…" would leave the site.
  const requestedNext = searchParams.get("next");
  const next = requestedNext && requestedNext.startsWith("/") && !requestedNext.startsWith("//") ? requestedNext : "/";
  // Opened from Plan & billing → back there; from anywhere else → programs.
  const back = next === "/billing" ? { href: "/billing", label: "Plan & billing" } : { href: "/", label: "Programs" };

  useEffect(() => {
    if (!sessionLoading && !user) router.replace(`/login?redirect=${encodeURIComponent("/subscribe")}`);
  }, [sessionLoading, user, router]);

  // The sign-up plan has reached here, so it's done its job.
  useEffect(() => {
    if (fromSignup) sessionStorage.removeItem(SIGNUP_PLAN_KEY);
  }, [fromSignup]);

  // They picked the free trial at sign-up: start it rather than asking
  // again, then carry on (a new trainer to Trainer mode). While that
  // happens — or if it's already running — just say so.
  const signupPlan = searchParams.get("plan");
  const autoTrial =
    fromSignup &&
    isTrialPlan(signupPlan) &&
    !changingPlan &&
    !!data &&
    !data.access.staff &&
    (data.access.hasAccess || !data.trialUsed);
  useEffect(() => {
    if (!autoTrial) return;
    const audience = PLANS[signupPlan].audience;
    const dest = audience === AUDIENCES.TRAINER && next === "/" ? "/trainer" : next;
    if (data.access.hasAccess) {
      router.replace(dest);
      return;
    }
    if (autoStarted.current) return;
    autoStarted.current = true;
    (async () => {
      try {
        await act("start_trial", { audience });
        router.replace(dest);
      } catch (err) {
        // Fall back to the normal page, showing why.
        setError(err.message || "Couldn't start your free trial — please try again.");
        setChangingPlan(true);
      }
    })();
  }, [autoTrial, signupPlan, data, act, router, next]);

  if (sessionLoading || !user) return null;

  if (data?.access.staff) {
    return (
      <>
        <AppHeader backHref="/" backLabel="Programs" />
        <main className={styles.main}>
          <h1 className={styles.title}>No plan needed</h1>
          <p className={styles.subtitle}>Admin accounts have full access without a plan.</p>
        </main>
      </>
    );
  }

  if (!data || autoTrial) {
    return (
      <main className={styles.main}>
        <p className={styles.subtitle}>{loadError || (autoTrial ? "Starting your free trial…" : "Loading plans…")}</p>
      </main>
    );
  }

  // PTs only ever choose trainer plans; members can pick either kind.
  const isTrainer = data.audience === AUDIENCES.TRAINER;
  const audience = isTrainer ? AUDIENCES.TRAINER : pickedAudience ?? AUDIENCES.MEMBER;
  const trialAvailable = !data.trialUsed && !data.access.hasAccess;
  const currentPaid = data.access.hasAccess && data.subscription?.status === SUBSCRIPTION_STATUS.ACTIVE ? data.subscription.plan : null;
  // Default: the trial if they can still have it, otherwise the first paid plan.
  const valid = (key) => PLANS[key]?.audience === audience && (!isTrialPlan(key) || trialAvailable);
  const selected = valid(chosen) ? chosen : trialAvailable ? TRIAL_PLAN[audience] : PLAN_ORDER[audience][1];
  const plan = PLANS[selected];
  const current = currentPaid ? PLANS[currentPaid] : null;
  const savedCard = data.subscription?.paymentMethod;
  // Sign-up already chose the plan: show just its checkout.
  const showPicker = !(fromSignup && selected === signupPlan) || changingPlan;
  const { title, text, warning } = showPicker
    ? headline(data)
    : { title: "Finish signing up", text: `You chose ${plan.name}. Add your card to start.` };
  const downgrade = !!current && current.audience === plan.audience && plan.pricePence < current.pricePence;
  // Becoming a trainer: a member choosing a trainer plan.
  const becomesTrainer = !isTrainer && plan.audience === AUDIENCES.TRAINER;
  // A PT with more clients than this plan allows must release some first.
  const overBy = data.clients && plan.clientLimit != null ? data.clients.used - plan.clientLimit : 0;
  // A new trainer heads to Trainer mode, unless they were going somewhere in particular.
  const after = plan.audience === AUDIENCES.TRAINER && next === "/" ? "/trainer" : next;

  const run = async (action, details) => {
    setBusy(true);
    setError("");
    try {
      await act(action, details);
      router.replace(after);
    } catch (err) {
      setError(err.message || "Something went wrong — please try again.");
      setBusy(false);
    }
  };

  const pick = (key) => {
    setChosen(key);
    setError("");
  };

  const trainerNote = becomesTrainer && (
    <p className={styles.checkoutText}>
      This makes your account a <strong>trainer account</strong>: you&apos;ll get Trainer mode to take on clients and build their programmes, and
      keep full use of the app yourself.
      {current && ` Your ${current.name} plan stops now — you won't be charged for it again.`}
    </p>
  );

  return (
    <>
      {data.access.hasAccess ? (
        <AppHeader backHref={back.href} backLabel={back.label} />
      ) : (
        <header className={styles.bareHeader}>
          <Logo className={styles.logo} />
          <button type="button" className={styles.signOut} onClick={signOut}>
            Sign out
          </button>
        </header>
      )}
      <main className={styles.main}>
        <h1 className={styles.title}>{title}</h1>
        <p className={warning ? `${styles.subtitle} ${styles.warning}` : styles.subtitle}>
          {text}
          {profile?.email && <span className={styles.account}> Signed in as {profile.email}.</span>}
        </p>

        {!showPicker && (
          <p>
            <button type="button" className={styles.linkButton} onClick={() => setChangingPlan(true)}>
              Choose a different plan
            </button>
          </p>
        )}

        {showPicker && !isTrainer && (
          <div className={styles.audienceRow}>
            <AudienceSwitch
              audience={audience}
              onChange={(a) => {
                setPickedAudience(a);
                setChosen(null);
                setError("");
              }}
            />
          </div>
        )}

        {showPicker && data.clients && (
          <p className={styles.clientCount}>
            You have {data.clients.used} in-person client{data.clients.used === 1 ? "" : "s"}. Pro members you train don&apos;t count
            towards a plan&apos;s limit.
          </p>
        )}

        {showPicker && (
          <PlanPicker audience={audience} selected={selected} onSelect={pick} trialAvailable={trialAvailable} current={currentPaid} />
        )}

        <section className={styles.checkout}>
          {isTrialPlan(selected) ? (
            <>
              <h2 className={styles.checkoutTitle}>Start your free trial</h2>
              <p className={styles.checkoutText}>
                {plan.audience === AUDIENCES.TRAINER
                  ? `${TRIAL_DAYS} days free with up to ${plan.clientLimit} in-person clients, no card needed. When it ends you'll choose a trainer plan to keep going.`
                  : `${TRIAL_DAYS} days free, no card needed. When it ends you'll choose Basic (${formatPrice(PLANS[PLAN_KEYS.BASIC].pricePence)}) or Pro (${formatPrice(PLANS[PLAN_KEYS.PRO].pricePence)}) a month to keep going.`}
              </p>
              {trainerNote}
              {error && <p className={styles.error}>{error}</p>}
              <button type="button" className={styles.primary} disabled={busy} onClick={() => run("start_trial", { audience: plan.audience })}>
                {busy ? "Starting…" : `Start ${TRIAL_DAYS}-day free trial`}
              </button>
            </>
          ) : currentPaid === selected ? (
            <p className={styles.checkoutText}>You&apos;re already on {plan.name}.</p>
          ) : overBy > 0 ? (
            <>
              <h2 className={styles.checkoutTitle}>
                {plan.name} is for up to {plan.clientLimit} in-person clients
              </h2>
              <p className={styles.checkoutText}>
                You have {data.clients.used}. Release {overBy} in-person client{overBy === 1 ? "" : "s"} to move to {plan.name}, or choose a
                bigger plan.
                Released clients keep their programmes and history.
              </p>
              <ReleaseClients onReleased={reload} />
            </>
          ) : downgrade ? (
            <>
              <h2 className={styles.checkoutTitle}>Move to {plan.name}</h2>
              <p className={styles.checkoutText}>
                You keep {current.name} until {fmtDate(data.subscription.currentPeriodEnd)}, then move to {plan.name} at {formatPrice(plan.pricePence)}{" "}
                a month.
                {plan.audience === AUDIENCES.TRAINER
                  ? ` You can have up to ${plan.clientLimit} in-person clients from now on.`
                  : ` ${plan.name} doesn't include a trainer, so your trainer and chat end then.`}
              </p>
              {error && <p className={styles.error}>{error}</p>}
              <button type="button" className={styles.primary} disabled={busy} onClick={() => run("subscribe", { plan: selected })}>
                {busy ? "Saving…" : `Move to ${plan.name} at renewal`}
              </button>
            </>
          ) : (
            <>
              <h2 className={styles.checkoutTitle}>
                {plan.name} — {formatPrice(plan.pricePence)} a month
              </h2>
              <p className={styles.checkoutText}>
                Charged today, then every month until you cancel. Cancel any time and you keep access to the end of the month you&apos;ve paid for.
              </p>
              {trainerNote}
              {error && <p className={styles.error}>{error}</p>}
              {savedCard && !useNewCard ? (
                <div className={styles.savedCard}>
                  <span>
                    Pay with {BRAND_LABELS[savedCard.brand] ?? "card"} •••• {savedCard.last4}
                  </span>
                  <button type="button" className={styles.primary} disabled={busy} onClick={() => run("subscribe", { plan: selected })}>
                    {busy ? "Processing…" : `Pay ${formatPrice(plan.pricePence)} & subscribe`}
                  </button>
                  <button type="button" className={styles.linkButton} onClick={() => setUseNewCard(true)}>
                    Use a different card
                  </button>
                </div>
              ) : (
                <CardForm
                  submitLabel={`Pay ${formatPrice(plan.pricePence)} & subscribe`}
                  busy={busy}
                  onSubmit={(paymentMethod) => run("subscribe", { plan: selected, paymentMethod })}
                  footnote="Renews monthly. Cancel any time from Plan & billing."
                />
              )}
            </>
          )}
        </section>

        {/* Only while they still have access — otherwise the app would just
            send them back here (Sign out, top right, is their way out). */}
        {data.access.hasAccess && (
          <div className={styles.footer}>
            <Link href="/" className={styles.notNow}>
              Not now — back to programs
            </Link>
            {back.href === "/billing" && (
              <Link href="/billing" className={styles.link}>
                Back to Plan & billing
              </Link>
            )}
          </div>
        )}
      </main>
    </>
  );
}
