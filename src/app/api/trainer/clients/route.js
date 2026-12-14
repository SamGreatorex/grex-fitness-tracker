import { NextResponse } from "next/server";
import { QueryCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLES } from "../../../../lib/dynamo";
import { requireRole } from "../../../../lib/users";
import { PROGRAM_MANAGER_ROLES } from "../../../../lib/programs";
import { ROLES } from "../../../../lib/profile";
import { withLogging } from "../../../../lib/apiHandler";
import { PLAN_KEYS, accessFor, currentPlanKey, mayHaveTrainer } from "../../../../lib/billing";

// Every response here is per-user data pulled fresh from DynamoDB/S3 — it
// must never be cached by CloudFront (Amplify Hosting sits behind it), or
// one user's stale response can get served to everyone after that.
export const dynamic = "force-dynamic";

// Only what a trainer needs — personal details like address stay admin-only.
// (role and subscription are read to check the Pro plan, not returned.)
const CLIENT_FIELDS = ["userId", "email", "name", "avatarUrl", "heightCm", "weightKg", "ptUserId"];
const CHECK_FIELDS = ["role", "subscription"];

// For the signed-in PT (or admin acting as one):
//   clients   — users assigned to them (ptUserId = their userId)
//   available — Pro members with no PT yet, who they can take on (empty
//               unless their trainer plan is live)
//   allowance — { limit, used }: in-person clients their plan allows (null
//               = no limit) and how many they have. Pro members they've
//               taken on don't count (see countsTowardClientLimit).
// Users assigned to any other PT are never returned. Admins also see
// themselves, so they can be their own trainer; PTs never do. A PT whose
// plan has lapsed still gets their clients, so they can release some.
export const GET = withLogging("GET /api/trainer/clients", async (request) => {
  const { user: trainer, denied } = await requireRole(request, PROGRAM_MANAGER_ROLES);
  if (denied) return denied;

  const names = Object.fromEntries([...CLIENT_FIELDS, ...CHECK_FIELDS].map((f) => [`#${f}`, f]));
  const pick = (u) => ({
    ...Object.fromEntries(CLIENT_FIELDS.filter((f) => u[f] !== undefined).map((f) => [f, u[f]])),
    // Invited in-person clients (free to them).
    inPerson: u.subscription?.plan === PLAN_KEYS.IN_PERSON || u.subscription?.plan === PLAN_KEYS.CLIENT_PRO,
    // In-person clients who've upgraded themselves (Pro with their trainer).
    upgraded: u.subscription?.plan === PLAN_KEYS.CLIENT_PRO,
    // Their plan right now (a booked switch counts once it's due), for the plan tag.
    plan: currentPlanKey(u.subscription),
  });
  const skip = (u) => u.userId === trainer.userId && trainer.role !== ROLES.ADMIN;
  // Other trainers and admins aren't anyone's clients.
  const isStaffRole = (u) => u.userId !== trainer.userId && (u.role === ROLES.PT || u.role === ROLES.ADMIN);
  const access = accessFor(trainer);

  // Their clients, straight from PtIndex.
  const clients = [];
  let ExclusiveStartKey;
  do {
    const page = await ddb.send(
      new QueryCommand({
        TableName: TABLES.users,
        IndexName: "PtIndex",
        KeyConditionExpression: "#ptUserId = :me",
        ExpressionAttributeValues: { ":me": trainer.userId },
        ProjectionExpression: Object.keys(names).join(", "),
        ExpressionAttributeNames: names,
        ExclusiveStartKey,
      })
    );
    for (const u of page.Items ?? []) if (!skip(u)) clients.push(pick(u));
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);

  // Unassigned users aren't in PtIndex (it's sparse), so these still need a scan.
  const available = [];
  if (access.canCoach) {
    do {
      const page = await ddb.send(
        new ScanCommand({
          TableName: TABLES.users,
          FilterExpression: "attribute_not_exists(#ptUserId)",
          ProjectionExpression: Object.keys(names).join(", "),
          ExpressionAttributeNames: names,
          ExclusiveStartKey,
        })
      );
      for (const u of page.Items ?? []) {
        // A personal trainer comes with the Pro plan — only Pro users can be taken on.
        if (!skip(u) && !isStaffRole(u) && mayHaveTrainer(u)) available.push(pick(u));
      }
      ExclusiveStartKey = page.LastEvaluatedKey;
    } while (ExclusiveStartKey);
  }

  const byName = (a, b) => (a.name || a.email || "").localeCompare(b.name || b.email || "");
  return NextResponse.json({
    clients: clients.sort(byName),
    available: available.sort(byName),
    allowance: { limit: access.clientLimit, used: clients.filter((c) => c.inPerson).length },
    canCoach: access.canCoach,
  });
});
