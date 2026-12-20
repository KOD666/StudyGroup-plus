import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  isLocalStorage,
  resolveSafeLocalPath,
  verifyLocalStorageToken,
} from "@/lib/r2";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import fs from "fs";
import path from "path";

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
const ALLOWED_EXTENSIONS = [".pdf", ".md", ".pptx", ".txt", ".json"];

// PUT /api/storage/upload?key=[key] - Local storage upload endpoint with server-side content verification
export async function PUT(req: NextRequest) {
  const authResult = await requireAuth();
  if (!authResult.success) {
    return authResult.response;
  }

  if (!isLocalStorage()) {
    return NextResponse.json(
      { error: "Forbidden: Local storage disabled" },
      { status: 403 }
    );
  }

  const userId = authResult.context.userId;
  const rateLimitResult = checkRateLimit(`storage_upload:${userId}`, {
    windowMs: 60_000,
    maxRequests: 20,
  });
  if (!rateLimitResult.success) {
    return rateLimitExceededResponse(rateLimitResult);
  }

  const { searchParams } = new URL(req.url);
  const key = searchParams.get("key");
  const exp = searchParams.get("exp") ?? "";
  const sig = searchParams.get("sig") ?? "";

  if (!key) {
    return NextResponse.json(
      { error: "Bad Request: Missing key query parameter" },
      { status: 400 }
    );
  }

  if (!verifyLocalStorageToken("upload", key, exp, sig)) {
    return NextResponse.json(
      { error: "Forbidden: Invalid or expired storage signature" },
      { status: 403 }
    );
  }

  let filePath: string;
  try {
    filePath = resolveSafeLocalPath(key);
  } catch {
    return NextResponse.json(
      { error: "Forbidden: Invalid storage key path" },
      { status: 403 }
    );
  }

  const lowerKey = key.toLowerCase();
  if (!ALLOWED_EXTENSIONS.some((ext) => lowerKey.endsWith(ext))) {
    return NextResponse.json(
      {
        error:
          "Validation Error: Unsupported file extension. Allowed: .pdf, .md, .pptx, .txt, .json",
      },
      { status: 400 }
    );
  }

  try {
    const arrayBuffer = await req.arrayBuffer();
    const sizeBytes = arrayBuffer.byteLength;

    // Enforce size limit on server
    if (sizeBytes <= 0 || sizeBytes > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        {
          error: `Validation Error: File size must be between 1 byte and ${MAX_FILE_SIZE_BYTES} bytes (5MB)`,
        },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(arrayBuffer);

    // Deep content inspection on text/markdown uploads (full UTF-8 scan)
    if (lowerKey.endsWith(".md") || lowerKey.endsWith(".txt")) {
      const fullText = buffer.toString("utf-8").toLowerCase();
      if (
        fullText.includes("<script") ||
        fullText.includes("<html") ||
        fullText.includes("<!doctype html") ||
        fullText.includes("<svg") ||
        fullText.includes("javascript:")
      ) {
        return NextResponse.json(
          { error: "Validation Error: Malicious or executable content detected" },
          { status: 400 }
        );
      }
    }

    // PDF magic bytes check
    if (lowerKey.endsWith(".pdf")) {
      const isPdf =
        buffer.length >= 5 &&
        buffer[0] === 0x25 && // %
        buffer[1] === 0x50 && // P
        buffer[2] === 0x44 && // D
        buffer[3] === 0x46 && // F
        buffer[4] === 0x2d; // -
      if (!isPdf) {
        return NextResponse.json(
          { error: "Validation Error: File content is not a valid PDF" },
          { status: 400 }
        );
      }
    }

    // PPTX magic bytes check (ZIP format: PK\x03\x04)
    if (lowerKey.endsWith(".pptx")) {
      const isZip =
        buffer.length >= 4 &&
        buffer[0] === 0x50 && // P
        buffer[1] === 0x4b && // K
        buffer[2] === 0x03 &&
        buffer[3] === 0x04;
      if (!isZip) {
        return NextResponse.json(
          {
            error:
              "Validation Error: File content is not a valid PPTX document",
          },
          { status: 400 }
        );
      }
    }

    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
    await fs.promises.writeFile(filePath, buffer, { flag: "wx" });

    const normalized = path.posix.normalize(key).replace(/^\/+/, "");
    return NextResponse.json(
      { success: true, key: normalized, sizeBytes },
      { status: 200 }
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "EEXIST") {
      return NextResponse.json(
        { error: "Conflict: Storage key already exists" },
        { status: 409 }
      );
    }
    console.error("Failed to write file in local storage:", error);
    return NextResponse.json(
      { error: "Internal Server Error: Could not save file to local storage" },
      { status: 500 }
    );
  }
}
