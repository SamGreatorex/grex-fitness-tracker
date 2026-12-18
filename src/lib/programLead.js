// Who runs a programme's workouts. Safe to import on the client.
//   user    — the client runs it themselves (start, log sets, rate effort).
//   trainer — their PT runs it with them from trainer mode; the client can
//             only view it and the workouts logged against it.
// Programmes without a `ledBy` (seeded, or built before this existed) are
// user-led.
export const PROGRAM_LEADS = { USER: "user", TRAINER: "trainer" };

export function isTrainerLed(program) {
  return program?.ledBy === PROGRAM_LEADS.TRAINER;
}

// Read-only programmes: when a trainer releases an in-person client, every
// programme the client has is frozen (readOnly: true) — they can view it and
// the workouts logged against it, but nobody can run, edit or delete it.
// The client may make a user-led one editable again (adopt it) within their
// plan's programme limit; trainer-led ones stay read-only for good.
export function isReadOnly(program) {
  return !!program?.readOnly;
}

// Programmes are also made read only when someone moves onto a plan with a
// programme limit (Basic) having built more than it allows — all of them,
// so they choose which to keep using (see programmeLimit.js). Those carry
// readOnlyReason: PLAN_LIMIT_REASON, so the app can explain why.
export const PLAN_LIMIT_REASON = "plan_limit";
export const isOverPlanLimit = (program) => isReadOnly(program) && program.readOnlyReason === PLAN_LIMIT_REASON;

export function canMakeEditable(program) {
  return isReadOnly(program) && !isTrainerLed(program);
}

// Whether the owner treats a programme as their own build: they made it, or
// they adopted it after being released (see isReadOnly).
export function isOwnersOwn(program) {
  return !!program && !program.isTemplate && (program.createdBy === program.ownerUserId || !!program.adoptedAt);
}

// Where a programme's screens live: the client's own /programs pages, or —
// when a trainer is running it for `clientUserId` — under trainer mode.
export function programmeBasePath(programId, clientUserId) {
  return clientUserId ? `/trainer/clients/${clientUserId}/programmes/${programId}/run` : `/programs/${programId}`;
}
