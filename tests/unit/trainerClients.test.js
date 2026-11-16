import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUsersTable } from "./fakeUsersTable";

vi.mock("../../src/lib/dynamo", async () => (await import("./fakeUsersTable")).mockDynamo());

import { ddb } from "../../src/lib/dynamo";
import { checkRoomForClient } from "../../src/lib/trainerClients";

const NOW = Date.parse("2026-06-15T12:00:00.000Z");
const pt = (plan) => ({
  userId: "pt1",
  role: "pt",
  subscription: { plan, status: "active", currentPeriodStart: "2026-06-01T00:00:00.000Z", currentPeriodEnd: "2026-07-01T00:00:00.000Z" },
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

describe("taking on a client", () => {
  it("is allowed while there's room on the plan", async () => {
    useUsersTable(ddb, pt("pt_starter"), { clientCount: 9 });
    expect(await checkRoomForClient(pt("pt_starter"))).toBeNull();
  });

  it("is refused at the limit, pointing at the next tier", async () => {
    useUsersTable(ddb, pt("pt_starter"), { clientCount: 10 });
    const res = await checkRoomForClient(pt("pt_starter"));

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      code: "client_limit",
      error: "The plan allows up to 10 clients and that's all used. Move to Growth (£19.00/month, up to 25) to take on more.",
    });
  });

  it("on the biggest tier, suggests releasing a client", async () => {
    useUsersTable(ddb, pt("pt_studio"), { clientCount: 100 });
    expect((await (await checkRoomForClient(pt("pt_studio"))).json()).error).toMatch(/Release a client/);
  });

  it("needs a live trainer plan", async () => {
    const lapsed = { ...pt("pt_starter"), subscription: { ...pt("pt_starter").subscription, status: "expired" } };
    useUsersTable(ddb, lapsed);
    expect((await checkRoomForClient(lapsed)).status).toBe(402);
  });

  it("has no limit for admins", async () => {
    useUsersTable(ddb, { userId: "a1", role: "admin" }, { clientCount: 500 });
    expect(await checkRoomForClient({ userId: "a1", role: "admin" })).toBeNull();
  });
});
