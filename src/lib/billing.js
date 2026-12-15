// Shared by the client and the API routes — no server-only imports here.
//
// Plans and what each one allows. Payments are simulated for now (see
// src/lib/payments.js); Stripe will replace that later, so prices live here
// in pence and plan keys are what a Stripe price would map to.

import { ROLES } from "./profile";

export const CURRENCY = "GBP";

// Free trial length — set NEXT_PUBLIC_TRIAL_DAYS to change it (NEXT_PUBLIC_
// so Amplify passes it to the build; see amplify.yml).
export const TRIAL_DAYS = (() => {
  const n = Number(process.env.NEXT_PUBLIC_TRIAL_DAYS);
  return Number.isInteger(n) && n > 0 && n <= 365 ? n : 12;
})();

export const PLAN_KEYS = {
  TRIAL: "trial",
  BASIC: "basic",
  PRO: "pro",
  // Personal trainer plans: priced by how many clients they may have.
  PT_TRIAL: "pt_trial",
  PT_STARTER: "pt_starter",
  PT_GROWTH: "pt_growth",
  PT_COACH: "pt_coach",
  PT_STUDIO: "pt_studio",
  // An in-person client, invited by their PT, who pays for them.
  IN_PERSON: "in_person",
  // An in-person client who's upgraded themselves: everything Pro has, at
  // Basic's price, while they stay with the PT who invited them.
  CLIENT_PRO: "client_pro",
};

// Who a plan is for. Choosing a trainer plan makes the account a PT.
// Client plans come from a PT's invite (in_person); the only one chosen is
// the upgrade from it (client_pro).
export const AUDIENCES = { MEMBER: "member", TRAINER: "trainer", CLIENT: "client" };

// `clients`: the plan's client limit — in-person clients only; Pro members a
// PT takes on don't count (see countsTowardClientLimit).
const trainerFeatures = (clients) => [
  `Up to ${clients} in-person clients`,
  "Take on any number of Pro members",
  "Build programmes and templates for your clients",
  "Track their progress and chat with them",
  "Full use of the app yourself",
];

// Basic's monthly price — also what an in-person client pays to upgrade
// to Pro with their trainer (client_pro).
const BASIC_PRICE_PENCE = 299;

