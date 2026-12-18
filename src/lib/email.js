import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { AUDIENCES, PLANS, PLAN_KEYS, PLAN_ORDER, PROGRAMME_PACK, TRIAL_DAYS, formatPrice } from "./billing";
import { appUrl } from "./invites";

// Emails the app sends itself (sign-up and password codes are Cognito's).
// Sent through Amazon SES in eu-west-2 from EMAIL_FROM, default
// "Fit4 The Future <no-reply@f4tfonline.co.uk>" (the verified SES domain).
// The app's IAM role needs ses:SendEmail on that identity — see
// docs/ENV_SETUP.md.

const REGION = "eu-west-2"; // see src/lib/dynamo.js for why it's hardcoded
const FROM = process.env.EMAIL_FROM || "Fit4 The Future <no-reply@f4tfonline.co.uk>";

let client;
const ses = () => (client ??= new SESv2Client({ region: REGION }));

// The logo at the top of every email. Email clients fetch it from the live
// site, so a local or unset APP_URL (which they can't reach) uses the
// public site's copy. The dark-text version, on a white panel, so it shows
// the same in dark-mode mail apps too.
const LOGO_PATH = "/f4tf-logo-light.png";
const PUBLIC_SITE = "https://www.f4tfonline.co.uk";
function logoUrl() {
  const base = appUrl();
  const reachable = base && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(base);
  return new URL(LOGO_PATH, reachable ? base : PUBLIC_SITE).toString();
}

