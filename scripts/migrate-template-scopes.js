#!/usr/bin/env node
// Gives every programme template saved before template scopes existed a
// templateScope: "global" if an admin made it (so every user and trainer
// keeps seeing it), otherwise "trainer" (only its creator — and admins —
// see it). Until this runs, the app reads a template with no scope as
// "trainer". Admins can promote any trainer template to global in the app.
//
// Only templates with no templateScope are touched (a conditional update),
// so it's safe to re-run.
//
// Usage (dry run by default — lists what it would change, changes nothing):
//   node scripts/migrate-template-scopes.js dev            # dry run on the dev tables
//   node scripts/migrate-template-scopes.js prod           # dry run on the prod tables
//   node scripts/migrate-template-scopes.js dev --apply    # write the scopes
// Uses your AWS credentials (AWS_PROFILE, e.g. sam-personal).

const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { BatchGetCommand, DynamoDBDocumentClient, ScanCommand, UpdateCommand } = require("@aws-sdk/lib-dynamodb");

const REGION = "eu-west-2";
const TABLES = {
  dev: { programs: "grex-fitness-tracker-dev-programs", users: "grex-fitness-tracker-dev-users" },
  prod: { programs: "grex-fitness-tracker-programs", users: "grex-fitness-tracker-users" },
};

async function scanAll(ddb, params) {
  const items = [];
  let ExclusiveStartKey;
  do {
    const page = await ddb.send(new ScanCommand({ ...params, ExclusiveStartKey }));
    items.push(...(page.Items ?? []));
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

async function rolesById(ddb, table, userIds) {
  const roles = {};
  for (let i = 0; i < userIds.length; i += 100) {
    const keys = userIds.slice(i, i + 100).map((userId) => ({ userId }));
    let request = { [table]: { Keys: keys, ProjectionExpression: "userId, #role", ExpressionAttributeNames: { "#role": "role" } } };
    while (request && Object.keys(request).length) {
      const res = await ddb.send(new BatchGetCommand({ RequestItems: request }));
      for (const u of res.Responses?.[table] ?? []) roles[u.userId] = u.role;
      request = res.UnprocessedKeys;
    }
  }
  return roles;
}

async function main() {
  const env = process.argv[2];
  const apply = process.argv.includes("--apply");
  const tables = TABLES[env];
  if (!tables) {
    console.error("Usage: node scripts/migrate-template-scopes.js <dev|prod> [--apply]");
    process.exit(1);
  }
  const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({ region: REGION }));

  const templates = await scanAll(ddb, {
    TableName: tables.programs,
    ProjectionExpression: "programId, #name, createdBy, createdByName",
    FilterExpression: "isTemplate = :t AND attribute_not_exists(templateScope)",
    ExpressionAttributeNames: { "#name": "name" },
    ExpressionAttributeValues: { ":t": true },
  });
  const roles = await rolesById(ddb, tables.users, [...new Set(templates.map((t) => t.createdBy).filter(Boolean))]);

  console.log(`${tables.programs}: ${templates.length} template(s) with no scope${apply ? "" : " (dry run — nothing changed)"}`);
  const plan = templates.map((t) => ({ ...t, scope: roles[t.createdBy] === "admin" ? "global" : "trainer" }));
  for (const t of plan) console.log(`  ${t.name} (by ${t.createdByName ?? t.createdBy ?? "unknown"}) → ${t.scope}`);
  if (!apply || plan.length === 0) return;

  let changed = 0;
  for (const t of plan) {
    try {
      await ddb.send(
        new UpdateCommand({
          TableName: tables.programs,
          Key: { programId: t.programId },
          UpdateExpression: "SET templateScope = :scope",
          ConditionExpression: "attribute_exists(programId) AND attribute_not_exists(templateScope)",
          ExpressionAttributeValues: { ":scope": t.scope },
        })
      );
      changed++;
    } catch (err) {
      if (err.name !== "ConditionalCheckFailedException") throw err;
      console.log(`  skipped ${t.name}: changed meanwhile`);
    }
  }
  console.log(`Updated ${changed} template(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
