import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLES } from "./dynamo";
import { AUDIENCES, PLANS, accessFor, isOwnBuild } from "./billing";
import { listProgramsForOwner } from "./programs";
import { PLAN_LIMIT_REASON } from "./programLead";

// Whether `before` → `after` moved them onto a different plan.
export function planChanged(before, after) {
  return !!after?.subscription && before?.subscription?.plan !== after.subscription.plan;
}

// Someone who's just moved onto a member plan with a programme limit (Basic —
// e.g. Pro ran out and they chose Basic, or a scheduled downgrade to Basic
// took effect) and has built more programmes than it allows: every
// programme they built becomes read only, so they choose which ones to keep
// using by making them editable again, up to the limit (POST
// /api/programs/[programId]/unlock). They keep viewing the rest and the
// workouts logged against them. Under the limit, nothing changes.
// Best effort: the plan change has already been saved, so a failure is
// logged rather than thrown. Returns how many were made read only.
// Moving back onto an unlimited plan (Pro) instead makes the programmes
// that were locked for the limit editable again (see unlockOverLimit).
export async function enforceProgrammeLimit(user, now = Date.now(), events = null) {
  const plan = PLANS[user?.subscription?.plan];
  if (!plan || plan.audience !== AUDIENCES.MEMBER) return 0;
  if (plan.programmeLimit == null) {
    await unlockOverLimit(user, now, events);
    return 0;
  }
  const limit = accessFor(user, now).programmeLimit ?? plan.programmeLimit;
  try {
    const own = (await listProgramsForOwner(user.userId)).filter((p) => isOwnBuild(p, user.userId));
    if (own.length <= limit) return 0;
    const nowIso = new Date(now).toISOString();
    await Promise.all(
      own.map((program) =>
        ddb
          .send(
            new UpdateCommand({
              TableName: TABLES.programs,
              Key: { programId: program.programId },
              UpdateExpression: "SET readOnly = :true, readOnlyAt = :now, readOnlyReason = :reason, updatedAt = :now",
              ConditionExpression: "attribute_exists(programId)",
              ExpressionAttributeValues: { ":true": true, ":now": nowIso, ":reason": PLAN_LIMIT_REASON },
            })
          )
          .catch((err) => {
            if (err.name !== "ConditionalCheckFailedException") throw err; // deleted meanwhile — fine
          })
      )
    );
    events?.push(`built ${own.length} programmes, over ${plan.name}'s limit of ${limit} — all made read only to choose from`);
    console.log("Programmes over plan limit made read only", { userId: user.userId, plan: plan.key, limit, count: own.length });
    return own.length;
  } catch (err) {
    console.error("Making programmes over the plan limit read only failed", { userId: user.userId, error: err.name, message: err.message });
    return 0;
  }
}

// Back on an unlimited plan: every programme that was made read only for
// the limit is editable again. Best effort, like enforceProgrammeLimit.
async function unlockOverLimit(user, now, events) {
  try {
    const locked = (await listProgramsForOwner(user.userId)).filter((p) => p.readOnly && p.readOnlyReason === PLAN_LIMIT_REASON);
    if (!locked.length) return;
    const nowIso = new Date(now).toISOString();
    await Promise.all(
      locked.map((program) =>
        ddb
          .send(
            new UpdateCommand({
              TableName: TABLES.programs,
              Key: { programId: program.programId },
              UpdateExpression: "SET updatedAt = :now REMOVE readOnly, readOnlyAt, readOnlyReason",
              ConditionExpression: "readOnlyReason = :reason",
              ExpressionAttributeValues: { ":now": nowIso, ":reason": PLAN_LIMIT_REASON },
            })
          )
          .catch((err) => {
            if (err.name !== "ConditionalCheckFailedException") throw err; // made editable or deleted meanwhile — fine
          })
      )
    );
    events?.push(`${locked.length} programmes made editable again (unlimited plan)`);
    console.log("Programmes locked for the plan limit made editable again", { userId: user.userId, count: locked.length });
  } catch (err) {
    console.error("Making programmes editable again failed", { userId: user.userId, error: err.name, message: err.message });
  }
}
