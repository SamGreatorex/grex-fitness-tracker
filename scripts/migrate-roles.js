#!/usr/bin/env node
// Rewrites the old "basic" and "client" roles to "user" in a users table.
// There are three roles now — user, pt, admin — and what a user can do
// comes from their plan (see src/lib/profile.js). The app already reads the
// old values as "user"; this just tidies the data.
//
// Only the `role` attribute changes, and only on rows that still have an
// old value when written (a conditional update), so it's safe to re-run.
//
// Usage (dry run by default — lists what it would change, changes nothing):
//   node scripts/migrate-roles.js dev             # dry run on grex-fitness-tracker-dev-users
//   node scripts/migrate-roles.js prod            # dry run on grex-fitness-tracker-users
//   node scripts/migrate-roles.js dev --apply     # rewrite them
// Uses your AWS credentials (AWS_PROFILE, e.g. sam-personal).

const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient, ScanCommand, UpdateCommand } = require("@aws-sdk/lib-dynamodb");

const REGION = "eu-west-2";
const TABLES = { dev: "grex-fitness-tracker-dev-users", prod: "grex-fitness-tracker-users" };

async function main() {
  const env = process.argv[2];
  const apply = process.argv.includes("--apply");
  const table = TABLES[env];
  if (!table) {
    console.error("Usage: node scripts/migrate-roles.js <dev|prod> [--apply]");
    process.exit(1);
  }
  const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({ region: REGION }));

  const rows = [];
  let ExclusiveStartKey;
  do {
    const page = await ddb.send(
      new ScanCommand({
        TableName: table,
        ProjectionExpression: "userId, email, #role",
        FilterExpression: "#role IN (:basic, :client)",
        ExpressionAttributeNames: { "#role": "role" },
        ExpressionAttributeValues: { ":basic": "basic", ":client": "client" },
        ExclusiveStartKey,
      })
    );
    rows.push(...(page.Items ?? []));
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);

  console.log(`${table}: ${rows.length} row(s) with an old role${apply ? "" : " (dry run — nothing changed)"}`);
  for (const r of rows) console.log(`  ${r.email ?? r.userId}: ${r.role} → user`);
  if (!apply || rows.length === 0) return;

  let changed = 0;
  for (const r of rows) {
    try {
      await ddb.send(
        new UpdateCommand({
          TableName: table,
          Key: { userId: r.userId },
          UpdateExpression: "SET #role = :user",
          ConditionExpression: "#role IN (:basic, :client)",
          ExpressionAttributeNames: { "#role": "role" },
          ExpressionAttributeValues: { ":user": "user", ":basic": "basic", ":client": "client" },
        })
      );
      changed++;
    } catch (err) {
      if (err.name !== "ConditionalCheckFailedException") throw err;
      console.log(`  skipped ${r.email ?? r.userId}: role changed meanwhile`);
    }
  }
  console.log(`Updated ${changed} row(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
