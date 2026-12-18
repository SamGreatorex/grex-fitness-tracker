import { NextResponse } from "next/server";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLES } from "../../../../../lib/dynamo";
import { getRequestUser } from "../../../../../lib/users";
import { getProgram, listProgramsForOwner } from "../../../../../lib/programs";
import { isReadOnly, isTrainerLed } from "../../../../../lib/programLead";
import { programmeAllowance, requireAccess } from "../../../../../lib/subscriptions";
import { accessFor, isInPerson } from "../../../../../lib/billing";
import { withLogging } from "../../../../../lib/apiHandler";

export const dynamic = "force-dynamic";

// Makes one of the caller's read-only programmes editable again (see
// isReadOnly in programLead.js) — only a user-led one, and only within their
// plan's programme limit: once adopted it counts as one they built. It can
// then be run, edited and deleted like their own build.
export const POST = withLogging("POST /api/programs/[programId]/unlock", async (request, { params }) => {
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { programId } = await params;
  const program = await getProgram(programId);
  if (!program || program.isTemplate || program.ownerUserId !== user.userId) {
    return NextResponse.json({ error: "Program not found" }, { status: 404 });
  }
  if (!isReadOnly(program)) return NextResponse.json({ error: "This programme is already editable." }, { status: 400 });
  if (isTrainerLed(program)) {
    return NextResponse.json({ error: "Programmes your trainer ran with you stay view only." }, { status: 403 });
  }

  const denied = requireAccess(user);
  if (denied) return denied;
  if (isInPerson(accessFor(user).plan)) {
    return NextResponse.json({ error: "Your trainer builds your programmes — ask them for a new one, or upgrade on the Plan & billing page to build your own." }, { status: 403 });
  }
  const { limit, used } = programmeAllowance(user, await listProgramsForOwner(user.userId));
  if (limit != null && used >= limit) {
    return NextResponse.json(
      {
        error: `You already have ${used} of your ${limit} programmes. Add 5 more for £20 or move to Pro for unlimited.`,
        code: "programme_limit",
      },
      { status: 402 }
    );
  }

  const now = new Date().toISOString();
  try {
    const { Attributes } = await ddb.send(
      new UpdateCommand({
        TableName: TABLES.programs,
        Key: { programId },
        UpdateExpression: "SET adoptedAt = :now, updatedAt = :now REMOVE readOnly, readOnlyAt, readOnlyReason",
        ConditionExpression: "readOnly = :true AND ownerUserId = :owner",
        ExpressionAttributeValues: { ":now": now, ":true": true, ":owner": user.userId },
        ReturnValues: "ALL_NEW",
      })
    );
    return NextResponse.json({ program: Attributes });
  } catch (err) {
    if (err.name === "ConditionalCheckFailedException") {
      return NextResponse.json({ error: "This programme is already editable." }, { status: 409 });
    }
    throw err;
  }
});
