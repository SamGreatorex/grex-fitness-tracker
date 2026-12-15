import { NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "crypto";
import { runBillingJob } from "../../../../lib/billingJob";
import { withLogging } from "../../../../lib/apiHandler";

export const dynamic = "force-dynamic";

// The daily billing job (see lib/billingJob.js), called by the scheduled
// Lambda in aws/template.yml with the shared secret in `x-cron-secret`.
// CRON_SECRET must be set (Amplify environment variables); without it the
// route is switched off.
function authorised(request) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("x-cron-secret");
  if (!secret || secret.length < 32 || !given) return false;
  // Compare hashes so the lengths always match.
  const hash = (s) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(secret), hash(given));
}

export const POST = withLogging("POST /api/cron/billing", async (request) => {
  if (!authorised(request)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const summary = await runBillingJob();
  const { users, ...totals } = summary;
  console.info("Billing job finished", totals);
  return NextResponse.json(summary);
});
