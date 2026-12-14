import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLES } from "../../../lib/dynamo";
import { getRequestUser } from "../../../lib/users";
import { ROLES } from "../../../lib/profile";
import {
  TEMPLATE_SCOPES,
  canManageUser,
  isProgramManager,
  listAllPrograms,
  listProgramsForOwner,
  listTemplatesFor,
  normaliseProgramInput,
} from "../../../lib/programs";
import { PROGRAM_LEADS } from "../../../lib/programLead";
import { programmeAllowance, requireAccess } from "../../../lib/subscriptions";
import { withLogging } from "../../../lib/apiHandler";
import { accessFor, isInPerson } from "../../../lib/billing";

// Every response here is per-user data pulled fresh from DynamoDB/S3 — it
// must never be cached by CloudFront (Amplify Hosting sits behind it), or
// one user's stale response can get served to everyone after that.
export const dynamic = "force-dynamic";

// Default: the caller's own programmes.
// ?userId=X — a client's programmes (their PT, or an admin).
// ?scope=templates — the templates the caller may see: global ones for
//   everyone, plus a PT's own; every template for admins.
// ?scope=all — every programme (admins only; used by the exercise library's
//   "used in" view).
export const GET = withLogging("GET /api/programs", async (request) => {
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);

  if (searchParams.get("scope") === "templates") {
    return NextResponse.json({ programs: await listTemplatesFor(user) });
  }

  if (searchParams.get("scope") === "all") {
    if (user.role !== ROLES.ADMIN) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ programs: await listAllPrograms() });
  }

  const ownerUserId = searchParams.get("userId") || user.userId;
  if (ownerUserId !== user.userId && !(await canManageUser(user, ownerUserId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  return NextResponse.json({ programs: await listProgramsForOwner(ownerUserId) });
});

// A PT or admin saves a template (no owner) with { isTemplate: true, ...fields }.
// An admin's is global (shared with everyone); a PT's is theirs alone.
// A PT creates a programme for one of their clients (admins: anyone): { ownerUserId, name, goal,
// ledBy ("user" | "trainer"), durationWeeks, days: [{ label, subtitle, exercises: [{ name, targetSets,
// targetReps, restSeconds }] }] }.
// Anyone can create a programme for themselves (ownerUserId omitted or their
// own userId); it's always user-led unless they're an admin training themselves.
export const POST = withLogging("POST /api/programs", async (request) => {
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const isTemplate = body.isTemplate === true;
  const ownerUserId = isTemplate ? null : body.ownerUserId || user.userId;
  const forSelf = ownerUserId === user.userId;
  const managesOwner = !isTemplate && (await canManageUser(user, ownerUserId));

  if (isTemplate) {
    if (!isProgramManager(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  } else if (!forSelf) {
    const { Item: owner } = await ddb.send(new GetCommand({ TableName: TABLES.users, Key: { userId: ownerUserId } }));
    // Not-your-client reads the same as not-found, so PTs can't probe for
    // other PTs' clients.
    if (!owner || !managesOwner) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }
  }

  // Building for yourself needs an active plan, within its programme limit
  // (5 on the trial and Basic, plus any packs bought; Pro is unlimited).
  if (forSelf) {
    const denied = requireAccess(user);
    if (denied) return denied;
    // In-person clients run what their PT builds (their plan allows none of their own).
    if (isInPerson(accessFor(user).plan)) {
      return NextResponse.json(
        { error: "Your trainer builds your programmes — ask them for a new one, or upgrade on the Plan & billing page to build your own.", code: "in_person_client" },
        { status: 403 }
      );
    }
    const { limit, used } = programmeAllowance(user, await listProgramsForOwner(user.userId));
    if (limit != null && used >= limit) {
      return NextResponse.json(
        {
          error: `You've built ${used} of your ${limit} programmes. Add 5 more for £20 or move to Pro for unlimited.`,
          code: "programme_limit",
        },
        { status: 402 }
      );
    }
  }

  const { program: fields, error } = normaliseProgramInput(body, null, { userId: user.userId });
  if (error) return NextResponse.json({ error }, { status: 400 });
  if (forSelf && !managesOwner) fields.ledBy = PROGRAM_LEADS.USER;

  const now = new Date().toISOString();
  const program = {
    programId: randomUUID(),
    // Templates have no owner, which keeps them out of OwnerIndex (and so
    // out of every client's programme list).
    ...(isTemplate
      ? {
          isTemplate: true,
          templateScope: user.role === ROLES.ADMIN ? TEMPLATE_SCOPES.GLOBAL : TEMPLATE_SCOPES.TRAINER,
        }
      : { ownerUserId }),
    ...fields,
    createdBy: user.userId,
    createdByName: user.name || user.email,
    createdAt: now,
    updatedAt: now,
  };

  await ddb.send(new PutCommand({ TableName: TABLES.programs, Item: program }));
  return NextResponse.json({ program }, { status: 201 });
});
