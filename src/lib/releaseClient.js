import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLES } from "./dynamo";
import { PLAN_KEYS, SUBSCRIPTION_STATUS, TRIAL_DAYS, isClientPro, isInPerson } from "./billing";
import { ROLES } from "./profile";
import { sendReleasedToBasicEmail, sendReleasedToTrialEmail, sendTrainerClosedUpgradeEmail } from "./email";
import { listProgramsForOwner } from "./programs";
import { enforceProgrammeLimit } from "./programmeLimit";

const DAY_MS = 24 * 60 * 60 * 1000;

// Releasing a client from their PT — whether the PT releases them, the PT
// stops being a PT, or the PT's account is deleted. The client goes back
// to having no trainer. An in-person client (free while their PT covered
// them) is also moved onto a free trial in the same write — so they never
// end up with no plan — and is emailed to say so (see emailReleasedClient).
// Every programme they have becomes read-only (see lockProgrammes).
// An upgraded in-person client (client_pro, paying Basic's price for Pro)
// moves to Basic for the rest of the month they've paid for — renewing at
// the same price — and is emailed too; only the programmes their PT built
// become read-only, the ones they built themselves carry on as before.
//
// `trainerClosed`: the release is because the PT's account was deactivated
// (they didn't pay). In-person clients still move to a free trial; an
// upgraded client instead keeps Pro with your trainer until the month
// they've paid for ends (subscription.trainerLeft, set to cancel at the
// period end) and then chooses Basic or Pro at the full price.
//
// `client`: their users row (at least userId and subscription). Returns
// { released, toTrial, toBasic, keepsUpgrade, user } — released false if
// they weren't this PT's client any more (or their plan changed meanwhile);
// `user` is the row after. Email them with emailReleasedClient when any of
// toTrial, toBasic or keepsUpgrade.
export async function releaseClient(client, ptUserId, now = Date.now(), { trainerClosed = false } = {}) {
  const toTrial = isInPerson(client.subscription?.plan);
  const upgraded = isClientPro(client.subscription?.plan);
  const keepsUpgrade = upgraded && trainerClosed;
  const toBasic = upgraded && !trainerClosed;
  const nowIso = new Date(now).toISOString();
  const values = { ":pt": ptUserId };
  let update = "REMOVE ptUserId, ptAssignedAt";
  let condition = "ptUserId = :pt";
  const names = {};

  if (toTrial) {
    update =
      "SET #sub = :sub, #role = :user, trialUsedAt = if_not_exists(trialUsedAt, :now), " +
      "billingVersion = if_not_exists(billingVersion, :zero) + :one, updatedAt = :now " +
      update;
    // Only if they're still on the in-person plan (nothing changed it meanwhile).
    condition += " AND #sub.#plan = :inPerson";
    Object.assign(names, { "#sub": "subscription", "#plan": "plan", "#role": "role" });
    Object.assign(values, {
      ":sub": {
        plan: PLAN_KEYS.TRIAL,
        status: SUBSCRIPTION_STATUS.TRIALING,
        startedAt: nowIso,
        trialEndsAt: new Date(now + TRIAL_DAYS * DAY_MS).toISOString(),
        // Why they're on a trial — for support, and the admin Users page.
        fromInPerson: { ptUserId, releasedAt: nowIso, ...(trainerClosed && { reason: "trainer_deactivated" }) },
      },
      ":user": ROLES.USER,
      ":now": nowIso,
      ":zero": 0,
      ":one": 1,
      ":inPerson": PLAN_KEYS.IN_PERSON,
    });
  }

  if (toBasic) {
    update =
      "SET #sub.#plan = :basic, #sub.fromClientPro = :from, " +
      "billingVersion = if_not_exists(billingVersion, :zero) + :one, updatedAt = :now " +
      update;
    condition += " AND #sub.#plan = :clientPro";
    Object.assign(names, { "#sub": "subscription", "#plan": "plan" });
    Object.assign(values, {
      ":basic": PLAN_KEYS.BASIC,
      ":from": { ptUserId, releasedAt: nowIso },
      ":now": nowIso,
      ":zero": 0,
      ":one": 1,
      ":clientPro": PLAN_KEYS.CLIENT_PRO,
    });
  }

  if (keepsUpgrade) {
    update =
      "SET #sub.trainerLeft = :from, #sub.cancelAtPeriodEnd = :true, " +
      "billingVersion = if_not_exists(billingVersion, :zero) + :one, updatedAt = :now " +
      update;
    condition += " AND #sub.#plan = :clientPro";
    Object.assign(names, { "#sub": "subscription", "#plan": "plan" });
    Object.assign(values, {
      ":from": { ptUserId, releasedAt: nowIso, reason: "trainer_deactivated" },
      ":true": true,
      ":now": nowIso,
      ":zero": 0,
      ":one": 1,
      ":clientPro": PLAN_KEYS.CLIENT_PRO,
    });
  }

  // When they lost their trainer — a Pro member left without one waits
  // from here for another to take them on (see lib/trainerAlerts.js).
  update = update.startsWith("SET ")
    ? update.replace("SET ", "SET unassignedAt = :unassignedAt, ")
    : `SET unassignedAt = :unassignedAt ${update}`;
  values[":unassignedAt"] = nowIso;

  try {
    const { Attributes } = await ddb.send(
      new UpdateCommand({
        TableName: TABLES.users,
        Key: { userId: client.userId },
        UpdateExpression: update,
        ConditionExpression: condition,
        ...(Object.keys(names).length && { ExpressionAttributeNames: names }),
        ExpressionAttributeValues: values,
        ReturnValues: "ALL_NEW",
      })
    );
    if (toTrial) await lockProgrammes(client.userId, nowIso);
    if (upgraded) await lockProgrammes(client.userId, nowIso, { trainerBuiltOnly: true });
    // Now on Basic: more programmes of their own than Basic allows → all read only, to choose from.
    if (toBasic) await enforceProgrammeLimit(Attributes, now);
    return { released: true, toTrial, toBasic, keepsUpgrade, user: Attributes };
  } catch (err) {
    if (err.name === "ConditionalCheckFailedException") return { released: false, toTrial: false, toBasic: false, keepsUpgrade: false, user: null };
    throw err;
  }
}

