import { NextResponse } from "next/server";
import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLES } from "../../../../../lib/dynamo";
import { requireRole } from "../../../../../lib/users";
import { ROLES } from "../../../../../lib/profile";
import { PROGRAM_MANAGER_ROLES } from "../../../../../lib/programs";
import { deleteUserCompletely, releaseClientsOf } from "../../../../../lib/deleteUser";
import { withLogging } from "../../../../../lib/apiHandler";
import { adminUserView, siteBase } from "../../../../../lib/invites";
import { PLAN_KEYS, SUBSCRIPTION_STATUS, TRIAL_DAYS, isTrainerPlan } from "../../../../../lib/billing";

const DAY_MS = 24 * 60 * 60 * 1000;

// Every response here is per-user data pulled fresh from DynamoDB/S3 — it
// must never be cached by CloudFront (Amplify Hosting sits behind it), or
// one user's stale response can get served to everyone after that.
export const dynamic = "force-dynamic";

// Admin edits to another user: { role }. Admins can't change their own role, so the
// last admin can never accidentally lock everyone out of admin mode.
export const PATCH = withLogging("PATCH /api/admin/users/[userId]", async (request, { params }) => {
  const { user: admin, denied } = await requireRole(request, [ROLES.ADMIN]);
  if (denied) return denied;

  const { userId } = await params;
  const body = await request.json();

  const { Item: target } = await ddb.send(new GetCommand({ TableName: TABLES.users, Key: { userId } }));
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });

  const set = { updatedAt: new Date().toISOString() };

  if ("role" in body) {
    if (!Object.values(ROLES).includes(body.role)) {
      return NextResponse.json({ error: `role must be one of ${Object.values(ROLES).join(", ")}` }, { status: 400 });
    }
    if (userId === admin.userId && body.role !== target.role) {
      return NextResponse.json({ error: "You can't change your own role." }, { status: 400 });
    }
    set.role = body.role;
  }

  // A trainer made a User can't keep a trainer plan (Users choose from the
  // member plans), so they start a member free trial — whether or not
  // they've had one — and any unpaid-trainer grace or deactivation ends.
  const remove = [];
  const toTrial = set.role === ROLES.USER && target.role !== ROLES.USER && isTrainerPlan(target.subscription?.plan);
  if (toTrial) {
    const now = Date.now();
    set.subscription = {
      plan: PLAN_KEYS.TRIAL,
      status: SUBSCRIPTION_STATUS.TRIALING,
      startedAt: new Date(now).toISOString(),
      trialEndsAt: new Date(now + TRIAL_DAYS * DAY_MS).toISOString(),
      // Why they're on a trial — for support, and the admin Users page.
      fromTrainerPlan: { plan: target.subscription.plan, changedBy: admin.userId, changedAt: new Date(now).toISOString() },
    };
    set.trialUsedAt = target.trialUsedAt ?? set.subscription.startedAt;
    set.billingVersion = (target.billingVersion ?? 0) + 1;
    remove.push("trainerGrace", "deactivatedAt");
  }

  // PTs are given by trainers (taking someone on, or inviting them) from
  // Trainer mode — never by an admin here.
  if ("ptUserId" in body) {
    return NextResponse.json({ error: "Admins can't assign PTs. Trainers take on or invite clients from Trainer mode." }, { status: 400 });
  }

  const names = {};
  const values = {};
  const setParts = Object.entries(set).map(([k, v]) => {
    names[`#${k}`] = k;
    values[`:${k}`] = v;
    return `#${k} = :${k}`;
  });

  const result = await ddb.send(
    new UpdateCommand({
      TableName: TABLES.users,
      Key: { userId },
      UpdateExpression: `SET ${setParts.join(", ")}${remove.length ? ` REMOVE ${remove.join(", ")}` : ""}`,
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
      ReturnValues: "ALL_NEW",
    })
  );

  const demoted = PROGRAM_MANAGER_ROLES.includes(target.role) && set.role && !PROGRAM_MANAGER_ROLES.includes(set.role);
  if (demoted) await releaseClientsOf(target, { appBase: siteBase(request) });

  return NextResponse.json({ user: adminUserView(result.Attributes), releasedClients: demoted, planChanged: toTrial });
});

// Permanently deletes another user: their Cognito sign-in, programmes,
// programme runs, logged workouts, body measurements, profile picture and
// profile. If they were a PT, their clients become unassigned. Admins can't
// delete themselves. Safe to retry if it fails part-way.
export const DELETE = withLogging("DELETE /api/admin/users/[userId]", async (request, { params }) => {
  const { user: admin, denied } = await requireRole(request, [ROLES.ADMIN]);
  if (denied) return denied;

  const { userId } = await params;
  if (userId === admin.userId) {
    return NextResponse.json({ error: "You can't delete your own account." }, { status: 400 });
  }

  const { Item: target } = await ddb.send(new GetCommand({ TableName: TABLES.users, Key: { userId } }));
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });

  const summary = await deleteUserCompletely(target, { appBase: siteBase(request) });
  console.log(`[ADMIN] ${admin.userId} deleted user ${userId}`, summary);
  return NextResponse.json({ ok: true, summary });
});
