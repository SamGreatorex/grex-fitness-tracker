import { ScanCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLES } from "./dynamo";
import { PLAN_KEYS, SUBSCRIPTION_STATUS } from "./billing";
import { ROLES } from "./profile";
import { appUrl } from "./invites";
import { refreshSubscription } from "./subscriptions";
import { sendUnassignedDigest } from "./trainerAlerts";

// The daily billing job (POST /api/cron/billing, called by the scheduled
// Lambda in aws/template.yml). Subscriptions are otherwise only rolled
// forward when someone uses the app — this makes sure people who don't sign
// in are still charged, emailed when a payment fails, and that a PT who
// hasn't paid is warned and, a month later, deactivated with their clients
// released. Each user goes through refreshSubscription, the same as a
// request, so the job and the app can't double-charge or double-email.
//
// Only rows with something due are picked up:
//   - a trial or paid month that has run out
//   - a PT in their grace month (warning to send, or the month is up)
//   - a PT whose plan has lapsed and who hasn't been looked at yet
//   - anyone whose plan has expired and who hasn't had the plan-expired
//     email yet — including plans that ran out before it existed
// Stops before `budgetMs` so the request doesn't time out; anything left
// is picked up the next day (or when they next use the app).
//
// Then emails every trainer who can take on clients the list of Pro members
// still waiting for a trainer, and how long they've waited (see
// sendUnassignedDigest) — nothing is sent when nobody's waiting.
export async function runBillingJob({ now = Date.now(), budgetMs = 25_000 } = {}) {
  const nowIso = new Date(now).toISOString();
  const started = Date.now();
  const summary = { checked: 0, updated: 0, failed: 0, finished: true, users: [] };
  await refreshAll(summary, now, nowIso, started, budgetMs);
  // After billing, so anyone who just lost their trainer is on the list.
  try {
    const { waiting, ...digest } = await sendUnassignedDigest({ now, appBase: appUrl() });
    summary.trainerDigest = digest;
    for (const w of waiting) {
      summary.users.push({ userId: w.userId, email: w.email, role: "user", plan: w.plan, events: [`waiting for a trainer since ${w.since.slice(0, 10)}`] });
    }
    console.info("Billing job trainer digest", JSON.stringify(digest));
  } catch (err) {
    summary.trainerDigest = { error: `${err.name}: ${err.message}` };
    console.error("Billing job: trainer digest failed", { error: err.name, message: err.message });
  }
  return summary;
}

// Refreshes every user with something due (see above), into `summary`.
async function refreshAll(summary, now, nowIso, started, budgetMs) {
  let ExclusiveStartKey;
  do {
    const page = await ddb.send(
      new ScanCommand({
        TableName: TABLES.users,
        FilterExpression:
          "(#sub.#status = :active AND #sub.currentPeriodEnd <= :now) OR " +
          "(#sub.#status = :trialing AND #sub.trialEndsAt <= :now) OR " +
          "(attribute_exists(trainerGrace) AND attribute_not_exists(deactivatedAt)) OR " +
          // Expired and not yet told (including plans that ran out before
          // the plan-expired email existed).
          "(#sub.#status IN (:pastDue, :expired) AND attribute_not_exists(#sub.expiryEmailedAt)) OR " +
          "(#sub.#plan = :inPerson AND attribute_not_exists(ptUserId) AND attribute_not_exists(#sub.expiryEmailedAt)) OR " +
          "(#role = :pt AND attribute_not_exists(trainerGrace) AND attribute_not_exists(deactivatedAt) AND " +
          "(attribute_not_exists(#sub) OR #sub.#status IN (:pastDue, :expired)))",
        ExpressionAttributeNames: { "#sub": "subscription", "#status": "status", "#role": "role", "#plan": "plan" },
        ExpressionAttributeValues: {
          ":now": nowIso,
          ":active": SUBSCRIPTION_STATUS.ACTIVE,
          ":trialing": SUBSCRIPTION_STATUS.TRIALING,
          ":pastDue": SUBSCRIPTION_STATUS.PAST_DUE,
          ":expired": SUBSCRIPTION_STATUS.EXPIRED,
          ":pt": ROLES.PT,
          ":inPerson": PLAN_KEYS.IN_PERSON,
        },
        ExclusiveStartKey,
      })
    );
    for (const user of page.Items ?? []) {
      if (Date.now() - started > budgetMs) {
        summary.finished = false;
        return;
      }
      summary.checked++;
      // One entry per user looked at, with what happened — logged here (the
      // app's logs) and returned for the Lambda to log in CloudWatch.
      const entry = { userId: user.userId, email: user.email ?? null, role: user.role ?? null, plan: user.subscription?.plan ?? null, events: [] };
      try {
        await refreshSubscription(user, now, { appBase: appUrl(), checkTrainer: false, events: entry.events });
        // Lines that only report where things stand don't count as changes.
        const info = (line) => line.startsWith("in grace month") || line.includes("no clients, so no grace month");
        if (entry.events.some((line) => !info(line))) summary.updated++;
        if (!entry.events.length) entry.events.push("nothing due");
      } catch (err) {
        summary.failed++;
        entry.events.push(`ERROR ${err.name}: ${err.message}`);
        console.error("Billing job: user failed", { userId: user.userId, error: err.name, message: err.message });
      }
      console.info("Billing job user", JSON.stringify(entry));
      summary.users.push(entry);
    }
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
}
