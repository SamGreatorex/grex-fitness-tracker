import { accessFor, countsTowardClientLimit, isInPerson } from "./billing";
import { ROLES } from "./profile";

// Groupings for the admin Users page (client-safe: no server imports).

const isStaffRole = (u) => u.role === ROLES.PT || u.role === ROLES.ADMIN;

// A PT's in-person client, invited by them and free to the client.
export const isFreeClient = (u) => isInPerson(u.subscription?.plan) && !!u.ptUserId;

// Someone who pays (or will pay) for themselves: anyone who isn't a PT, an
// admin, or a PT's free in-person client. (In-person clients who upgraded
// to Pro with their trainer pay, so they count here.)
export const isOnlineUser = (u) => !isStaffRole(u) && !isFreeClient(u);

// Trainers: PTs, plus admins who have clients.
export const isTrainerListed = (u, clientCount = 0) => u.role === ROLES.PT || (u.role === ROLES.ADMIN && clientCount > 0);

// A trainer's client numbers. `users`: every user (to find their clients).
// `used` counts what the client limit counts: their in-person clients (free
// or upgraded) plus invites waiting to be accepted — not Pro members they've
// taken on (see checkRoomForClient).
//   { free, online, pendingInvites, used, limit, remaining, level }
// `limit`/`remaining` are null when unlimited (admins). `level`: "ok",
// "near" (within 20% of the limit, at least 1 place) or "full".
export function trainerStats(trainer, users) {
  let free = 0;
  let online = 0;
  let inPerson = 0;
  for (const u of users) {
    if (u.ptUserId !== trainer.userId || u.userId === trainer.userId) continue;
    if (isFreeClient(u)) free++;
    else online++;
    if (countsTowardClientLimit(u)) inPerson++;
  }
  const pendingInvites = trainer.pendingInvites ?? 0;
  const used = inPerson + pendingInvites;
  const limit = accessFor(trainer).clientLimit;
  if (limit == null) return { free, online, pendingInvites, used, limit: null, remaining: null, level: "ok" };
  const remaining = Math.max(0, limit - used);
  const nearAt = Math.max(1, Math.ceil(limit * 0.2));
  const level = used >= limit ? "full" : remaining <= nearAt ? "near" : "ok";
  return { free, online, pendingInvites, used, limit, remaining, level };
}
