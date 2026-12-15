import { NextResponse } from "next/server";
import { GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLES } from "./dynamo";
import { getUserClaims } from "./verifyToken";
import { ROLES, roleOf } from "./profile";
import { refreshSubscription } from "./subscriptions";
import { accessFor } from "./billing";
import { siteBase } from "./invites";

// Returns the caller's row from the users table, creating it (as a
// user, seeded with the name/email they signed up with) on first call.
// Their subscription is rolled forward to now first (a finished trial
// ends, a paid month renews or ends), so every route sees it as it stands.
// Returns null if the request isn't authenticated.
export async function getRequestUser(request) {
  const claims = await getUserClaims(request);
  if (!claims) return null;
  const user = await refreshSubscription(await getOrCreateUser(claims), Date.now(), { appBase: siteBase(request) });
  // Older rows may still say "basic"/"client" (see roleOf).
  return user && { ...user, role: roleOf(user) };
}

// For routes that should only be reachable by certain roles, e.g.
//   const { user, denied } = await requireRole(request, [ROLES.ADMIN]);
//   if (denied) return denied;
export async function requireRole(request, roles) {
  const user = await getRequestUser(request);
  if (!user) return { denied: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!roles.includes(user.role)) return { denied: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { user };
}

// For Trainer mode routes: a PT on a live trainer plan, or an admin. A PT
// whose plan has lapsed (or who never chose one) gets a 402 telling the app
// to send them to choose a trainer plan.
export async function requireTrainer(request) {
  const result = await requireRole(request, [ROLES.PT, ROLES.ADMIN]);
  if (result.denied) return result;
  if (!accessFor(result.user).canCoach) {
    return {
      denied: NextResponse.json(
        { error: "Choose a trainer plan to use Trainer mode.", code: "trainer_plan_required" },
        { status: 402 }
      ),
    };
  }
  return result;
}

async function getOrCreateUser(claims) {
  const userId = claims.sub;
  const existing = await ddb.send(new GetCommand({ TableName: TABLES.users, Key: { userId } }));
  if (existing.Item) return existing.Item;

  const now = new Date().toISOString();
  const item = {
    userId,
    email: claims.email,
    name: claims.name || undefined,
    role: ROLES.USER,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await ddb.send(
      new PutCommand({
        TableName: TABLES.users,
        Item: item,
        ConditionExpression: "attribute_not_exists(userId)",
      })
    );
    return item;
  } catch (err) {
    // Two first requests raced (e.g. header + page both loading) — the
    // other one already created the row, so just read it back.
    if (err.name !== "ConditionalCheckFailedException") throw err;
    const created = await ddb.send(new GetCommand({ TableName: TABLES.users, Key: { userId } }));
    return created.Item;
  }
}
