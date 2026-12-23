import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { AccessToken } from "livekit-server-sdk";
import { createHash } from "node:crypto";

vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn(), currentUser: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { select: vi.fn() } }));
vi.mock("@/lib/study-data", () => ({
  getAssetGroupId: vi.fn(),
  markReviewed: vi.fn(),
  listReviews: vi.fn(async () => []),
  isSharingHeat: vi.fn(async () => false),
  setSharingHeat: vi.fn(),
  listHeatRows: vi.fn(async () => []),
  recordHeat: vi.fn(),
  listAttendance: vi.fn(async () => []),
  recordJoin: vi.fn(),
  recordLeave: vi.fn(),
  closeRoom: vi.fn(),
}));

import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import * as data from "@/lib/study-data";
import { resetRateLimits } from "@/lib/ratelimit";
import { POST as review } from "@/app/api/assets/[assetId]/review/route";
import { GET as heat, POST as postHeat } from "@/app/api/assets/[assetId]/reading-heat/route";
import { PUT as consent } from "@/app/api/groups/[groupId]/reading-heat/route";
import { GET as reviews } from "@/app/api/groups/[groupId]/reviews/route";
import { GET as attendance } from "@/app/api/groups/[groupId]/attendance/route";
import { POST as webhook } from "@/app/api/livekit/webhook/route";

const USER = "11111111-1111-4111-8111-111111111111";
const GROUP = "22222222-2222-4222-8222-222222222222";
const ASSET = "33333333-3333-4333-8333-333333333333";
const OWNER = "44444444-4444-4444-8444-444444444444";

/** Each db.select() call resolves to the next row set. */
function selects(...results: unknown[][]) {
  let i = 0;
  vi.mocked(db.select).mockImplementation(() => {
    const rows = results[i++] ?? [];
    const chain = { from: () => chain, innerJoin: () => chain, where: () => chain, limit: async () => rows };
    return chain as never;
  });
}
const user = [{ id: USER, clerkId: "c1" }];
const member = [{ id: "m", userId: USER, groupId: GROUP, role: "member", assetAccess: [] }];
const asset = [{ id: ASSET, groupId: GROUP, uploaderId: OWNER }];
const group = [{ creatorId: OWNER }];
/** auth row, then canAccessAsset: asset, creator check, membership */
const restricted = () => selects(user, asset, group, member);
const allowed = () => selects(user, asset, group, [{ ...member[0], assetAccess: [ASSET] }]);
const nonMember = () => selects(user, []);

const req = (method = "GET", body?: unknown) =>
  new NextRequest("http://localhost/x", { method, body: body === undefined ? undefined : JSON.stringify(body) });
const a = { params: Promise.resolve({ assetId: ASSET }) };
const g = { params: Promise.resolve({ groupId: GROUP }) };

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimits();
  vi.mocked(auth).mockResolvedValue({ userId: "c1" } as never);
  vi.mocked(data.getAssetGroupId).mockResolvedValue(GROUP);
});

describe("asset routes", () => {
  it("rejects anonymous callers", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: null } as never);
    expect((await review(req("POST"), a)).status).toBe(401);
  });

  it("forbids a restricted member from reviewing, reading or writing heat", async () => {
    restricted();
    expect((await review(req("POST"), a)).status).toBe(403);
    restricted();
    expect((await heat(req(), a)).status).toBe(403);
    restricted();
    expect((await postHeat(req("POST", { sections: [1] }), a)).status).toBe(403);
    expect(data.markReviewed).not.toHaveBeenCalled();
    expect(data.recordHeat).not.toHaveBeenCalled();
  });

  it("lets a member with access mark reviewed", async () => {
    allowed();
    expect((await review(req("POST"), a)).status).toBe(200);
    expect(data.markReviewed).toHaveBeenCalledWith(ASSET, USER);
  });

  it("records heat only after opt-in, with allow-listed input", async () => {
    allowed();
    expect((await postHeat(req("POST", { sections: [1] }), a)).status).toBe(403);
    vi.mocked(data.isSharingHeat).mockResolvedValue(true);
    for (const body of [{ sections: [20] }, { sections: [1], userId: OWNER }, { sections: "1" }]) {
      allowed();
      expect((await postHeat(req("POST", body), a)).status).toBe(400);
    }
    allowed();
    expect((await postHeat(req("POST", { sections: [1, 1, 2] }), a)).status).toBe(200);
    expect(data.recordHeat).toHaveBeenCalledWith(ASSET, USER, [1, 2]);
  });

  it("returns no identities and no heat below the minimum", async () => {
    allowed();
    vi.mocked(data.listHeatRows).mockResolvedValue([{ userId: OWNER, section: 1 }]);
    const body = await (await heat(req(), a)).json();
    expect(body.levels).toBeNull();
    expect(JSON.stringify(body)).not.toContain(OWNER);
  });
});

describe("group routes", () => {
  it("forbid non-members", async () => {
    for (const call of [
      () => reviews(req(), g),
      () => attendance(req(), g),
      () => consent(req("PUT", { share: true }), g),
    ]) {
      nonMember();
      expect((await call()).status).toBe(403);
    }
    expect(data.listAttendance).not.toHaveBeenCalled();
    expect(data.setSharingHeat).not.toHaveBeenCalled();
  });

  it("show a restricted member no other member's identity or minutes", async () => {
    selects(user, member);
    vi.mocked(data.listAttendance).mockResolvedValue([
      { userId: OWNER, joinedAt: new Date(Date.now() - 60_000), leftAt: new Date() },
    ]);
    const body = await (await attendance(req(), g)).json();
    expect(JSON.stringify(body)).not.toContain(OWNER);
    expect(body.weeks.at(-1).myMinutes).toBe(0);
  });
});

describe("LiveKit webhook", () => {
  const event = {
    event: "participant_joined",
    room: { name: GROUP },
    participant: { sid: "PA_1", identity: USER, joinedAt: "1798000000" },
    createdAt: "1798000000",
  };
  async function signed(body: string, secret = "secret") {
    const token = new AccessToken("devkey", secret);
    token.sha256 = createHash("sha256").update(body).digest("base64");
    return token.toJwt();
  }
  const post = (body: string, authorization?: string) =>
    webhook(
      new NextRequest("http://localhost/api/livekit/webhook", {
        method: "POST",
        body,
        headers: authorization ? { authorization } : {},
      })
    );

  it("rejects unsigned, wrongly signed and tampered requests", async () => {
    const body = JSON.stringify(event);
    expect((await post(body)).status).toBe(401);
    expect((await post(body, await signed(body, "attacker-secret-attacker-secret-00"))).status).toBe(401);
    expect((await post(body.replace(USER, OWNER), await signed(body))).status).toBe(401);
    expect(data.recordJoin).not.toHaveBeenCalled();
  });

  it("records a signed join for a member, ignores a non-member", async () => {
    const body = JSON.stringify(event);
    selects(member);
    expect((await post(body, await signed(body))).status).toBe(200);
    expect(data.recordJoin).toHaveBeenCalledTimes(1);
    selects([]);
    expect((await post(body, await signed(body))).status).toBe(200);
    expect(data.recordJoin).toHaveBeenCalledTimes(1);
  });
});