// Prices include VAT. `clientLimit`: how many clients a PT may have (trainer
// plans only). `trainer`: may have a PT; trainer plans set it too, as PTs
// get everything Pro has. `chat`: may chat with their PT (with `trainer`).
export const PLANS = {
  [PLAN_KEYS.TRIAL]: {
    key: PLAN_KEYS.TRIAL,
    audience: AUDIENCES.MEMBER,
    name: "Free trial",
    pricePence: 0,
    interval: null,
    programmeLimit: 5,
    trainer: false,
    features: [`Full access for ${TRIAL_DAYS} days`, "Build up to 5 programmes", "No card needed"],
  },
  [PLAN_KEYS.BASIC]: {
    key: PLAN_KEYS.BASIC,
    audience: AUDIENCES.MEMBER,
    name: "Basic",
    pricePence: BASIC_PRICE_PENCE,
    interval: "month",
    programmeLimit: 5,
    trainer: false,
    features: ["Full access to the app", "Build up to 5 programmes", "Add 5 more programmes any time for £20"],
  },
  [PLAN_KEYS.PRO]: {
    key: PLAN_KEYS.PRO,
    audience: AUDIENCES.MEMBER,
    name: "Pro",
    pricePence: 1099,
    interval: "month",
    programmeLimit: null, // unlimited
    trainer: true,
    chat: true,
    features: ["Full access to the app", "Unlimited programmes", "Your own personal trainer", "Chat with your trainer"],
  },
  [PLAN_KEYS.PT_TRIAL]: {
    key: PLAN_KEYS.PT_TRIAL,
    audience: AUDIENCES.TRAINER,
    name: "Trainer free trial",
    pricePence: 0,
    interval: null,
    programmeLimit: null,
    trainer: true,
    chat: true,
    clientLimit: 10,
    features: [`Everything in Starter for ${TRIAL_DAYS} days`, "Up to 10 in-person clients", "No card needed"],
  },
  [PLAN_KEYS.PT_STARTER]: {
    key: PLAN_KEYS.PT_STARTER,
    audience: AUDIENCES.TRAINER,
    name: "Starter",
    pricePence: 1000,
    interval: "month",
    programmeLimit: null,
    trainer: true,
    chat: true,
    clientLimit: 10,
    features: trainerFeatures(10),
  },
  [PLAN_KEYS.PT_GROWTH]: {
    key: PLAN_KEYS.PT_GROWTH,
    audience: AUDIENCES.TRAINER,
    name: "Growth",
    pricePence: 1900,
    interval: "month",
    programmeLimit: null,
    trainer: true,
    chat: true,
    clientLimit: 25,
    features: trainerFeatures(25),
  },
  [PLAN_KEYS.PT_COACH]: {
    key: PLAN_KEYS.PT_COACH,
    audience: AUDIENCES.TRAINER,
    name: "Coach",
    pricePence: 3500,
    interval: "month",
    programmeLimit: null,
    trainer: true,
    chat: true,
    clientLimit: 50,
    features: trainerFeatures(50),
  },
  [PLAN_KEYS.PT_STUDIO]: {
    key: PLAN_KEYS.PT_STUDIO,
    audience: AUDIENCES.TRAINER,
    name: "Studio",
    pricePence: 5900,
    interval: "month",
    programmeLimit: null,
    trainer: true,
    chat: true,
    clientLimit: 100,
    features: trainerFeatures(100),
  },
  // Free to the client: lasts while they're linked to the PT who invited
  // them (see accessFor). They run the programmes their PT builds.
  [PLAN_KEYS.IN_PERSON]: {
    key: PLAN_KEYS.IN_PERSON,
    audience: AUDIENCES.CLIENT,
    name: "In-person client",
    pricePence: 0,
    interval: null,
    programmeLimit: 0,
    trainer: true,
    chat: true,
    features: ["Paid for by your trainer", "Run the programmes your trainer builds for you", "Chat with your trainer", "Track your progress"],
  },
  // Only for in-person clients (see canUpgradeAsClient). Live while they're
  // with their PT; cancelling, or a failed renewal, puts them back on
  // in_person (see refreshSubscription). If their PT releases them they move
  // to Basic for the rest of the paid month (see releaseClient). If their
  // PT's account is deactivated (unpaid) they keep it, without a trainer,
  // until the paid month ends (subscription.trainerLeft) — then they choose
  // Basic or Pro at the full price.
  [PLAN_KEYS.CLIENT_PRO]: {
    key: PLAN_KEYS.CLIENT_PRO,
    audience: AUDIENCES.CLIENT,
    name: "Pro with your trainer",
    pricePence: BASIC_PRICE_PENCE,
    interval: "month",
    programmeLimit: null,
    trainer: true,
    chat: true,
    features: ["Everything in Pro at the Basic price", "Stay with your trainer", "Build unlimited programmes of your own", "Chat with your trainer"],
  },
};

// Each audience's plans, in the order they're offered (trial first).
export const PLAN_ORDER = {
  [AUDIENCES.MEMBER]: [PLAN_KEYS.TRIAL, PLAN_KEYS.BASIC, PLAN_KEYS.PRO],
  [AUDIENCES.TRAINER]: [PLAN_KEYS.PT_TRIAL, PLAN_KEYS.PT_STARTER, PLAN_KEYS.PT_GROWTH, PLAN_KEYS.PT_COACH, PLAN_KEYS.PT_STUDIO],
};

export const TRIAL_PLAN = { [AUDIENCES.MEMBER]: PLAN_KEYS.TRIAL, [AUDIENCES.TRAINER]: PLAN_KEYS.PT_TRIAL };

export const isTrainerPlan = (key) => PLANS[key]?.audience === AUDIENCES.TRAINER;
export const isTrialPlan = (key) => Object.values(TRIAL_PLAN).includes(key);
export const isInPerson = (key) => key === PLAN_KEYS.IN_PERSON;
export const isClientPro = (key) => key === PLAN_KEYS.CLIENT_PRO;
// Either client plan: someone a PT invited, who stays tied to that PT.
export const isTrainerClientPlan = (key) => PLANS[key]?.audience === AUDIENCES.CLIENT;