// Wraps an email's HTML body: a centred, white, 600px-wide column with the
// logo centred at the top.
function layout(html) {
  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#f3f3f1">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f3f1">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:12px">
<tr><td align="center" style="padding:28px 24px 8px;background:#ffffff;border-radius:12px 12px 0 0">
<img src="${escapeHtml(logoUrl())}" width="180" height="120" alt="Fit4 The Future Online" style="display:block;margin:0 auto;width:180px;height:auto;border:0;outline:none;text-decoration:none">
</td></tr>
<tr><td style="padding:8px 28px 28px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a18">
${html}
</td></tr>
</table>
</td></tr>
</table>
</body></html>`;
}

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
// `trainerClosed`: released because their trainer's account was
// deactivated (unpaid) rather than by the trainer.
export async function sendReleasedToTrialEmail({ to, clientName, trainerName, trialEndsAt, appBase, trainerClosed = false }) {
  const trainer = trainerName || "Your personal trainer";
  const hello = clientName ? `Hi ${clientName},` : "Hi,";
  const until = trialEndsAt ? longDate(trialEndsAt) : null;
  const basic = PLANS[PLAN_KEYS.BASIC];
  const pro = PLANS[PLAN_KEYS.PRO];
  const link = appBase ? new URL("/subscribe", appBase).toString() : null;
  const subject = "You're now on a free trial of Fit4 The Future Online";

  const intro = trainerClosed
    ? `${trainer}'s trainer account on Fit4 The Future Online has closed, so they no longer cover your plan and you're no longer linked to them in the app. Your account is still open, and we've started a free ${TRIAL_DAYS}-day trial for you — no card needed.`
    : `${trainer} has ended your in-person training, so you're no longer linked to them on Fit4 The Future Online. Your account is still open, and we've started a free ${TRIAL_DAYS}-day trial for you — no card needed.`;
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

const button = (href, label) =>
  `<p><a href="${escapeHtml(href)}" style="display:inline-block;padding:10px 18px;background:#db2727;color:#fff;border-radius:999px;text-decoration:none;font-weight:600">${escapeHtml(label)}</a></p>`;

// A plain email: greeting, intro paragraph, bullet points, optional button.
async function sendSimple({ to, clientName, subject, intro, points, link, linkLabel }) {
  const hello = clientName ? `Hi ${clientName},` : "Hi,";
  const text = [hello, "", intro, "", ...points.map((p) => `- ${p}`), "", ...(link ? [`${linkLabel}: ${link}`, ""] : []), "Thanks for training with us."].join("\n");
  const html = `<p>${escapeHtml(hello)}</p>
<p>${escapeHtml(intro)}</p>
<ul style="margin:0 0 16px;padding-left:20px">${points.map((p) => `<li>${escapeHtml(p)}</li>`).join("")}</ul>
${link ? button(link, linkLabel) : ""}
<p style="color:#666">Thanks for training with us.</p>`;
  await send({ to, subject, text, html });
}

// Tells an upgraded in-person client that their trainer's account has
// closed: they keep Pro with your trainer (without a trainer) until `endsAt`,
// then need to choose Basic or Pro at the full price to carry on.
export async function sendTrainerClosedUpgradeEmail({ to, clientName, trainerName, endsAt, appBase }) {
  const trainer = trainerName || "Your personal trainer";
  const basic = PLANS[PLAN_KEYS.BASIC];
  const pro = PLANS[PLAN_KEYS.PRO];
  const until = endsAt ? longDate(endsAt) : "the end of the month you've paid for";
  await sendSimple({
    to,
    clientName,
    subject: "Your trainer's account on Fit4 The Future Online has closed",
    intro: `${trainer}'s trainer account on Fit4 The Future Online has closed, so you're no longer linked to them in the app. You keep your upgraded plan until ${until}, and it won't renew.`,
    points: [
      "Your workouts, progress, measurements and the programmes you built yourself are all still here.",
      "Programmes your trainer built are now read only. You can make the ones you ran yourself editable again from the programme's page; ones your trainer ran with you stay view only.",
      "Chat with your trainer has ended.",
      `The discounted price was for clients training with a PT. To keep using the app after ${until}, choose ${basic.name} (${formatPrice(basic.pricePence)}/month, up to 5 programmes) or ${pro.name} (${formatPrice(pro.pricePence)}/month, unlimited programmes and an online PT).`,
    ],
    link: appBase ? new URL("/billing", appBase).toString() : null,
    linkLabel: "Choose a plan",
  });
}

// Tells someone their free trial has ended: what they keep, and the plans
// to choose from (prices from PLANS). `trainer`: it was the trainer trial,
// so the trainer tiers are offered instead.
export async function sendTrialEndedEmail({ to, name, trainer = false, endedAt, appBase }) {
  const on = endedAt ? ` on ${longDate(endedAt)}` : "";
  const basic = PLANS[PLAN_KEYS.BASIC];
  const pro = PLANS[PLAN_KEYS.PRO];
  const tiers = PLAN_ORDER[AUDIENCES.TRAINER].map((k) => PLANS[k]).filter((p) => p.pricePence > 0);
  const points = trainer
    ? [
        "Your account, programmes and templates are all still here.",
        ...tiers.map((p) => `${p.name} — ${formatPrice(p.pricePence)}/month, up to ${p.clientLimit} in-person clients`)
      ]
    : [
        "Your workouts, progress, measurements and programmes are all still here.",
        `${basic.name} — ${formatPrice(basic.pricePence)}/month: full access and up to 5 programmes of your own (add 5 more any time for ${formatPrice(PROGRAMME_PACK.pricePence)}).`,
        `${pro.name} — ${formatPrice(pro.pricePence)}/month: unlimited programmes, your own online personal trainer, and chat with them in the app.`,
      ];
  await sendSimple({
    to,
    clientName: name,
    subject: trainer ? "Your Fit4 The Future Online trainer trial has ended" : "Your Fit4 The Future Online free trial has ended",
    intro: trainer
      ? `Your free trainer trial ended${on}. Choose a trainer plan to keep using Trainer mode:`
      : `Your free trial ended${on}. To keep using the app, choose a plan:`,
    points,
    link: appBase ? new URL(trainer ? "/subscribe?for=trainer" : "/subscribe", appBase).toString() : null,
    linkLabel: "Choose a plan",
  });
}

// Tells someone their monthly renewal was declined. `backToInPerson`: an
// upgraded in-person client, who's back on the free in-person plan rather
// than losing access.
export async function sendPaymentFailedEmail({ to, name, planName, backToInPerson, appBase }) {
  const plan = planName || "plan";
  await sendSimple({
    to,
    clientName: name,
    subject: backToInPerson ? `Your ${plan} payment didn't go through` : "Your Fit4 The Future Online plan has expired",
    intro: backToInPerson
      ? `We couldn't take this month's payment for ${plan}, so you're back on the free in-person plan your trainer covers.`
      : `We couldn't take this month's payment for your ${plan} plan, so it has expired and you can't use the app until it's paid.`,
    points: backToInPerson
      ? [
          "You're still with your trainer, and your workouts, progress and programmes are all still here.",
          "Upgrade again from Plan & billing whenever you like.",
        ]
      : [
          "Your workouts, progress and programmes are all still here.",
          "Update your card on Plan & billing and we'll take the payment straight away, or choose a different plan.",
        ],
    link: appBase ? new URL("/billing", appBase).toString() : null,
    linkLabel: backToInPerson ? "Plan & billing" : "Update your card",
  });
}

// Tells someone their (non-trial) plan has ended — a cancelled plan that ran
// out, an upgrade that ended when their trainer's account closed, or an
// in-person client left without a trainer — and what to choose to carry on.
export async function sendPlanEndedEmail({ to, name, planName, trainer = false, endedAt, appBase }) {
  const on = endedAt ? ` on ${longDate(endedAt)}` : "";
  const basic = PLANS[PLAN_KEYS.BASIC];
  const pro = PLANS[PLAN_KEYS.PRO];
  const tiers = PLAN_ORDER[AUDIENCES.TRAINER].map((k) => PLANS[k]).filter((p) => p.pricePence > 0);
  await sendSimple({
    to,
    clientName: name,
    subject: "Your Fit4 The Future Online plan has expired",
    intro: `Your ${planName ? `${planName} plan` : "plan"} ended${on}, so you can't use the app until you choose a plan. Your account is still open.`,
    points: trainer
      ? [
          "Your account, programmes and templates are all still here.",
          ...tiers.map((p) => `${p.name} — ${formatPrice(p.pricePence)}/month, up to ${p.clientLimit} in-person clients`),
        ]
      : [
          "Your workouts, progress, measurements and programmes are all still here.",
          `${basic.name} — ${formatPrice(basic.pricePence)}/month: full access and up to 5 programmes of your own.`,
          `${pro.name} — ${formatPrice(pro.pricePence)}/month: unlimited programmes, your own online personal trainer, and chat with them in the app.`,
        ],
    link: appBase ? new URL(trainer ? "/subscribe?for=trainer" : "/subscribe", appBase).toString() : null,
    linkLabel: "Choose a plan",
  });
}

// Warns a PT whose plan has ended unpaid that their clients will be
// released on `graceEndsAt` unless they pay before then.
export async function sendTrainerGraceWarningEmail({ to, trainerName, endedAt, graceEndsAt, clientCount, appBase }) {
  const by = longDate(graceEndsAt);
  const clients = `${clientCount} client${clientCount === 1 ? "" : "s"}`;
  await sendSimple({
    to,
    clientName: trainerName,
    subject: `Action needed: your clients will be released on ${by}`,
    intro: `Your trainer plan on Fit4 The Future Online ended on ${longDate(endedAt)} without payment. Your ${clients} can keep using the app until ${by}.`,
    points: [
      `Choose a trainer plan before ${by} to keep your account and all your clients.`,
      `If we haven't received payment by then, your trainer account will be deactivated and all your clients released. In-person clients will move to a free trial, and clients who upgraded will keep their plan until it ends and then need to pay for their own.`,
      "You and your clients can keep using the app until then, but you can't add new clients until you've paid.",
    ],
    link: appBase ? new URL("/subscribe", appBase).toString() : null,
    linkLabel: "Choose a trainer plan",
  });
}

// Tells a PT their account has been deactivated for non-payment and how
// many clients were released.
export async function sendTrainerDeactivatedEmail({ to, trainerName, releasedCount, appBase }) {
  await sendSimple({
    to,
    clientName: trainerName,
    subject: "Your Fit4 The Future Online trainer account has been deactivated",
    intro: `We didn't receive payment for your trainer plan, so your trainer account has been deactivated and ${releasedCount} client${releasedCount === 1 ? " has" : "s have"} been released.`,
    points: [
      "Your released clients have been emailed. They're no longer linked to you, and your pending invites have been cancelled.",
      "You can still sign in. Choose a trainer plan to reactivate your account — you'd then need to invite or take on your clients again.",
    ],
    link: appBase ? new URL("/subscribe", appBase).toString() : null,
    linkLabel: "Reactivate your account",
  });
}

// Tells a trainer that a member has just joined Pro without a trainer, so
// one of them can take them on from Trainer mode (first come, first served).
export async function sendNewProMemberEmail({ to, trainerName, memberName, appBase }) {
  const who = memberName || "A new member";
  await sendSimple({
    to,
    clientName: trainerName,
    subject: `${who} has joined Pro and needs a trainer`,
    intro: `${who} has just joined Pro on Fit4 The Future Online and hasn't got a personal trainer yet.`,
    points: [
      "Open Trainer mode and find them under Available, then click Take on to become their trainer.",
      "Every trainer gets this email — whoever takes them on first becomes their trainer.",
    ],
    link: appBase ? new URL("/trainer", appBase).toString() : null,
    linkLabel: "Open Trainer mode",
  });
}

// "today" / "1 day" / "5 days" since `since`.
function waitedFor(since, now) {
  const days = Math.floor((now - new Date(since).getTime()) / 86_400_000);
  return days < 1 ? "since today" : `${days} day${days === 1 ? "" : "s"}`;
}

// The daily list for a trainer of Pro members still waiting for a trainer:
// `members` [{ name, since }], longest waiting first.
export async function sendUnassignedMembersEmail({ to, trainerName, members, now = Date.now(), appBase }) {
  const count = `${members.length} Pro member${members.length === 1 ? "" : "s"}`;
  await sendSimple({
    to,
    clientName: trainerName,
    subject: `${count} waiting for a trainer`,
    intro: `${count} on Fit4 The Future Online ${members.length === 1 ? "is" : "are"} still waiting for a personal trainer:`,
    points: [
      ...members.map((m) => `${m.name || "A member"} — waiting ${waitedFor(m.since, now)} (since ${longDate(m.since)})`),
      "Open Trainer mode and click Take on next to anyone you can train.",
    ],
    link: appBase ? new URL("/trainer", appBase).toString() : null,
    linkLabel: "Open Trainer mode",
  });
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
          Body: { Text: { Data: text, Charset: "UTF-8" }, Html: { Data: layout(html), Charset: "UTF-8" } },
        },
      },
    })
  );
}