// Makes all of a released in-person client's programmes read-only — trainer-
// and user-led alike. They keep viewing them and their logged workouts; they
// can make user-led ones editable again within their plan's limit (POST
// /api/programs/[programId]/unlock). Best effort: the release has already
// happened, so a failure is logged rather than thrown.
async function lockProgrammes(userId, nowIso, { trainerBuiltOnly = false } = {}) {
  try {
    const programs = (await listProgramsForOwner(userId)).filter(
      (p) => !trainerBuiltOnly || (p.createdBy !== userId && !p.adoptedAt)
    );
    await Promise.all(
      programs.map((program) =>
        ddb.send(
          new UpdateCommand({
            TableName: TABLES.programs,
            Key: { programId: program.programId },
            UpdateExpression: "SET readOnly = :true, readOnlyAt = :now, updatedAt = :now REMOVE adoptedAt",
            ConditionExpression: "attribute_exists(programId)",
            ExpressionAttributeValues: { ":true": true, ":now": nowIso },
          })
        ).catch((err) => {
          if (err.name !== "ConditionalCheckFailedException") throw err; // deleted meanwhile — fine
        })
      )
    );
  } catch (err) {
    console.error("Locking released client's programmes failed", { userId, error: err.name, message: err.message });
  }
}

// Emails a released in-person client about their trial (or, if they'd
// upgraded, their move to Basic). Best effort: a
// failed email is logged, never undoes the release. `appBase`: the site's
// address for the link in the email (null → no link).
export async function emailReleasedClient(user, { trainerName, appBase }) {
  if (!user?.email) return false;
  const trainerClosed = !!user.subscription?.trainerLeft || user.subscription?.fromInPerson?.reason === "trainer_deactivated";
  try {
    if (isClientPro(user.subscription?.plan) && user.subscription.trainerLeft) {
      await sendTrainerClosedUpgradeEmail({
        to: user.email,
        clientName: user.name?.trim(),
        trainerName,
        endsAt: user.subscription.currentPeriodEnd,
        appBase,
      });
      return true;
    }
    if (user.subscription?.plan === PLAN_KEYS.BASIC) {
      await sendReleasedToBasicEmail({
        to: user.email,
        clientName: user.name?.trim(),
        trainerName,
        renewsAt: user.subscription.cancelAtPeriodEnd ? null : user.subscription.currentPeriodEnd,
        endsAt: user.subscription.currentPeriodEnd,
        appBase,
      });
      return true;
    }
    await sendReleasedToTrialEmail({
      to: user.email,
      clientName: user.name?.trim(),
      trainerName,
      trialEndsAt: user.subscription?.trialEndsAt,
      appBase,
      trainerClosed,
    });
    return true;
  } catch (err) {
    console.error("Release email failed", { userId: user.userId, error: err.name, message: err.message });
    return false;
  }
}
