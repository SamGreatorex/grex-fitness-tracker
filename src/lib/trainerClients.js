import { NextResponse } from "next/server";
import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLES } from "./dynamo";
import { accessFor, formatPrice, PLANS, PLAN_KEYS } from "./billing";
import { ROLES } from "./profile";

// How many of a PT's clients take up a place under their plan's client
// limit (users whose ptUserId is them, from PtIndex): in-person clients
// only — Pro members they've taken on don't count (see
// countsTowardClientLimit in billing.js).
export async function countClientsOf(ptUserId) {
  let count = 0;
  let ExclusiveStartKey;
  do {
    const page = await ddb.send(
      new QueryCommand({
        TableName: TABLES.users,
        IndexName: "PtIndex",
        KeyConditionExpression: "ptUserId = :pt",
        FilterExpression: "#sub.#plan IN (:inPerson, :clientPro)",
        ExpressionAttributeNames: { "#sub": "subscription", "#plan": "plan" },
        ExpressionAttributeValues: { ":pt": ptUserId, ":inPerson": PLAN_KEYS.IN_PERSON, ":clientPro": PLAN_KEYS.CLIENT_PRO },
        Select: "COUNT",
        ExclusiveStartKey,
      })
    );
    count += page.Count ?? 0;
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return count;
}

// Everyone linked to a PT — in-person clients and Pro members alike.
export async function countLinkedClientsOf(ptUserId) {
  let count = 0;
  let ExclusiveStartKey;
  do {
    const page = await ddb.send(
      new QueryCommand({
        TableName: TABLES.users,
        IndexName: "PtIndex",
        KeyConditionExpression: "ptUserId = :pt",
        ExpressionAttributeValues: { ":pt": ptUserId },
        Select: "COUNT",
        ExclusiveStartKey,
      })
    );
    count += page.Count ?? 0;
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return count;
}

// { limit, used } for a PT (limit null = unlimited, e.g. admins).
// `linked` also counts the Pro members they train (who don't use a place) —
// any linked client means a lapsed plan gets the grace month before they're
// released (see enforceTrainerPayment).
export async function clientAllowance(trainer) {
  const [used, linked] = await Promise.all([countClientsOf(trainer.userId), countLinkedClientsOf(trainer.userId)]);
  return { limit: accessFor(trainer).clientLimit, used, linked };
}

// Before `trainer` invites (or an invite makes them) one more in-person
// client: a 403 response to send back if their plan doesn't allow it, or
// null if it does. (Taking on a Pro member needs only a live trainer plan —
// see requireCoachingPlan — as they don't use a place.) Admins have
// no limit. `reserved`: places already promised — their pending invites,
// when sending another. (Two clients taken on at the same instant could
// both pass — the limit can be overshot by one in that race, which is
// harmless.)
export function requireCoachingPlan(trainer, { adding = false } = {}) {
  if (trainer.role === ROLES.ADMIN) return null;
  if (adding && accessFor(trainer).inGrace) return requirePaidPlan(accessFor(trainer));
  if (accessFor(trainer).canCoach) return null;
  return NextResponse.json(
    { error: "This trainer's plan isn't active — they need to choose a trainer plan first.", code: "trainer_plan_required" },
    { status: 402 }
  );
}

// A PT in their grace month (plan ended unpaid) can't add clients.
function requirePaidPlan(access) {
  if (!access.inGrace) return null;
  return NextResponse.json(
    { error: "Your trainer plan hasn't been paid — choose a plan before you add more clients.", code: "trainer_plan_unpaid" },
    { status: 402 }
  );
}

export async function checkRoomForClient(trainer, { reserved = 0 } = {}) {
  if (trainer.role === ROLES.ADMIN) return null;
  const notCoaching = requireCoachingPlan(trainer);
  if (notCoaching) return notCoaching;
  const access = accessFor(trainer);
  const unpaid = requirePaidPlan(access);
  if (unpaid) return unpaid;
  const used = (await countClientsOf(trainer.userId)) + reserved;
  if (used < access.clientLimit) return null;
  const next = nextTierAbove(access.clientLimit);
  return NextResponse.json(
    {
      error:
        `The plan allows up to ${access.clientLimit} in-person clients and that's all used` +
        (reserved > 0 ? ` (counting ${reserved} invite${reserved === 1 ? "" : "s"} waiting to be accepted). ` : ". ") +
        (next ? `Move to ${next.name} (${formatPrice(next.pricePence)}/month, up to ${next.clientLimit}) to invite more.` : "Release an in-person client to invite another."),
      code: "client_limit",
    },
    { status: 403 }
  );
}

function nextTierAbove(limit) {
  return Object.values(PLANS)
    .filter((p) => p.clientLimit > limit && p.pricePence > 0)
    .sort((a, b) => a.clientLimit - b.clientLimit)[0];
}
