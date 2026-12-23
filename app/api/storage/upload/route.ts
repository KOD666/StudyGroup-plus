import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  MAX_FILE_SIZE_BYTES,
  isLocalStorage,
  resolveSafeLocalPath,
  validateUploadedFileContent,
  verifyLocalStorageToken,
} from "@/lib/r2";
import type { SupportedFileType } from "@/models";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import fs from "fs";
import path from "path";

const EXTENSION_TYPE_MAP: Record<string, SupportedFileType> = {
  ".pdf": "pdf",
  ".md": "md",
  ".pptx": "pptx",
  ".txt": "transcript",
  ".json": "transcript",
};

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
  const rateLimitResult = await checkRateLimit(`storage_upload:${userId}`, {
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
  const matchedExt = Object.keys(EXTENSION_TYPE_MAP).find((ext) =>
    lowerKey.endsWith(ext)
  );
  if (!matchedExt) {
    return NextResponse.json(
      {
        error:
          "Validation Error: Unsupported file extension. Allowed: .pdf, .md, .pptx, .txt, .json",
      },
      { status: 400 }
    );
  }
  const mappedFileType = EXTENSION_TYPE_MAP[matchedExt]!;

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

    const contentCheck = validateUploadedFileContent(mappedFileType, buffer);
    if (!contentCheck.valid) {
      return NextResponse.json(
        { error: contentCheck.error },
        { status: 400 }
      );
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
