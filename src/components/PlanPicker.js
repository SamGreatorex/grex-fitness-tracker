"use client";

import { AUDIENCES, PLANS, PLAN_KEYS, PLAN_ORDER, TRIAL_DAYS, formatPrice, isTrialPlan } from "../lib/billing";
import styles from "./PlanPicker.module.css";

// One audience's plans (members: trial, Basic, Pro; trainers: trial and the
// four client tiers), as selectable cards. `trialAvailable` false greys
// out the free trial (it can only be taken once); `current` marks the plan
// they're on; `compact` trims the feature lists (sign-up).
export default function PlanPicker({
  selected,
  onSelect,
  audience = AUDIENCES.MEMBER,
  trialAvailable = true,
  current,
  compact = false,
  name = "plan",
}) {
  const trainer = audience === AUDIENCES.TRAINER;
  return (
    <div
      className={`${styles.plans} ${compact ? styles.compact : ""} ${trainer ? styles.trainerPlans : ""}`}
      role="radiogroup"
      aria-label={trainer ? "Choose a trainer plan" : "Choose a plan"}
    >
      {PLAN_ORDER[audience].map((key) => {
        const plan = PLANS[key];
        const disabled = isTrialPlan(key) && !trialAvailable;
        const isSelected = selected === key;
        return (
          <label
            key={key}
            className={`${styles.plan} ${isSelected ? styles.selected : ""} ${disabled ? styles.disabled : ""}`}
          >
            <input
              type="radio"
              name={name}
              value={key}
              checked={isSelected}
              disabled={disabled}
              onChange={() => onSelect(key)}
              className={styles.radio}
            />
            <span className={styles.head}>
              <span className={styles.name}>
                {plan.name}
                {key === PLAN_KEYS.PRO && <span className={styles.badge}>Personal trainer</span>}
                {trainer && !isTrialPlan(key) && <span className={styles.clientsBadge}>{plan.clientLimit} in-person clients</span>}
                {current === key && <span className={styles.currentBadge}>Current</span>}
              </span>
              <span className={styles.price}>
                {plan.pricePence === 0 ? (
                  <>Free <span className={styles.per}>for {TRIAL_DAYS} days</span></>
                ) : (
                  <>
                    {formatPrice(plan.pricePence)} <span className={styles.per}>/ month</span>
                  </>
                )}
              </span>
            </span>
            {disabled ? (
              <span className={styles.note}>You&apos;ve already used your free trial.</span>
            ) : (
              <ul className={styles.features}>
                {(compact ? plan.features.slice(0, 2) : plan.features).map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            )}
          </label>
        );
      })}
    </div>
  );
}

// "I'm a member" / "I'm a personal trainer" — which set of plans to show.
export function AudienceSwitch({ audience, onChange }) {
  return (
    <div className={styles.audience} role="radiogroup" aria-label="Who is this account for?">
      {[
        [AUDIENCES.MEMBER, "I'm training"],
        [AUDIENCES.TRAINER, "I'm a personal trainer"],
      ].map(([key, label]) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={audience === key}
          className={`${styles.audienceOption} ${audience === key ? styles.audienceSelected : ""}`}
          onClick={() => onChange(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
