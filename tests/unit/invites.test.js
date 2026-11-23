import { afterEach, describe, expect, it, vi } from "vitest";
import {
  INVITE_DAYS,
  appUrl,
  findInviteByCode,
  inviteView,
  isExpired,
  joinLink,
  newInvite,
  normaliseEmail,
  pendingInvites,
} from "../../src/lib/invites";

const NOW = Date.parse("2026-06-15T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("normaliseEmail", () => {
  it("lower-cases and trims a valid address", () => {
    expect(normaliseEmail("  Sam@Example.COM ")).toBe("sam@example.com");
  });

  it("rejects anything that isn't an address", () => {
    for (const bad of ["", "sam", "sam@", "@example.com", "sam@example", "a b@example.com", null, 42]) {
      expect(normaliseEmail(bad)).toBeNull();
    }
  });
});

describe("invites", () => {
  it("expire after 14 days and store only a hash of the code", () => {
    const { invite, code } = newInvite({ email: "sam@example.com", name: "Sam" }, NOW);

    expect(invite).toMatchObject({ email: "sam@example.com", name: "Sam", invitedAt: new Date(NOW).toISOString() });
    expect(invite.expiresAt).toBe(new Date(NOW + INVITE_DAYS * DAY).toISOString());
    expect(JSON.stringify(invite)).not.toContain(code);
    expect(isExpired(invite, NOW + INVITE_DAYS * DAY - 1)).toBe(false);
    expect(isExpired(invite, NOW + INVITE_DAYS * DAY)).toBe(true);
  });

  it("are found by their code, and only their code", () => {
    const a = newInvite({ email: "a@example.com" }, NOW);
    const b = newInvite({ email: "b@example.com" }, NOW);
    const pt = { clientInvites: [a.invite, b.invite] };

    expect(findInviteByCode(pt, b.code)).toEqual({ invite: b.invite, index: 1 });
    expect(findInviteByCode(pt, a.code.slice(0, -1) + (a.code.endsWith("A") ? "B" : "A"))).toBeNull();
    expect(findInviteByCode(pt, "short")).toBeNull();
    expect(findInviteByCode(pt, null)).toBeNull();
    expect(findInviteByCode({}, a.code)).toBeNull();
  });

  it("lists only those that haven't expired", () => {
    const fresh = newInvite({ email: "a@example.com" }, NOW).invite;
    const old = newInvite({ email: "b@example.com" }, NOW - 20 * DAY).invite;
    expect(pendingInvites({ clientInvites: [fresh, old] }, NOW)).toEqual([fresh]);
  });

  it("never shows the PT the code hash", () => {
    const { invite } = newInvite({ email: "a@example.com" }, NOW);
    expect(inviteView(invite)).toEqual({ id: invite.id, email: "a@example.com", name: null, invitedAt: invite.invitedAt, expiresAt: invite.expiresAt });
  });
});

describe("join links", () => {
  it("point at /join with the PT and code", () => {
    expect(joinLink("https://f4tfonline.co.uk", "pt 1", "abc")).toBe("https://f4tfonline.co.uk/join?pt=pt+1&code=abc");
  });

  it("only use an https APP_URL (or localhost) for emails", () => {
    vi.stubEnv("APP_URL", "https://f4tfonline.co.uk/some/path");
    expect(appUrl()).toBe("https://f4tfonline.co.uk");
    vi.stubEnv("APP_URL", "http://localhost:3000");
    expect(appUrl()).toBe("http://localhost:3000");
    vi.stubEnv("APP_URL", "http://f4tfonline.co.uk");
    expect(appUrl()).toBeNull();
    vi.stubEnv("APP_URL", "not a url");
    expect(appUrl()).toBeNull();
    vi.stubEnv("APP_URL", "");
    expect(appUrl()).toBeNull();
  });
});
