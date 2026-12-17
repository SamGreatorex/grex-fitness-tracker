// Whether a logged day can be restarted: only while nothing after it in the
// run has been logged — a later day that week, or any day of a later week.
// So once Day 2 is done, Day 1 can't be redone; only the latest day can.
// `sessions`: the run's logged sessions (any shape with week and dayId).
export function canRestartDay(program, sessions, { week, dayId }) {
  const order = new Map(program.days.map((d, i) => [d.dayId, i]));
  const position = (w, id) => w * 1000 + (order.get(id) ?? -1);
  const mine = position(week, dayId);
  return !sessions.some((s) => position(s.week, s.dayId) > mine);
}
