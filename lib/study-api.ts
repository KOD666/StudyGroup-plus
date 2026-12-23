import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { canAccessAsset, getGroupMembership } from "@/lib/permissions";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import { getAssetGroupId } from "@/lib/study-data";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const fail = (status: number, error: string) => NextResponse.json({ error }, { status });

type Gate<T> = { ok: true } & T | { ok: false; response: NextResponse };

async function userGate(scope: string): Promise<Gate<{ userId: string }>> {
  const auth = await requireAuth();
  if (!auth.success) return { ok: false, response: auth.response };
  const { userId } = auth.context;
  const limit = await checkRateLimit(`${scope}:${userId}`, { windowMs: 60_000, maxRequests: 60 });
  if (!limit.success) return { ok: false, response: rateLimitExceededResponse(limit) };
  return { ok: true, userId };
}

/** Auth, rate limit, id shape, lounge membership. */
export async function groupGate(scope: string, groupId: string): Promise<Gate<{ userId: string }>> {
  const gate = await userGate(scope);
  if (!gate.ok) return gate;
  if (!UUID_RE.test(groupId)) return { ok: false, response: fail(400, "Invalid lounge id") };
  if (!(await getGroupMembership(gate.userId, groupId))) {
    return { ok: false, response: fail(403, "Forbidden") };
  }
  return gate;
}

/** Auth, rate limit, id shape, and the existing per-asset access rules. */
export async function assetGate(
  scope: string,
  assetId: string
): Promise<Gate<{ userId: string; groupId: string }>> {
  const gate = await userGate(scope);
  if (!gate.ok) return gate;
  if (!UUID_RE.test(assetId)) return { ok: false, response: fail(400, "Invalid document id") };
  if (!(await canAccessAsset(gate.userId, assetId))) {
    return { ok: false, response: fail(403, "Forbidden") };
  }
  const groupId = await getAssetGroupId(assetId);
  if (!groupId) return { ok: false, response: fail(404, "Not found") };
  return { ok: true, userId: gate.userId, groupId };
}