// Whether a client takes up one of their PT's client places: in-person
// clients (free, or upgraded to Pro with their trainer) do; Pro members a
// PT has taken on don't — they pay for their own plan.
export function countsTowardClientLimit(user) {
  return isTrainerClientPlan(user?.subscription?.plan);
}

// Whether `user` may take the discounted Pro upgrade: an in-person client
// still with their PT.
export function canUpgradeAsClient(user, now = Date.now()) {
  return isInPerson(user?.subscription?.plan) && accessFor(user, now).hasAccess;
}

// Which plans `user` chooses from: PTs only ever have trainer plans.
export function audienceFor(user) {
  return user?.role === ROLES.PT ? AUDIENCES.TRAINER : AUDIENCES.MEMBER;
}

// When a PT's plan ends unpaid (a failed renewal, a cancellation running
// out, or a trial ending) while they have clients, their clients keep the
// app — and the PT keeps full use, Trainer mode included, though they
// can't add clients — for this many months. If the PT still hasn't paid by then, their
// account is deactivated and every client released (see
// enforceTrainerPayment in subscriptions.js). Stored on the PT's row:
//   trainerGrace  { endedAt, endsAt, startedAt, warnedAt? }
//   deactivatedAt — cleared (with trainerGrace) when they pay again
export const TRAINER_GRACE_MONTHS = 1;

// One-off top-up for Basic: 5 more programmes.
export const PROGRAMME_PACK = { pricePence: 2000, programmes: 5, name: "5 extra programmes" };

export const SUBSCRIPTION_STATUS = {
  TRIALING: "trialing",
  ACTIVE: "active",
  PAST_DUE: "past_due", // a renewal payment failed — update the card to continue
  EXPIRED: "expired", // trial over, or cancelled and the paid month ran out
};

export function formatPrice(pence) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: CURRENCY }).format(pence / 100);
}

// Admins run the service — billing doesn't apply to them. (PTs pay for a
// trainer plan.)
export function isBillingExempt(user) {
  return user?.role === ROLES.ADMIN;
}

const DAY_MS = 24 * 60 * 60 * 1000;

