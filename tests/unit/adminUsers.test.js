import { describe, expect, it } from "vitest";
import { isOnlineUser, isTrainerListed, trainerStats } from "../../src/lib/adminUsers";
import { adminUserView } from "../../src/lib/invites";

const FUTURE = "2099-01-01T00:00:00.000Z";
const pt = (plan = "pt_starter", extra = {}) => ({
  userId: "pt1",
  role: "pt",
  subscription: { plan, status: "active", currentPeriodEnd: FUTURE },
  ...extra,
});
const free = (n) => ({ userId: `f${n}`, role: "user", ptUserId: "pt1", subscription: { plan: "in_person", status: "active" } });
const online = (n, ptUserId = "pt1") => ({
  userId: `o${n}`,
  role: "user",
  ptUserId,
  subscription: { plan: "pro", status: "active", currentPeriodEnd: FUTURE },
});

describe("isOnlineUser", () => {
  it("is members who pay for themselves, not staff or in-person clients", () => {
    expect(isOnlineUser(online(1))).toBe(true);
    expect(isOnlineUser({ userId: "x", role: "user" })).toBe(true);
    expect(isOnlineUser(free(1))).toBe(false);
    expect(isOnlineUser(pt())).toBe(false);
    expect(isOnlineUser({ userId: "a", role: "admin" })).toBe(false);
  });

  it("counts a released in-person client as online", () => {
    const released = { ...free(1) };
    delete released.ptUserId;
    expect(isOnlineUser(released)).toBe(true);
  });
});

describe("isTrainerListed", () => {
  it("lists every PT, and admins only when they have clients", () => {
    expect(isTrainerListed(pt())).toBe(true);
    expect(isTrainerListed({ role: "admin" }, 0)).toBe(false);
    expect(isTrainerListed({ role: "admin" }, 2)).toBe(true);
    expect(isTrainerListed({ role: "user" }, 3)).toBe(false);
  });
});

describe("trainerStats", () => {
  it("splits clients into free and online, and counts pending invites as used", () => {
    const users = [free(1), free(2), online(1), online(2, "pt2"), pt()];
    expect(trainerStats(pt("pt_starter", { pendingInvites: 1 }), users)).toEqual({
      free: 2,
      online: 1,
      pendingInvites: 1,
      used: 4,
      limit: 10,
      remaining: 6,
      level: "ok",
    });
  });

  it("is near the limit within 20% of it", () => {
    const users = Array.from({ length: 8 }, (_, i) => free(i));
    expect(trainerStats(pt(), users)).toMatchObject({ used: 8, remaining: 2, level: "near" });
    expect(trainerStats(pt(), users.slice(0, 7))).toMatchObject({ remaining: 3, level: "ok" });
  });

  it("is full at the limit", () => {
    const users = Array.from({ length: 9 }, (_, i) => free(i));
    expect(trainerStats(pt("pt_starter", { pendingInvites: 1 }), users)).toMatchObject({ used: 10, remaining: 0, level: "full" });
  });

  it("has no limit for admins", () => {
    const admin = { userId: "pt1", role: "admin" };
    expect(trainerStats(admin, [free(1), admin])).toMatchObject({ free: 1, online: 0, limit: null, level: "ok" });
  });

  it("uses the bigger plan's limit", () => {
    expect(trainerStats(pt("pt_growth"), [free(1)])).toMatchObject({ used: 1, limit: 25, remaining: 24, level: "ok" });
  });
});

describe("adminUserView", () => {
  it("swaps invites (and their code hashes) for a count of open ones", () => {
    const now = Date.parse("2026-11-23T00:00:00.000Z");
    const view = adminUserView(
      {
        userId: "pt1",
        role: "pt",
        invitesVersion: 3,
        clientInvites: [
          { id: "a", codeHash: "x", expiresAt: "2026-12-01T00:00:00.000Z" },
          { id: "b", codeHash: "y", expiresAt: "2026-11-01T00:00:00.000Z" },
        ],
      },
      now
    );
    expect(view).toEqual({ userId: "pt1", role: "pt", pendingInvites: 1 });
  });

  it("leaves users without invites alone", () => {
    expect(adminUserView({ userId: "u1", role: "user" })).toEqual({ userId: "u1", role: "user" });
  });

  it("shows old basic and client roles as user", () => {
    expect(adminUserView({ userId: "u1", role: "basic" }).role).toBe("user");
    expect(adminUserView({ userId: "u2", role: "client" }).role).toBe("user");
  });
});
