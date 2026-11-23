import { NextResponse } from "next/server";
import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLES } from "./dynamo";
import { accessFor, formatPrice, PLANS } from "./billing";
import { ROLES } from "./profile";

// How many clients a PT has (users whose ptUserId is them), from PtIndex.
export async function countClientsOf(ptUserId) {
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
export async function clientAllowance(trainer) {
  return { limit: accessFor(trainer).clientLimit, used: await countClientsOf(trainer.userId) };
}

// Before `trainer` takes on (or invites) one more client: a 403 response to
// send back if their plan doesn't allow it, or null if it does. Admins have
// no limit. `reserved`: places already promised — their pending invites,
// when sending another. (Two clients taken on at the same instant could
// both pass — the limit can be overshot by one in that race, which is
// harmless.)
export async function checkRoomForClient(trainer, { reserved = 0 } = {}) {
  if (trainer.role === ROLES.ADMIN) return null;
  const access = accessFor(trainer);
  if (!access.canCoach) {
    return NextResponse.json(
      { error: "This trainer's plan isn't active — they need to choose a trainer plan first.", code: "trainer_plan_required" },
      { status: 402 }
    );
  }
  const used = (await countClientsOf(trainer.userId)) + reserved;
  if (used < access.clientLimit) return null;
  const next = nextTierAbove(access.clientLimit);
  return NextResponse.json(
    {
      error:
        `The plan allows up to ${access.clientLimit} clients and that's all used` +
        (reserved > 0 ? ` (counting ${reserved} invite${reserved === 1 ? "" : "s"} waiting to be accepted). ` : ". ") +
        (next ? `Move to ${next.name} (${formatPrice(next.pricePence)}/month, up to ${next.clientLimit}) to take on more.` : "Release a client to take on another."),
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