// What `user` (a users-table row) may do right now:
//   hasAccess      — may use the app (otherwise: choose or renew a plan)
//   needsPlan      — has never chosen one
//   plan / status  — their subscription's plan key and status
//   programmeLimit — how many programmes they may build themselves (null = unlimited)
//   canUseTrainer  — may have a PT (Pro, in-person clients, and PTs)
//   canChat        — may chat with their PT (Pro, in-person clients, and PTs)
//   canBuyPack     — may buy the 5-programme top-up (Basic)
//   canCoach       — may use Trainer mode: a PT on a live trainer plan (or an admin)
//   clientLimit    — how many clients they may have (null = unlimited; 0 = none).
//                    During a scheduled move to a smaller tier, the smaller limit.
//   trialDaysLeft, endsAt — for display
// The server also rolls subscriptions forward (renewals, expiry) before
// this is checked — see refreshSubscription in src/lib/subscriptions.js.
export function accessFor(user, now = Date.now()) {
  if (isBillingExempt(user)) {
    return {
      staff: true,
      hasAccess: true,
      needsPlan: false,
      plan: null,
      status: null,
      programmeLimit: null,
      canUseTrainer: true,
      canChat: true,
      canBuyPack: false,
      canCoach: true,
      clientLimit: null,
    };
  }
  const sub = user?.subscription;
  if (!sub) {
    return {
      staff: false,
      hasAccess: false,
      needsPlan: true,
      plan: null,
      status: null,
      programmeLimit: 0,
      canUseTrainer: false,
      canChat: false,
      canBuyPack: false,
      canCoach: false,
      clientLimit: 0,
    };
  }
  const plan = PLANS[sub.plan] ?? PLANS[PLAN_KEYS.BASIC];
  const inPerson = isInPerson(plan.key);
  const endsAt = inPerson ? null : sub.status === SUBSCRIPTION_STATUS.TRIALING ? sub.trialEndsAt : sub.currentPeriodEnd;
  // An in-person client's plan has no end date: it lasts while their PT has them.
  const paid = inPerson
    ? sub.status === SUBSCRIPTION_STATUS.ACTIVE && !!user.ptUserId
    : (sub.status === SUBSCRIPTION_STATUS.TRIALING || sub.status === SUBSCRIPTION_STATUS.ACTIVE) &&
      !!endsAt &&
      new Date(endsAt).getTime() > now &&
      // The client upgrade only counts while they're with their PT — or, if
      // their PT's account was deactivated, for the rest of the paid month.
      (!isClientPro(plan.key) || !!user.ptUserId || !!sub.trainerLeft);
  const extra = plan.key === PLAN_KEYS.BASIC ? user.extraProgrammeSlots ?? 0 : 0;
  const coaching = plan.audience === AUDIENCES.TRAINER;
  // A PT whose plan ended unpaid keeps full use (Trainer mode included) for
  // the grace month — see TRAINER_GRACE_MONTHS.
  const inGrace =
    !paid &&
    coaching &&
    user.role === ROLES.PT &&
    !!user.trainerGrace &&
    !user.deactivatedAt &&
    new Date(user.trainerGrace.endsAt).getTime() > now;
  const live = paid || inGrace;
  const pending = PLANS[sub.pendingPlan];
  const clientLimit = coaching ? Math.min(plan.clientLimit, pending?.clientLimit ?? Infinity) : 0;
  // A client plan's trainer features are for their own PT only — no other
  // PT can take them on while they finish an upgrade without one.
  const trainer = plan.trainer && (plan.audience !== AUDIENCES.CLIENT || !!user.ptUserId);
  return {
    staff: false,
    hasAccess: live,
    needsPlan: false,
    plan: plan.key,
    status: sub.status,
    programmeLimit: plan.programmeLimit == null ? null : plan.programmeLimit + extra,
    canUseTrainer: live && trainer,
    canChat: live && trainer && plan.chat === true,
    canBuyPack: live && plan.key === PLAN_KEYS.BASIC,
    canCoach: live && coaching && user.role === ROLES.PT,
    clientLimit,
    // In the grace month: `paid` false, and when it ends.
    paid,
    inGrace,
    graceEndsAt: inGrace ? user.trainerGrace.endsAt : null,
    endsAt: endsAt ?? null,
    trialDaysLeft:
      sub.status === SUBSCRIPTION_STATUS.TRIALING && endsAt ? Math.max(0, Math.ceil((new Date(endsAt).getTime() - now) / DAY_MS)) : null,
  };
}

// The plan a subscription is really on: once a paid month with a plan
// change booked (pendingPlan) has run out, they've moved to the new plan —
// even though the switch is only written (and charged) on their next visit.
export function currentPlanKey(sub, now = Date.now()) {
  if (!sub) return null;
  const switched =
    !!sub.pendingPlan &&
    sub.status === SUBSCRIPTION_STATUS.ACTIVE &&
    !!sub.currentPeriodEnd &&
    new Date(sub.currentPeriodEnd).getTime() <= now;
  return switched ? sub.pendingPlan : sub.plan;
}

// Whether someone else (an admin, or a PT taking them on) may give `user` a
// PT. As canUseTrainer, but a paid month that's run out and is due to renew
// (renewals happen on the member's next visit) still counts, as long as it
// renews onto a plan with a trainer. If the renewal then fails, the PT is
// released (see refreshSubscription).
export function mayHaveTrainer(user, now = Date.now()) {
  if (accessFor(user, now).canUseTrainer) return true;
  const sub = user?.subscription;
  if (!sub || sub.status !== SUBSCRIPTION_STATUS.ACTIVE || sub.cancelAtPeriodEnd || isInPerson(sub.plan)) return false;
  return !!PLANS[sub.pendingPlan ?? sub.plan]?.trainer;
}

// Programmes a user built for themselves (or adopted after their trainer
// released them) — the ones their plan's limit counts. Programmes a trainer
// builds for them don't, and nor do read-only ones (see programLead.js).
export function isOwnBuild(program, userId) {
  return (
    !program.isTemplate &&
    !program.readOnly &&
    program.ownerUserId === userId &&
    (program.createdBy === userId || !!program.adoptedAt)
  );
}
