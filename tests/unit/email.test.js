import { beforeEach, describe, expect, it, vi } from "vitest";

// The invite email handed to SES. The SES client is stubbed: what's under
// test is what would be sent.
const sent = [];
vi.mock("@aws-sdk/client-sesv2", () => ({
  SESv2Client: vi.fn(function () {
    this.send = vi.fn(async (command) => sent.push(command.input));
  }),
  SendEmailCommand: vi.fn(function (input) {
    this.input = input;
  }),
}));

import { sendInviteEmail } from "../../src/lib/email";

const base = {
  to: "sam@example.com",
  trainerName: "Jo",
  clientName: "Sam",
  link: "https://www.f4tfonline.co.uk/join?pt=pt1&code=abc",
  expiresAt: "2026-12-07T00:00:00.000Z",
};

beforeEach(() => {
  sent.length = 0;
});

describe("sendInviteEmail", () => {
  it("sends the join link from the app's sender to the invitee", async () => {
    await sendInviteEmail({ ...base, replyTo: "jo@example.com" });
    expect(sent).toHaveLength(1);
    const [email] = sent;
    expect(email.FromEmailAddress).toBe("Fit4 The Future <no-reply@f4tfonline.co.uk>");
    expect(email.Destination).toEqual({ ToAddresses: ["sam@example.com"] });
    expect(email.ReplyToAddresses).toEqual(["jo@example.com"]);
    expect(email.Content.Simple.Subject.Data).toBe("Jo has invited you to Fit4 The Future");
    expect(email.Content.Simple.Body.Text.Data).toContain(base.link);
    expect(email.Content.Simple.Body.Html.Data).toContain(`href="${base.link.replace(/&/g, "&amp;")}"`);
  });

  it("leaves out Reply-To when there's no trainer address", async () => {
    await sendInviteEmail(base);
    expect(sent[0].ReplyToAddresses).toBeUndefined();
  });

  it("escapes names in the HTML", async () => {
    await sendInviteEmail({ ...base, clientName: "<b>Sam</b>" });
    expect(sent[0].Content.Simple.Body.Html.Data).toContain("Hi &lt;b&gt;Sam&lt;/b&gt;,");
  });
});
