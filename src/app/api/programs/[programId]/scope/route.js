import { NextResponse } from "next/server";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLES } from "../../../../../lib/dynamo";
import { getRequestUser } from "../../../../../lib/users";
import { ROLES } from "../../../../../lib/profile";
import { TEMPLATE_SCOPES, getProgram } from "../../../../../lib/programs";
import { withLogging } from "../../../../../lib/apiHandler";

export const dynamic = "force-dynamic";

// Admins only: { scope: "global" } promotes a trainer's template so every
// user and trainer can use it (only admins can edit it from then on);
// { scope: "trainer" } hands it back to just its creator. Programmes already
// started from it are unaffected either way.
export const PUT = withLogging("PUT /api/programs/[programId]/scope", async (request, { params }) => {
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== ROLES.ADMIN) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { programId } = await params;
  const program = await getProgram(programId);
  if (!program?.isTemplate) return NextResponse.json({ error: "Template not found" }, { status: 404 });

  const { scope } = await request.json();
  if (!Object.values(TEMPLATE_SCOPES).includes(scope)) {
    return NextResponse.json({ error: `scope must be "global" or "trainer"` }, { status: 400 });
  }

  const now = new Date().toISOString();
  const promoting = scope === TEMPLATE_SCOPES.GLOBAL;
  const result = await ddb.send(
    new UpdateCommand({
      TableName: TABLES.programs,
      Key: { programId },
      UpdateExpression: promoting
        ? "SET templateScope = :scope, updatedAt = :now, promotedAt = :now, promotedBy = :by"
        : "SET templateScope = :scope, updatedAt = :now REMOVE promotedAt, promotedBy",
      ConditionExpression: "attribute_exists(programId)",
      ExpressionAttributeValues: {
        ":scope": scope,
        ":now": now,
        ...(promoting ? { ":by": user.userId } : {}),
      },
      ReturnValues: "ALL_NEW",
    })
  );
  return NextResponse.json({ program: result.Attributes });
});
