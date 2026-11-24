import { describe, expect, it } from "vitest";
import { PLAN_KEYS, accessFor, formatPrice, isBillingExempt, isOwnBuild, isTrialPlan, mayHaveTrainer, currentPlanKey } from "../../src/lib/billing";

// Test plan section 3 (what each plan allows) and 3.18 (admins don't pay;
// PTs pay for a trainer plan).

const NOW = Date.parse("2026-06-15T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const future = new Date(NOW + 10 * DAY).toISOString();
const past = new Date(NOW - DAY).toISOString();

const active = (plan, extra = {}) => ({
  role: "basic",
  subscription: { plan, status: "active", currentPeriodStart: past, currentPeriodEnd: future },
  ...extra,
});

describe("accessFor", () => {
  it("gives admins full access without a plan, and no client limit", () => {
    const access = accessFor({ role: "admin" }, NOW);
    expect(access).toMatchObject({
      staff: true,
      hasAccess: true,
      needsPlan: false,
      programmeLimit: null,
      canUseTrainer: true,
      canCoach: true,
      clientLimit: null,
    });
  });

  it("asks a PT with no plan to choose one", () => {
    expect(accessFor({ role: "pt" }, NOW)).toMatchObject({ staff: false, hasAccess: false, needsPlan: true, canCoach: false, clientLimit: 0 });
  });

  it("asks a user with no subscription to choose a plan", () => {
    expect(accessFor({ role: "basic" }, NOW)).toMatchObject({ hasAccess: false, needsPlan: true, programmeLimit: 0 });
  });

  it("allows 5 programmes and no trainer on the free trial", () => {
    const user = {
      role: "basic",
      subscription: { plan: PLAN_KEYS.TRIAL, status: "trialing", trialEndsAt: new Date(NOW + 3.5 * DAY).toISOString() },
    };
    expect(accessFor(user, NOW)).toMatchObject({
      hasAccess: true,
      plan: "trial",
      programmeLimit: 5,
      canUseTrainer: false,
      canBuyPack: false,
      trialDaysLeft: 4,
    });
  });

  it("adds bought programme packs to the Basic limit", () => {
    expect(accessFor(active("basic", { extraProgrammeSlots: 5 }), NOW)).toMatchObject({
      hasAccess: true,
      programmeLimit: 10,
      canUseTrainer: false,
      canBuyPack: true,
    });
  });

  it("gives Pro unlimited programmes and a trainer", () => {
    expect(accessFor(active("pro", { extraProgrammeSlots: 5 }), NOW)).toMatchObject({
      hasAccess: true,
      programmeLimit: null,
      canUseTrainer: true,
      canBuyPack: false,
    });
  });

  it("blocks access once the paid month has run out", () => {
    const user = active("basic");
    user.subscription.currentPeriodEnd = past;
    expect(accessFor(user, NOW).hasAccess).toBe(false);
  });

  it("blocks access when a renewal failed or the plan expired", () => {
    for (const status of ["past_due", "expired"]) {
      const user = active("pro");
      user.subscription.status = status;
      expect(accessFor(user, NOW)).toMatchObject({ hasAccess: false, canUseTrainer: false });
    }
  });
});

describe("trainer plans", () => {
  it("lets a PT coach up to their tier's client limit", () => {
    const limits = { pt_starter: 10, pt_growth: 25, pt_coach: 50, pt_studio: 100 };
    for (const [plan, clientLimit] of Object.entries(limits)) {
      expect(accessFor(active(plan, { role: "pt" }), NOW)).toMatchObject({
        hasAccess: true,
        canCoach: true,
        clientLimit,
        programmeLimit: null,
        canUseTrainer: true,
        canBuyPack: false,
      });
    }
  });

  it("gives the trainer trial 10 clients", () => {
    const user = { role: "pt", subscription: { plan: "pt_trial", status: "trialing", trialEndsAt: future } };
    expect(accessFor(user, NOW)).toMatchObject({ hasAccess: true, canCoach: true, clientLimit: 10 });
  });

  it("uses the smaller limit while a move to a smaller tier is scheduled", () => {
    const user = active("pt_coach", { role: "pt" });
    user.subscription.pendingPlan = "pt_growth";
    expect(accessFor(user, NOW).clientLimit).toBe(25);
  });

  it("stops coaching when the plan ends, or for a PT on a member plan", () => {
    const ended = { role: "pt", subscription: { plan: "pt_starter", status: "expired", currentPeriodEnd: past } };
    expect(accessFor(ended, NOW).canCoach).toBe(false);
    expect(accessFor(active("pro", { role: "pt" }), NOW)).toMatchObject({ hasAccess: true, canCoach: false, clientLimit: 0 });
  });

  it("doesn't let members coach", () => {
    expect(accessFor(active("pro"), NOW)).toMatchObject({ canCoach: false, clientLimit: 0 });
  });
});

describe("in-person clients", () => {
  const inPerson = (extra = {}) => ({
    role: "client",
    ptUserId: "pt1",
    subscription: { plan: "in_person", status: "active", startedAt: past },
    ...extra,
  });

  it("have free access, a PT and chat, and can't build programmes", () => {
    expect(accessFor(inPerson(), NOW)).toMatchObject({
      hasAccess: true,
      needsPlan: false,
      plan: "in_person",
      programmeLimit: 0,
      canUseTrainer: true,
      canChat: true,
      canBuyPack: false,
      canCoach: false,
      endsAt: null,
    });
  });

  it("lose access once their PT releases them", () => {
    const released = inPerson();
    delete released.ptUserId;
    expect(accessFor(released, NOW)).toMatchObject({ hasAccess: false, canUseTrainer: false, canChat: false });
  });

  it("isn't a trial", () => {
    expect(isTrialPlan("in_person")).toBe(false);
    expect(isTrialPlan("trial")).toBe(true);
    expect(isTrialPlan("pt_trial")).toBe(true);
  });

  it("leaves chat on for Pro members and PTs", () => {
    expect(accessFor(active("pro"), NOW).canChat).toBe(true);
    expect(accessFor(active("pt_starter", { role: "pt" }), NOW).canChat).toBe(true);
    expect(accessFor(active("basic"), NOW).canChat).toBe(false);
  });
});

describe("isBillingExempt", () => {
  it("is true only for admins", () => {
    expect(isBillingExempt({ role: "admin" })).toBe(true);
    expect(isBillingExempt({ role: "pt" })).toBe(false);
    expect(isBillingExempt({ role: "basic" })).toBe(false);
    expect(isBillingExempt(null)).toBe(false);
  });
});

describe("isOwnBuild", () => {
  it("counts only programmes the user built for themselves", () => {
    expect(isOwnBuild({ ownerUserId: "u1", createdBy: "u1" }, "u1")).toBe(true);
    expect(isOwnBuild({ ownerUserId: "u1", createdBy: "pt1" }, "u1")).toBe(false);
    expect(isOwnBuild({ ownerUserId: "u1", createdBy: "u1", isTemplate: true }, "u1")).toBe(false);
  });
});

describe("formatPrice", () => {
  it("formats pence as pounds", () => {
    expect(formatPrice(299)).toBe("£2.99");
    expect(formatPrice(2000)).toBe("£20.00");
  });
});

describe("mayHaveTrainer", () => {
  // A paid month that's run out, waiting for the member's next visit to renew.
  const dueToRenew = (plan, sub = {}) => ({
    role: "basic",
    subscription: { plan, status: "active", currentPeriodStart: past, currentPeriodEnd: past, ...sub },
  });

  it("allows Pro members, live or due to renew", () => {
    expect(mayHaveTrainer(active("pro"), NOW)).toBe(true);
    expect(mayHaveTrainer(dueToRenew("pro"), NOW)).toBe(true);
  });

  it("refuses a Pro month that's cancelled, or renewing onto Basic", () => {
    expect(mayHaveTrainer(dueToRenew("pro", { cancelAtPeriodEnd: true }), NOW)).toBe(false);
    expect(mayHaveTrainer(dueToRenew("pro", { pendingPlan: "basic" }), NOW)).toBe(false);
  });

  it("refuses Basic, failed payments, and no plan", () => {
    expect(mayHaveTrainer(active("basic"), NOW)).toBe(false);
    expect(mayHaveTrainer(dueToRenew("pro", { status: "past_due" }), NOW)).toBe(false);
    expect(mayHaveTrainer({ role: "basic" }, NOW)).toBe(false);
  });

  it("refuses a released in-person client", () => {
    expect(mayHaveTrainer({ role: "client", subscription: { plan: "in_person", status: "active" } }, NOW)).toBe(false);
  });
});

describe("currentPlanKey", () => {
  const withSwitch = (end, extra = {}) => ({
    plan: "pro",
    pendingPlan: "basic",
    status: "active",
    currentPeriodStart: past,
    currentPeriodEnd: end,
    ...extra,
  });

  it("is the booked plan once the paid month has run out", () => {
    expect(currentPlanKey(withSwitch(past), NOW)).toBe("basic");
  });

  it("is still the old plan until then", () => {
    expect(currentPlanKey(withSwitch(future), NOW)).toBe("pro");
  });

  it("ignores a booked change on a plan that didn't renew", () => {
    expect(currentPlanKey(withSwitch(past, { status: "past_due" }), NOW)).toBe("pro");
  });

  it("is the plan itself when nothing is booked, and null with no plan", () => {
    expect(currentPlanKey({ plan: "pro", status: "active", currentPeriodEnd: past }, NOW)).toBe("pro");
    expect(currentPlanKey(undefined, NOW)).toBe(null);
  });
});
