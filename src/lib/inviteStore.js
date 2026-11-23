import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLES } from "./dynamo";
import { PLAN_KEYS, SUBSCRIPTION_STATUS } from "./billing";
import { ROLES } from "./profile";

// Reading and writing a PT's clientInvites (see src/lib/invites.js), and
// turning someone into a PT's in-person client.

export async function getUserRow(userId) {
  if (typeof userId !== "string" || !userId || userId.length > 200) return null;
  const { Item } = await ddb.send(new GetCommand({ TableName: TABLES.users, Key: { userId }, ConsistentRead: true }));
  return Item ?? null;
}

// Replaces the PT's invite list — only if nobody else has changed it since
// `pt` was read (invitesVersion). Returns false if they had (try again).
export async function saveInvites(pt, invites) {
  const prev = pt.invitesVersion;
  try {
    await ddb.send(
      new UpdateCommand({
        TableName: TABLES.users,
        Key: { userId: pt.userId },
        UpdateExpression: "SET clientInvites = :list, invitesVersion = :next",
        ConditionExpression: prev == null ? "attribute_not_exists(invitesVersion)" : "invitesVersion = :prev",
        ExpressionAttributeValues: { ":list": invites, ":next": (prev ?? 0) + 1, ...(prev != null && { ":prev": prev }) },
      })
    );
    return true;
  } catch (err) {
    if (err.name === "ConditionalCheckFailedException") return false;
    throw err;
  }
}

// Removes one invite (once accepted). Best effort: if the list changed in
// the meantime, the invite is left — it can't be used by anyone else anyway.
export async function removeInvite(pt, inviteId) {
  const list = pt.clientInvites ?? [];
  if (!list.some((i) => i.id === inviteId)) return;
  await saveInvites(
    pt,
    list.filter((i) => i.id !== inviteId)
  );
}

// Makes `user` the in-person client of `pt`: role "client", linked to the
// PT, on the free in-person plan (replacing any plan of their own). Only if
// they don't have a different PT already. Returns the updated row, or null
// if they'd been taken on by someone else meanwhile.
export async function makeInPersonClient(user, pt, now = Date.now()) {
  const nowIso = new Date(now).toISOString();
  try {
    const { Attributes } = await ddb.send(
      new UpdateCommand({
        TableName: TABLES.users,
        Key: { userId: user.userId },
        UpdateExpression:
          "SET #role = :client, ptUserId = :pt, ptAssignedAt = if_not_exists(ptAssignedAt, :now), subscription = :sub, " +
          "billingVersion = if_not_exists(billingVersion, :zero) + :one, updatedAt = :now",
        ConditionExpression: "attribute_exists(userId) AND (attribute_not_exists(ptUserId) OR ptUserId = :pt)",
        ExpressionAttributeNames: { "#role": "role" },
        ExpressionAttributeValues: {
          ":client": ROLES.CLIENT,
          ":pt": pt.userId,
          ":now": nowIso,
          ":sub": { plan: PLAN_KEYS.IN_PERSON, status: SUBSCRIPTION_STATUS.ACTIVE, startedAt: nowIso },
          ":zero": 0,
          ":one": 1,
        },
        ReturnValues: "ALL_NEW",
      })
    );
    return Attributes;
  } catch (err) {
    if (err.name === "ConditionalCheckFailedException") return null;
    throw err;
  }
}
