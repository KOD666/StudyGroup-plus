import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  isLocalStorage,
  resolveSafeLocalPath,
  verifyLocalStorageToken,
} from "@/lib/r2";
import fs from "fs";

// GET /api/storage/download?key=[key]&filename=[filename]&inline=[true|false]
export async function GET(req: NextRequest) {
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

  const { searchParams } = new URL(req.url);
  const key = searchParams.get("key");
  const exp = searchParams.get("exp") ?? "";
  const sig = searchParams.get("sig") ?? "";
  const filename = searchParams.get("filename") || "document";
  const isInline = searchParams.get("inline") === "true";

  if (!key) {
    return NextResponse.json(
      { error: "Bad Request: Missing key query parameter" },
      { status: 400 }
    );
  }

  if (!verifyLocalStorageToken("download", key, exp, sig)) {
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

  try {
    const stat = await fs.promises.lstat(filePath);
    if (stat.isSymbolicLink()) {
      return NextResponse.json(
        { error: "Forbidden: Symlinks are not permitted in storage" },
        { status: 403 }
      );
    }

    const fileBuffer = await fs.promises.readFile(filePath);

    // Determine appropriate Content-Type
    const lowerKey = key.toLowerCase();
    let contentType = "application/octet-stream";
    if (lowerKey.endsWith(".pdf")) {
      contentType = "application/pdf";
    } else if (lowerKey.endsWith(".md")) {
      contentType = "text/markdown; charset=utf-8";
    } else if (lowerKey.endsWith(".pptx")) {
      contentType =
        "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    } else if (lowerKey.endsWith(".txt")) {
      contentType = "text/plain; charset=utf-8";
    } else if (lowerKey.endsWith(".json")) {
      contentType = "application/json; charset=utf-8";
    }

    const safeFilename = filename.replace(/["\r\n]/g, "");
    const disposition = isInline
      ? "inline"
      : `attachment; filename="${encodeURIComponent(safeFilename)}"`;

    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": disposition,
        "Content-Length": fileBuffer.length.toString(),
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'none'; sandbox; frame-ancestors 'self'",
      },
    });
  } catch (err: unknown) {
    const error = err as NodeJS.ErrnoException;
    if (error.code === "ENOENT") {
      return NextResponse.json(
        {
          error:
            "Not Found: File not found in local storage. It may need to be uploaded again.",
        },
        { status: 404 }
      );
    }

    console.error("Failed to read file from local storage:", err);
    return NextResponse.json(
      { error: "Internal Server Error: Could not read file from storage" },
      { status: 500 }
    );
  }
}
