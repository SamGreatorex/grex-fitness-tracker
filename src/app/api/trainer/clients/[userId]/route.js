import { NextResponse } from "next/server";
import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { mayHaveTrainer } from "../../../../../lib/billing";
import { ddb, TABLES } from "../../../../../lib/dynamo";
import { requireRole, requireTrainer } from "../../../../../lib/users";
import { requireCoachingPlan } from "../../../../../lib/trainerClients";
import { PROGRAM_MANAGER_ROLES } from "../../../../../lib/programs";
import { ROLES } from "../../../../../lib/profile";
import { withLogging } from "../../../../../lib/apiHandler";
import { emailReleasedClient, releaseClient } from "../../../../../lib/releaseClient";
import { siteBase } from "../../../../../lib/invites";

// Every response here is per-user data pulled fresh from DynamoDB/S3 — it
// must never be cached by CloudFront (Amplify Hosting sits behind it), or
// one user's stale response can get served to everyone after that.
export const dynamic = "force-dynamic";

const CONFLICT = "This user already has a PT or doesn't exist.";

// Take on an unassigned user as a client — if the PT's plan has room for
// another. Conditional, so if two PTs click at the same moment only one
// gets them.
export const POST = withLogging("POST /api/trainer/clients/[userId]", async (request, { params }) => {
  const { user: trainer, denied } = await requireTrainer(request);
  if (denied) return denied;

  const { userId } = await params;
  // Admins may train themselves; PTs can't be their own client.
  if (userId === trainer.userId && trainer.role !== ROLES.ADMIN) {
    return NextResponse.json({ error: "Only admins can be their own trainer." }, { status: 400 });
  }

  // A personal trainer comes with the Pro plan.
  const { Item: client } = await ddb.send(new GetCommand({ TableName: TABLES.users, Key: { userId } }));
  if (client && !mayHaveTrainer(client)) {
    return NextResponse.json({ error: "This user isn't on the Pro plan, so they can't have a trainer." }, { status: 400 });
  }
  // Pro members don't take up a client place — only a live trainer plan is needed.
  const notCoaching = requireCoachingPlan(trainer, { adding: true });
  if (notCoaching) return notCoaching;

  try {
    await ddb.send(
      new UpdateCommand({
        TableName: TABLES.users,
        Key: { userId },
        UpdateExpression: "SET ptUserId = :pt, ptAssignedAt = :now",
        ConditionExpression: "attribute_exists(userId) AND attribute_not_exists(ptUserId)",
        ExpressionAttributeValues: { ":pt": trainer.userId, ":now": new Date().toISOString() },
      })
    );
  } catch (err) {
    if (err.name === "ConditionalCheckFailedException") {
      return NextResponse.json({ error: CONFLICT }, { status: 409 });
    }
    throw err;
  }
  return NextResponse.json({ ok: true });
});

// Release one of your own clients back to the unassigned pool. Their
// programmes stay theirs. An in-person client is moved onto a free trial
// and emailed about it (see lib/releaseClient.js). Allowed without a live
// plan, so a PT can get under a smaller plan's client limit.
// Returns { ok, toTrial, emailed }.
export const DELETE = withLogging("DELETE /api/trainer/clients/[userId]", async (request, { params }) => {
  const { user: trainer, denied } = await requireRole(request, PROGRAM_MANAGER_ROLES);
  if (denied) return denied;

  const { userId } = await params;
  const { Item: client } = await ddb.send(new GetCommand({ TableName: TABLES.users, Key: { userId } }));
  if (!client || client.ptUserId !== trainer.userId) {
    return NextResponse.json({ error: "Client not found" }, { status: 404 });
  }

  const { released, toTrial, toBasic, user } = await releaseClient(client, trainer.userId);
  if (!released) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  const emailed =
    toTrial || toBasic
    ? await emailReleasedClient(user, { trainerName: trainer.name?.trim(), appBase: siteBase(request) })
    : false;
  return NextResponse.json({ ok: true, toTrial, toBasic, emailed });
});
