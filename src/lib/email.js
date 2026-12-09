import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";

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
