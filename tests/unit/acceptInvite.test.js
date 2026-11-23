import { beforeEach, describe, expect, it, vi } from "vitest";

// POST /api/invites — accepting a PT's invite. Users and the database are
// stubbed; what's under test is who may accept, and what happens when they do.
const state = { user: null, pt: null, room: null, made: null };

vi.mock("../../src/lib/users", () => ({ getRequestUser: vi.fn(async () => state.user) }));
vi.mock("../../src/lib/trainerClients", () => ({ checkRoomForClient: vi.fn(async () => state.room) }));
vi.mock("../../src/lib/inviteStore", () => ({
  getUserRow: vi.fn(async (id) => (state.pt?.userId === id ? state.pt : null)),
  makeInPersonClient: vi.fn(async (user, pt) => (state.made = { ...user, role: "client", ptUserId: pt.userId })),
  removeInvite: vi.fn(async () => {}),
}));

import { POST } from "../../src/app/api/invites/route";
import { removeInvite } from "../../src/lib/inviteStore";
import { newInvite } from "../../src/lib/invites";

const live = { plan: "pt_starter", status: "active", currentPeriodEnd: "2099-01-01T00:00:00.000Z" };
let code;

beforeEach(() => {
  vi.clearAllMocks();
  const created = newInvite({ email: "sam@example.com" });
  code = created.code;
  state.pt = { userId: "pt1", role: "pt", name: "Jo", subscription: live, clientInvites: [created.invite] };
  state.user = { userId: "u1", role: "basic", email: "Sam@Example.com" };
  state.room = null;
  state.made = null;
});

const accept = (body = { pt: "pt1", code }) =>
  POST(new Request("http://localhost/api/invites", { method: "POST", body: JSON.stringify(body) }));

describe("accepting an invite", () => {
  it("makes the invited user the PT's in-person client and uses up the invite", async () => {
    const res = await accept();

    expect(res.status).toBe(200);
    expect((await res.json()).user).toMatchObject({ role: "client", ptUserId: "pt1" });
    expect(removeInvite).toHaveBeenCalledWith(state.pt, state.pt.clientInvites[0].id);
  });

  it("needs to be signed in", async () => {
    state.user = null;
    expect((await accept()).status).toBe(401);
  });

  it("only works for the invited email address", async () => {
    state.user.email = "someone@else.com";
    const res = await accept();
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("wrong_email");
    expect(state.made).toBeNull();
  });

  it("refuses a wrong code, an unknown PT, or an expired invite", async () => {
    expect((await accept({ pt: "pt1", code: "x".repeat(32) })).status).toBe(404);
    expect((await accept({ pt: "nobody", code })).status).toBe(404);
    state.pt.clientInvites[0].expiresAt = "2000-01-01T00:00:00.000Z";
    expect((await accept()).status).toBe(410);
    expect(state.made).toBeNull();
  });

  it("refuses someone who already has another PT", async () => {
    state.user.ptUserId = "pt2";
    expect((await accept()).status).toBe(409);
    expect(state.made).toBeNull();
  });

  it("refuses trainers and admins", async () => {
    for (const role of ["pt", "admin"]) {
      state.user.role = role;
      expect((await accept()).status).toBe(400);
    }
  });

  it("refuses when the PT has no places left, or no live plan", async () => {
    state.room = new Response(null, { status: 403 });
    expect((await accept()).status).toBe(409);

    state.room = null;
    state.pt.subscription = { ...live, status: "expired" };
    expect((await accept()).status).toBe(409);
    expect(state.made).toBeNull();
  });
});
