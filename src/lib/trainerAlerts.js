import { ScanCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLES } from "./dynamo";
import { accessFor, mayHaveTrainer } from "./billing";
import { ROLES } from "./profile";
import { sendNewProMemberEmail, sendUnassignedMembersEmail } from "./email";

// Emails to trainers about Pro members who need one:
//   - when a member joins Pro without a trainer (notifyTrainersOfNewProMember,
//     from applyBillingAction)
//   - every day, the list of members still waiting and for how long
//     (sendUnassignedDigest, from the daily billing job)
// Sent to every PT who could take them on right now — a live trainer plan,
// not in their unpaid grace month or deactivated. Admins aren't emailed.
// Members are taken on from Trainer mode → Available (first come, first
// served — see /api/trainer/clients/[userId]).

// Everyone in the users table, a page at a time.
async function allUsers() {
  const users = [];
  let ExclusiveStartKey;
  do {
    const page = await ddb.send(new ScanCommand({ TableName: TABLES.users, ExclusiveStartKey }));
    users.push(...(page.Items ?? []));
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return users;
}

function canTakeOnClients(user, now) {
  if (user.role !== ROLES.PT || user.deactivatedAt || !user.email) return false;
  const access = accessFor(user, now);
  return access.canCoach && !access.inGrace;
}

// The same people Trainer mode lists as Available.
const awaitingTrainer = (user, now) =>
  !user.ptUserId && user.role !== ROLES.PT && user.role !== ROLES.ADMIN && mayHaveTrainer(user, now);

// When a member started waiting: the later of joining their plan and losing
// their last trainer (unassignedAt, set by releaseClient).
export function waitingSince(user) {
  const dates = [user.subscription?.startedAt, user.unassignedAt].filter(Boolean);
  return dates.length ? dates.sort().at(-1) : null;
}

// Emails each trainer `send(trainer)`; failures are logged, not thrown.
// Returns { emailed, failed }.
async function emailTrainers(trainers, send) {
  const results = await Promise.allSettled(trainers.map(send));
  const failed = results.filter((r) => r.status === "rejected");
  for (const r of failed) console.error("Trainer alert email failed", { error: r.reason?.name, message: r.reason?.message });
  return { emailed: results.length - failed.length, failed: failed.length };
}

// `member` has just joined a plan with a trainer and hasn't got one: tell
// every trainer who could take them on. Best effort — never throws, so it
// can't undo the subscription.
export async function notifyTrainersOfNewProMember(member, { now = Date.now(), appBase } = {}) {
  try {
    if (!awaitingTrainer(member, now)) return { emailed: 0, failed: 0 };
    const trainers = (await allUsers()).filter((u) => canTakeOnClients(u, now));
    const result = await emailTrainers(trainers, (t) =>
      sendNewProMemberEmail({ to: t.email, trainerName: t.name, memberName: member.name, appBase })
    );
    console.info("New Pro member: trainers emailed", { userId: member.userId, ...result });
    return result;
  } catch (err) {
    console.error("New Pro member: couldn't email trainers", { userId: member.userId, error: err.name, message: err.message });
    return { emailed: 0, failed: 1 };
  }
}

// The daily digest: if anyone is waiting for a trainer, email every trainer
// who could take them on the list, longest waiting first. Returns
// { members, emailed, failed, waiting: [{ userId, email, plan, name, since }] }.
export async function sendUnassignedDigest({ now = Date.now(), appBase } = {}) {
  const users = await allUsers();
  const waiting = users
    .filter((u) => awaitingTrainer(u, now))
    .map((u) => ({ userId: u.userId, email: u.email ?? null, plan: u.subscription?.plan ?? null, name: u.name || u.email || null, since: waitingSince(u) ?? new Date(now).toISOString() }))
    .sort((a, b) => a.since.localeCompare(b.since));
  if (waiting.length === 0) return { members: 0, emailed: 0, failed: 0, waiting };
  const trainers = users.filter((u) => canTakeOnClients(u, now));
  const members = waiting.map(({ name, since }) => ({ name, since }));
  const result = await emailTrainers(trainers, (t) =>
    sendUnassignedMembersEmail({ to: t.email, trainerName: t.name, members, now, appBase })
  );
  return { members: waiting.length, ...result, waiting };
}
