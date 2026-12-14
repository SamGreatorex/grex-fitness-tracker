import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { PLANS, PLAN_KEYS, PROGRAMME_PACK, TRIAL_DAYS, formatPrice } from "./billing";

// Emails the app sends itself (sign-up and password codes are Cognito's).
// Sent through Amazon SES in eu-west-2 from EMAIL_FROM, default
// "Fit4 The Future <no-reply@f4tfonline.co.uk>" (the verified SES domain).
// The app's IAM role needs ses:SendEmail on that identity — see
// docs/ENV_SETUP.md.

const REGION = "eu-west-2"; // see src/lib/dynamo.js for why it's hardcoded
const FROM = process.env.EMAIL_FROM || "Fit4 The Future <no-reply@f4tfonline.co.uk>";

let client;
const ses = () => (client ??= new SESv2Client({ region: REGION }));

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Sends a PT's invite. Throws if SES refuses it. `replyTo`: the PT's own
// address, so a reply reaches them rather than the no-reply sender.
export async function sendInviteEmail({ to, trainerName, clientName, link, expiresAt, replyTo }) {
  const trainer = trainerName || "Your personal trainer";
  const hello = clientName ? `Hi ${clientName},` : "Hi,";
  const until = new Date(expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const subject = `${trainer} has invited you to Fit4 The Future Online`;
  const text = [
    hello,
    "",
    `${trainer} has invited you to train with them on Fit4 The Future Online. They'll set up your programmes, and you can run them and track your progress in the app. It's free for you — your trainer covers it.`,
    "",
    `Accept the invite: ${link}`,
    "",
    `Sign up (or sign in) with this email address. The invite works until ${until}.`,
    "",
    "If you weren't expecting this, you can ignore it.",
  ].join("\n");
  const html = `<p>${escapeHtml(hello)}</p>
<p>${escapeHtml(trainer)} has invited you to train with them on Fit4 The Future Online. They'll set up your programmes, and you can run them and track your progress in the app. It's free for you — your trainer covers it.</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 18px;background:#db2727;color:#fff;border-radius:999px;text-decoration:none;font-weight:600">Accept the invite</a></p>
<p>Sign up (or sign in) with this email address. The invite works until ${escapeHtml(until)}.</p>
<p style="color:#666">If you weren't expecting this, you can ignore it.</p>`;

  await send({ to, replyTo, subject, text, html });
}

const longDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

// Tells an in-person client their PT has released them and they're now on
// a free trial: what they keep, what the trial gives them, and what Basic
// and Pro add. Prices and features come from PLANS, so they stay in step.
// `appBase`: the site's address for the "Choose a plan" link (null → none).
export async function sendReleasedToTrialEmail({ to, clientName, trainerName, trialEndsAt, appBase }) {
  const trainer = trainerName || "Your personal trainer";
  const hello = clientName ? `Hi ${clientName},` : "Hi,";
  const until = trialEndsAt ? longDate(trialEndsAt) : null;
  const basic = PLANS[PLAN_KEYS.BASIC];
  const pro = PLANS[PLAN_KEYS.PRO];
  const link = appBase ? new URL("/subscribe", appBase).toString() : null;
  const subject = "You're now on a free trial of Fit4 The Future Online";

  const intro = `${trainer} has ended your in-person training, so you're no longer linked to them on Fit4 The Future Online. Your account is still open, and we've started a free ${TRIAL_DAYS}-day trial for you — no card needed.`;
  const keep = [
    "All the workouts you've logged and your progress are still in the app for you to look back on.",
    "Your programmes are now read only, so you can still see them and what you logged.",
    "Programmes you ran yourself can be made editable again from the programme's page — each one counts towards your plan's programme limit. Ones your trainer ran with you stay view only.",
  ];
  const trial = [
    "Build up to 5 programmes of your own and run them",
    "Log your workouts and track your progress",
    "Record your body measurements",
  ];
  const plans = [
    { name: basic.name, price: `${formatPrice(basic.pricePence)}/month`, points: ["Full access to the app", "Build up to 5 programmes", `Add ${PROGRAMME_PACK.programmes} more any time for ${formatPrice(PROGRAMME_PACK.pricePence)}`] },
    { name: pro.name, price: `${formatPrice(pro.pricePence)}/month`, points: ["Full access to the app", "Unlimited programmes", "Your own online personal trainer, who builds programmes for you", "Chat with your trainer in the app"] },
  ];
  const after = until
    ? `Your trial runs until ${until}. To keep using the app after that, choose Basic or Pro as an online member:`
    : "To keep using the app after your trial, choose Basic or Pro as an online member:";

  const text = [
    hello,
    "",
    intro,
    "",
    "What you keep",
    ...keep.map((k) => `- ${k}`),
    "",
    "On your free trial you can",
    ...trial.map((t) => `- ${t}`),
    "",
    after,
    ...plans.flatMap((p) => ["", `${p.name} — ${p.price}`, ...p.points.map((x) => `- ${x}`)]),
    "",
    ...(link ? [`Choose a plan: ${link}`, ""] : []),
    "Thanks for training with us.",
  ].join("\n");

  const list = (items) => `<ul style="margin:0 0 16px;padding-left:20px">${items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>`;
  const html = `<p>${escapeHtml(hello)}</p>
<p>${escapeHtml(intro)}</p>
<p style="margin-bottom:4px"><strong>What you keep</strong></p>
${list(keep)}
<p style="margin-bottom:4px"><strong>On your free trial you can</strong></p>
${list(trial)}
<p>${escapeHtml(after)}</p>
${plans.map((p) => `<p style="margin-bottom:4px"><strong>${escapeHtml(p.name)}</strong> — ${escapeHtml(p.price)}</p>${list(p.points)}`).join("\n")}
${link ? `<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 18px;background:#db2727;color:#fff;border-radius:999px;text-decoration:none;font-weight:600">Choose a plan</a></p>` : ""}
<p style="color:#666">Thanks for training with us.</p>`;

  await send({ to, subject, text, html });
}

// Tells an upgraded in-person client (they'd paid Basic's price for Pro
// with their trainer) that their PT has released them, so they're on Basic
// now — same price — and what changes. `renewsAt`: next renewal (null if
// they'd cancelled; then `endsAt` is when it ends).
export async function sendReleasedToBasicEmail({ to, clientName, trainerName, renewsAt, endsAt, appBase }) {
  const trainer = trainerName || "Your personal trainer";
  const hello = clientName ? `Hi ${clientName},` : "Hi,";
  const basic = PLANS[PLAN_KEYS.BASIC];
  const pro = PLANS[PLAN_KEYS.PRO];
  const link = appBase ? new URL("/billing", appBase).toString() : null;
  const subject = "Your Fit4 The Future Online plan is now Basic";

  const intro = `${trainer} has ended your in-person training, so you're no longer linked to them on Fit4 The Future Online. Your discounted Pro was for clients training with a PT, so you're now on ${basic.name} at the same price, ${formatPrice(basic.pricePence)}/month.`;
  const points = [
    "Your workouts, progress and measurements are all still here.",
    "Programmes you built yourself carry on as before. You can build up to 5 on Basic, and add 5 more any time for " +
      `${formatPrice(PROGRAMME_PACK.pricePence)}.`,
    "Programmes your trainer built are now read only. You can make the ones you ran yourself editable again from the programme's page (they count towards your 5); ones your trainer ran with you stay view only.",
    "Chat with your trainer has ended.",
    renewsAt ? `Your plan renews on ${longDate(renewsAt)} at ${formatPrice(basic.pricePence)}.` : `Your plan ends on ${longDate(endsAt)}, as you'd cancelled.`,
    `Want unlimited programmes and an online PT? ${pro.name} is ${formatPrice(pro.pricePence)}/month.`,
  ];

  const text = [hello, "", intro, "", ...points.map((p) => `- ${p}`), "", ...(link ? [`Manage your plan: ${link}`, ""] : []), "Thanks for training with us."].join("\n");
  const html = `<p>${escapeHtml(hello)}</p>
<p>${escapeHtml(intro)}</p>
<ul style="margin:0 0 16px;padding-left:20px">${points.map((p) => `<li>${escapeHtml(p)}</li>`).join("")}</ul>
${link ? `<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 18px;background:#db2727;color:#fff;border-radius:999px;text-decoration:none;font-weight:600">Manage your plan</a></p>` : ""}
<p style="color:#666">Thanks for training with us.</p>`;

  await send({ to, subject, text, html });
}

async function send({ to, replyTo, subject, text, html }) {
  await ses().send(
    new SendEmailCommand({
      FromEmailAddress: FROM,
      Destination: { ToAddresses: [to] },
      ...(replyTo && { ReplyToAddresses: [replyTo] }),
      Content: {
        Simple: {
          Subject: { Data: subject, Charset: "UTF-8" },
          Body: { Text: { Data: text, Charset: "UTF-8" }, Html: { Data: html, Charset: "UTF-8" } },
        },
      },
    })
  );
}
