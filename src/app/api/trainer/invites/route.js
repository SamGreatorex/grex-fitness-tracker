import { NextResponse } from "next/server";
import { requireTrainer } from "../../../../lib/users";
import { withLogging } from "../../../../lib/apiHandler";
import { checkRoomForClient } from "../../../../lib/trainerClients";
import { saveInvites } from "../../../../lib/inviteStore";
import { sendInviteEmail } from "../../../../lib/email";
import {
  MAX_PENDING_INVITES,
  appUrl,
  inviteView,
  joinLink,
  newInvite,
  normaliseEmail,
  pendingInvites,
} from "../../../../lib/invites";

// Every response here is per-user data pulled fresh from DynamoDB — it must
// never be cached by CloudFront.
export const dynamic = "force-dynamic";

// The signed-in PT's invites still waiting to be accepted.
export const GET = withLogging("GET /api/trainer/invites", async (request) => {
  const { user: trainer, denied } = await requireTrainer(request);
  if (denied) return denied;
  return NextResponse.json({ invites: pendingInvites(trainer).map(inviteView) });
});

// Where the request came from — only for a link shown back to the PT
// themselves, never for one that's emailed (see appUrl).
function requestOrigin(request) {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "");
  return host ? `${proto}://${host}` : new URL(request.url).origin;
}

// Invite someone to be your in-person client: { email, name? }. Inviting an
// address again replaces its earlier invite (a fresh link). Pending invites
// count against the plan's client limit. Emails the link when the app knows
// its own address (APP_URL); either way the link comes back once, so the PT
// can copy it. Returns { invite, link, emailed, emailProblem? }.
export const POST = withLogging("POST /api/trainer/invites", async (request) => {
  const { user: trainer, denied } = await requireTrainer(request);
  if (denied) return denied;

  const body = await request.json().catch(() => ({}));
  const email = normaliseEmail(body.email);
  if (!email) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  if (email === normaliseEmail(trainer.email)) return NextResponse.json({ error: "You can't invite yourself." }, { status: 400 });
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : "";

  // Others still pending (expired ones are dropped; this address's old one is replaced).
  const others = pendingInvites(trainer).filter((i) => i.email !== email);
  if (others.length >= MAX_PENDING_INVITES) {
    return NextResponse.json({ error: "You have too many invites waiting — cancel some first." }, { status: 409 });
  }
  const full = await checkRoomForClient(trainer, { reserved: others.length });
  if (full) return full;

  const { invite, code } = newInvite({ email, name });
  if (!(await saveInvites(trainer, [...others, invite]))) {
    return NextResponse.json({ error: "Your invites were just changed — please try again." }, { status: 409 });
  }

  // On a local dev server (`next dev`) the address in use is fine for the
  // emailed link too, so emails work there without APP_URL. Deployed, the
  // request's host is the sender's to choose, so APP_URL is required.
  const base = appUrl() ?? (process.env.NODE_ENV === "development" ? requestOrigin(request) : null);
  const link = joinLink(base ?? requestOrigin(request), trainer.userId, code);
  let emailed = false;
  let emailProblem = null;
  if (!base) {
    console.error("Invite email not sent: APP_URL isn't set (or isn't https)");
    emailProblem = "Emails aren't set up yet, so send this link yourself.";
  } else {
    try {
      await sendInviteEmail({
        to: email,
        trainerName: trainer.name?.trim(),
        clientName: name,
        link,
        expiresAt: invite.expiresAt,
        replyTo: normaliseEmail(trainer.email) ?? undefined,
      });
      emailed = true;
    } catch (err) {
      console.error("Invite email failed", { to: email, error: err.name, message: err.message });
      emailProblem = "We couldn't send the email, so send this link yourself.";
    }
  }
  return NextResponse.json({ invite: inviteView(invite), link, emailed, emailProblem }, { status: 201 });
});
