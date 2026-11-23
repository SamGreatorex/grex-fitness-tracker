import { NextResponse } from "next/server";
import { requireRole } from "../../../../../lib/users";
import { withLogging } from "../../../../../lib/apiHandler";
import { saveInvites } from "../../../../../lib/inviteStore";
import { ROLES } from "../../../../../lib/profile";

export const dynamic = "force-dynamic";

// Cancel one of your invites — its link stops working. (Allowed without a
// live plan, like releasing a client.)
export const DELETE = withLogging("DELETE /api/trainer/invites/[inviteId]", async (request, { params }) => {
  const { user: trainer, denied } = await requireRole(request, [ROLES.PT, ROLES.ADMIN]);
  if (denied) return denied;

  const { inviteId } = await params;
  const list = trainer.clientInvites ?? [];
  if (!list.some((i) => i.id === inviteId)) return NextResponse.json({ error: "Invite not found" }, { status: 404 });
  if (!(await saveInvites(trainer, list.filter((i) => i.id !== inviteId)))) {
    return NextResponse.json({ error: "Your invites were just changed — please try again." }, { status: 409 });
  }
  return NextResponse.json({ ok: true });
});
