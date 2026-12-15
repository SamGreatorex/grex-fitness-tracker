import { NextResponse } from "next/server";
import { getRequestUser } from "../../../lib/users";
import { withLogging } from "../../../lib/apiHandler";
import { accessFor } from "../../../lib/billing";
import { ROLES } from "../../../lib/profile";
import { checkRoomForClient } from "../../../lib/trainerClients";
import { getUserRow, makeInPersonClient, removeInvite } from "../../../lib/inviteStore";
import { findInviteByCode, isExpired, normaliseEmail } from "../../../lib/invites";

export const dynamic = "force-dynamic";

const NOT_FOUND = "This invite link isn't valid any more — ask your trainer to send a new one.";

// The PT and invite a link points at: { pt, invite, index } or an error response.
async function lookUp(ptUserId, code) {
  const pt = await getUserRow(ptUserId);
  const found = pt && (pt.role === ROLES.PT || pt.role === ROLES.ADMIN) ? findInviteByCode(pt, code) : null;
  if (!found) return { error: NextResponse.json({ error: NOT_FOUND }, { status: 404 }) };
  if (isExpired(found.invite)) {
    return { error: NextResponse.json({ error: "This invite has expired — ask your trainer to send a new one." }, { status: 410 }) };
  }
  return { pt, ...found };
}

// What an invite link is for, for the join page (signed in or not — having
// the link is what counts): { trainer: { name, avatarUrl }, email, name,
// expiresAt }. ?pt=&code=
export const GET = withLogging("GET /api/invites", async (request) => {
  const { searchParams } = new URL(request.url);
  const { pt, invite, error } = await lookUp(searchParams.get("pt"), searchParams.get("code"));
  if (error) return error;
  return NextResponse.json({
    trainer: { name: pt.name?.trim() || null, avatarUrl: pt.avatarUrl ?? null },
    email: invite.email,
    name: invite.name ?? null,
    expiresAt: invite.expiresAt,
  });
});

// Accept an invite: { pt, code }. The signed-in user must be the invited
// email address. They become the PT's in-person client — free to them,
// running the programmes their PT builds — replacing any plan of their own.
// Returns { user } (their updated profile).
export const POST = withLogging("POST /api/invites", async (request) => {
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const { pt, invite, error } = await lookUp(body.pt, body.code);
  if (error) return error;

  if (normaliseEmail(user.email) !== invite.email) {
    return NextResponse.json(
      { error: `This invite is for ${invite.email}. Sign in with that email address to accept it.`, code: "wrong_email" },
      { status: 403 }
    );
  }
  if (user.userId === pt.userId) return NextResponse.json({ error: "You can't be your own client." }, { status: 400 });
  if (user.role === ROLES.PT || user.role === ROLES.ADMIN) {
    return NextResponse.json({ error: "Trainer and admin accounts can't be in-person clients." }, { status: 400 });
  }
  if (user.ptUserId && user.ptUserId !== pt.userId) {
    return NextResponse.json(
      { error: "You already train with another PT. Ask them to release you, then open this link again." },
      { status: 409 }
    );
  }
  // Joining takes one of the PT's client places (unless they already have them).
  if (user.ptUserId !== pt.userId) {
    if ((!accessFor(pt).canCoach || accessFor(pt).inGrace) && pt.role !== ROLES.ADMIN) {
      return NextResponse.json({ error: "Your trainer's account isn't active at the moment — let them know." }, { status: 409 });
    }
    const full = await checkRoomForClient(pt);
    if (full) return NextResponse.json({ error: "Your trainer has no client places left — let them know." }, { status: 409 });
  }

  const updated = await makeInPersonClient(user, pt);
  if (!updated) {
    return NextResponse.json({ error: "You already train with another PT. Ask them to release you first." }, { status: 409 });
  }
  await removeInvite(pt, invite.id);
  return NextResponse.json({ user: updated });
});
