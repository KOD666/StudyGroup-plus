import crypto from "crypto";
import fs from "fs";
import path from "path";

export interface UploadRegistrationPayload {
  r2Key: string;
  groupId: string;
  userId: string;
  fileType: string;
  sizeBytes: number;
}

/**
 * Returns the storage base directory for local disk fallback.
 * Uses /tmp/.storage on Vercel/serverless environments to avoid read-only filesystem errors.
 */
export function getLocalStorageDir(): string {
  if (process.env.STORAGE_LOCAL_DIR) return process.env.STORAGE_LOCAL_DIR;
  if (process.env.VERCEL) return path.join("/tmp", ".storage");
  return path.join(process.cwd(), ".storage");
}

function getStorageSigningSecret(): string {
  const secret =
    process.env.STORAGE_SIGNING_SECRET || process.env.CLERK_SECRET_KEY;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "STORAGE_SIGNING_SECRET or CLERK_SECRET_KEY must be set in production"
      );
    }
    return "local-dev-storage-secret";
  }
  return secret;
}

function hmacSign(payload: string): string {
  return crypto
    .createHmac("sha256", getStorageSigningSecret())
    .update(payload)
    .digest("hex");
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Validates and resolves a storage key within the local storage directory,
 * rejecting empty strings, traversal, backslashes, null bytes, and absolute paths.
 */
export function resolveSafeLocalPath(key: string): string {
  if (
    !key ||
    typeof key !== "string" ||
    !key.trim() ||
    key.includes("\0") ||
    key.includes("\\") ||
    key.includes("..") ||
    path.isAbsolute(key)
  ) {
    throw new Error("Invalid storage key path");
  }

  const baseDir = path.resolve(getLocalStorageDir());
  const cleanKey = path.posix.normalize(key).replace(/^\/+/, "");
  if (!cleanKey || cleanKey === "." || cleanKey.includes("..")) {
    throw new Error("Invalid storage key path");
  }

  const resolved = path.resolve(baseDir, cleanKey);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error("Storage key escapes base directory");
  }
  return resolved;
}

/**
 * Checks via lstat whether a local path exists and rejects symlinks.
 */
export async function assertNotSymlink(filePath: string): Promise<boolean> {
  try {
    const stat = await fs.promises.lstat(filePath);
    if (stat.isSymbolicLink()) {
      throw new Error("Symlinks are not allowed in local storage");
    }
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return false;
    throw err;
  }
}

export function signLocalStorageToken(
  action: "upload" | "download",
  key: string,
  expiresIn = 3600
): { exp: number; sig: string } {
  const exp = Math.floor(Date.now() / 1000) + expiresIn;
  const sig = hmacSign(JSON.stringify({ action, key, exp }));
  return { exp, sig };
}

export function verifyLocalStorageToken(
  action: "upload" | "download",
  key: string,
  expInput: string | number,
  sig: string
): boolean {
  const exp = typeof expInput === "number" ? expInput : Number(expInput);
  if (!Number.isInteger(exp) || exp <= Math.floor(Date.now() / 1000)) {
    return false;
  }
  if (!sig || typeof sig !== "string") return false;
  const expected = hmacSign(JSON.stringify({ action, key, exp }));
  return timingSafeEqualStr(sig, expected);
}

export function signUploadRegistrationToken(
  payload: UploadRegistrationPayload,
  expiresIn = 3600
): string {
  const exp = Math.floor(Date.now() / 1000) + expiresIn;
  const sig = hmacSign(
    JSON.stringify({
      r2Key: payload.r2Key,
      groupId: payload.groupId,
      userId: payload.userId,
      fileType: payload.fileType,
      sizeBytes: payload.sizeBytes,
      exp,
    })
  );
  return `${exp}.${sig}`;
}

export function verifyUploadRegistrationToken(
  token: string,
  payload: UploadRegistrationPayload
): boolean {
  if (!token || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const exp = Number(parts[0]);
  const sig = parts[1];
  if (!Number.isInteger(exp) || exp <= Math.floor(Date.now() / 1000) || !sig) {
    return false;
  }
  const expected = hmacSign(
    JSON.stringify({
      r2Key: payload.r2Key,
      groupId: payload.groupId,
      userId: payload.userId,
      fileType: payload.fileType,
      sizeBytes: payload.sizeBytes,
      exp,
    })
  );
  return timingSafeEqualStr(sig, expected);
}
