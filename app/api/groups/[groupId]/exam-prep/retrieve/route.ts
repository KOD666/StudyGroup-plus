import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { isGroupMember } from "@/lib/permissions";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import { retrieveAccessibleChunks } from "@/lib/rag/retriever";

interface RetrieveRequestBody {
  query?: unknown;
  topK?: unknown;
  assetIds?: unknown;
}

const MIN_QUERY_LEN = 2;
const MAX_QUERY_LEN = 500;
const MIN_TOP_K = 1;
const MAX_TOP_K = 20;
const DEFAULT_TOP_K = 5;

function parseBody(raw: unknown): {
  valid: true;
  query: string;
  topK: number;
  assetIds?: string[];
} | { valid: false; message: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, message: "Bad Request: JSON object body required" };
  }

  const body = raw as RetrieveRequestBody;
  if (typeof body.query !== "string") {
    return { valid: false, message: "Validation Error: query must be a string" };
  }
  const query = body.query.trim();
  if (query.length < MIN_QUERY_LEN || query.length > MAX_QUERY_LEN) {
    return {
      valid: false,
      message: `Validation Error: query must be ${MIN_QUERY_LEN}..${MAX_QUERY_LEN} characters`,
    };
  }

  let topK = DEFAULT_TOP_K;
  if (body.topK !== undefined) {
    if (
      typeof body.topK !== "number" ||
      !Number.isInteger(body.topK) ||
      body.topK < MIN_TOP_K ||
      body.topK > MAX_TOP_K
    ) {
      return {
        valid: false,
        message: `Validation Error: topK must be an integer between ${MIN_TOP_K} and ${MAX_TOP_K}`,
      };
    }
    topK = body.topK;
  }

  let assetIds: string[] | undefined;
  if (body.assetIds !== undefined) {
    if (
      !Array.isArray(body.assetIds) ||
      body.assetIds.length > 50 ||
      !body.assetIds.every(
        (id) =>
          typeof id === "string" &&
          id.trim().length > 0 &&
          id.trim().length <= 128
      )
    ) {
      return {
        valid: false,
        message:
          "Validation Error: assetIds must be an array of up to 50 valid string IDs",
      };
    }
    assetIds = body.assetIds.map((id) => id.trim());
  }

  return { valid: true, query, topK, assetIds };
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ groupId: string }> }
) {
  const authResult = await requireAuth();
  if (!authResult.success) {
    return authResult.response;
  }

  const { groupId } = await params;
  if (!groupId) {
    return NextResponse.json(
      { error: "Bad Request: Missing groupId parameter" },
      { status: 400 }
    );
  }

  const userId = authResult.context.userId;
  const rateLimit = await checkRateLimit(`rag_retrieve:${userId}`, {
    windowMs: 60_000,
    maxRequests: 30,
  });
  if (!rateLimit.success) {
    return rateLimitExceededResponse(rateLimit);
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Bad Request: Invalid JSON body" },
      { status: 400 }
    );
  }

  try {
    const member = await isGroupMember(userId, groupId);
    if (!member) {
      return NextResponse.json(
        { error: "Forbidden: You are not a member of this study group" },
        { status: 403 }
      );
    }

    const parsed = parseBody(rawBody);
    if (!parsed.valid) {
      return NextResponse.json({ error: parsed.message }, { status: 400 });
    }

    const result = await retrieveAccessibleChunks({
      userId,
      groupId,
      query: parsed.query,
      topK: parsed.topK,
      assetIds: parsed.assetIds,
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("Failed to retrieve accessible chunks:", error);
    return NextResponse.json(
      { error: "Internal Server Error: Failed to retrieve study materials" },
      { status: 500 }
    );
  }
}
