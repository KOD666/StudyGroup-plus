import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { quizQuestionSets, quizQuestions } from "@/models";
import { getGroupMembership } from "@/lib/permissions";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import {
  MAX_QUESTIONS_PER_SET,
  parseCsvQuestions,
  validateQuestion,
  RawQuestionInput,
  QuestionValidationError,
} from "@/lib/quizzes";

const MAX_IMPORT_BYTES = 2 * 1024 * 1024; // 2 MB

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
      { error: "Bad Request: Missing groupId" },
      { status: 400 }
    );
  }

  const currentUserId = authResult.context.userId;
  const rateLimit = await checkRateLimit(`quiz_set_import:${currentUserId}`, {
    windowMs: 60_000,
    maxRequests: 15,
  });
  if (!rateLimit.success) {
    return rateLimitExceededResponse(rateLimit);
  }

  try {
    const membership = await getGroupMembership(currentUserId, groupId);
    if (!membership) {
      return NextResponse.json(
        { error: "Forbidden: Not a member of this study lounge" },
        { status: 403 }
      );
    }

    const declaredLength = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_IMPORT_BYTES) {
      return NextResponse.json(
        { error: "Payload Too Large: Import body must be 2 MB or smaller" },
        { status: 413 }
      );
    }

    const rawBodyText = await req.text();
    if (Buffer.byteLength(rawBodyText, "utf8") > MAX_IMPORT_BYTES) {
      return NextResponse.json(
        { error: "Payload Too Large: Import body must be 2 MB or smaller" },
        { status: 413 }
      );
    }

    const contentType = req.headers.get("content-type") || "";
    let title = "Imported Question Set";
    let description: string | null = null;
    let questions: RawQuestionInput[] = [];
    const rowErrors: QuestionValidationError[] = [];

    if (contentType.includes("application/json")) {
      let body: unknown = null;
      try {
        body = JSON.parse(rawBodyText);
      } catch {
        return NextResponse.json({ error: "Bad Request: Invalid JSON" }, { status: 400 });
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return NextResponse.json({ error: "Bad Request: Invalid JSON" }, { status: 400 });
      }
      const parsedBody = body as Record<string, unknown>;
      if (parsedBody.title !== undefined && parsedBody.title !== null && typeof parsedBody.title !== "string") {
        return NextResponse.json({ error: "Validation Error: title must be a string" }, { status: 400 });
      }
      if (parsedBody.description !== undefined && parsedBody.description !== null && typeof parsedBody.description !== "string") {
        return NextResponse.json({ error: "Validation Error: description must be a string" }, { status: 400 });
      }
      title =
        typeof parsedBody.title === "string" && parsedBody.title.trim()
          ? parsedBody.title.trim().slice(0, 255)
          : "Imported Question Set";
      description =
        typeof parsedBody.description === "string"
          ? parsedBody.description.trim().slice(0, 2000) || null
          : null;

      if (!Array.isArray(parsedBody.questions) || parsedBody.questions.length === 0) {
        return NextResponse.json(
          { error: "Validation Error: JSON must contain a non-empty 'questions' array" },
          { status: 400 }
        );
      }

      parsedBody.questions.forEach((q: unknown, idx: number) => {
        if (
          !q ||
          typeof q !== "object" ||
          Array.isArray(q) ||
          ((q as Record<string, unknown>).explanation !== undefined &&
            (q as Record<string, unknown>).explanation !== null &&
            typeof (q as Record<string, unknown>).explanation !== "string")
        ) {
          rowErrors.push({ row: idx + 1, message: "Invalid question object" });
          return;
        }
        const typedQ = q as RawQuestionInput;
        const err = validateQuestion(typedQ, idx);
        if (err) rowErrors.push(err);
        else questions.push(typedQ);
      });
    } else {
      const parsed = parseCsvQuestions(rawBodyText);
      questions = parsed.questions;
      rowErrors.push(...parsed.errors);
    }

    // Atomic rejection: If any row is invalid, reject the whole import
    if (rowErrors.length > 0) {
      return NextResponse.json(
        {
          error: "Import rejected: one or more rows are invalid. Correct all rows and re-upload.",
          rowErrors,
        },
        { status: 400 }
      );
    }

    if (questions.length === 0) {
      return NextResponse.json(
        { error: "No valid questions found to import" },
        { status: 400 }
      );
    }

    if (questions.length > MAX_QUESTIONS_PER_SET) {
      return NextResponse.json(
        { error: `Import exceeds limit of ${MAX_QUESTIONS_PER_SET} questions per set` },
        { status: 400 }
      );
    }

    // Insert set + questions
    const [newSet] = await db
      .insert(quizQuestionSets)
      .values({
        groupId,
        creatorId: currentUserId,
        title,
        description,
        source: "import",
        status: "published",
      })
      .returning();

    if (!newSet) {
      return NextResponse.json(
        { error: "Failed to create imported question set record" },
        { status: 500 }
      );
    }

    const questionInserts = questions.map((q, idx) => ({
      setId: newSet.id,
      orderNum: idx + 1,
      prompt: q.prompt.trim(),
      options: q.options.map((opt) => opt.trim()),
      correctOption: q.correctOption,
      explanation: q.explanation?.trim() || null,
    }));

    await db.insert(quizQuestions).values(questionInserts);

    return NextResponse.json(
      {
        set: newSet,
        importedCount: questions.length,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Failed to bulk import quiz questions:", error);
    return NextResponse.json(
      { error: "Internal Server Error: Failed to import question set" },
      { status: 500 }
    );
  }
}
