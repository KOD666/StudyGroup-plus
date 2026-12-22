import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  PutBucketCorsCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { SupportedFileType } from "@/models";
import {
  assertNotSymlink,
  getLocalStorageDir,
  resolveSafeLocalPath,
  signLocalStorageToken,
  verifyLocalStorageToken,
  signUploadRegistrationToken,
  verifyUploadRegistrationToken,
  type UploadRegistrationPayload,
} from "./storage-security";

export {
  getLocalStorageDir,
  resolveSafeLocalPath,
  signLocalStorageToken,
  verifyLocalStorageToken,
  signUploadRegistrationToken,
  verifyUploadRegistrationToken,
  type UploadRegistrationPayload,
};

let _r2Client: S3Client | null = null;
let _corsEnsured = false;

/**
 * Checks whether the application should use local disk storage fallback.
 * Uses local storage when explicitly configured (STORAGE_DRIVER=local or USE_LOCAL_STORAGE=true),
 * or when S3 credentials are missing or set to unentitled placeholder values.
 */
export function isLocalStorage(): boolean {
  if (
    process.env.STORAGE_DRIVER === "local" ||
    process.env.USE_LOCAL_STORAGE === "true"
  ) {
    return true;
  }

  const accessKeyId =
    process.env.R2_ACCESS_KEY_ID || process.env.STORAGE_ACCESS_KEY_ID;
  const secretAccessKey =
    process.env.R2_SECRET_ACCESS_KEY || process.env.STORAGE_SECRET_ACCESS_KEY;
  const endpoint =
    process.env.STORAGE_ENDPOINT ||
    process.env.R2_ENDPOINT ||
    (process.env.R2_ACCOUNT_ID
      ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
      : undefined);

  if (!endpoint || !accessKeyId || !secretAccessKey) return true;

  // Placeholder credentials that are known to be unentitled
  if (
    accessKeyId.includes("placeholder") ||
    accessKeyId.startsWith("your-") ||
    accessKeyId === "dev"
  ) {
    return true;
  }

  return false;
}

export function getR2Client(): S3Client {
  if (_r2Client) return _r2Client;

  const endpoint =
    process.env.STORAGE_ENDPOINT ||
    process.env.R2_ENDPOINT ||
    (process.env.R2_ACCOUNT_ID
      ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
      : undefined);
  const accessKeyId =
    process.env.R2_ACCESS_KEY_ID || process.env.STORAGE_ACCESS_KEY_ID;
  const secretAccessKey =
    process.env.R2_SECRET_ACCESS_KEY || process.env.STORAGE_SECRET_ACCESS_KEY;
  const region = process.env.STORAGE_REGION || process.env.R2_REGION || "auto";

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "Object storage credentials (R2_ENDPOINT/STORAGE_ENDPOINT or R2_ACCOUNT_ID, plus access key and secret) are not set"
    );
  }

  _r2Client = new S3Client({
    region,
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
  });
  return _r2Client;
}

export function getR2BucketName(): string {
  const bucket = process.env.R2_BUCKET || process.env.STORAGE_BUCKET;
  if (!bucket) {
    throw new Error(
      "Storage bucket name (R2_BUCKET or STORAGE_BUCKET) is not set"
    );
  }
  return bucket;
}

/**
 * Generates a cryptographically random, unguessable R2 object key
 */
export function generateRandomR2Key(prefix = "assets", extension = ""): string {
  const uuid = crypto.randomUUID();
  const cleanExt = extension
    ? extension.startsWith(".")
      ? extension
      : `.${extension}`
    : "";
  return `${prefix}/${uuid}${cleanExt}`;
}

/**
 * Ensures standard CORS configuration is applied to the S3/R2/B2 bucket
 * allowing browser uploads and downloads.
 */
export async function ensureBucketCors(): Promise<void> {
  if (_corsEnsured || isLocalStorage()) return;
  try {
    const client = getR2Client();
    const bucket = getR2BucketName();
    const allowedOrigins = process.env.NEXT_PUBLIC_APP_URL
      ? [process.env.NEXT_PUBLIC_APP_URL]
      : ["*"];
    await client.send(
      new PutBucketCorsCommand({
        Bucket: bucket,
        CORSConfiguration: {
          CORSRules: [
            {
              AllowedHeaders: ["*"],
              AllowedMethods: ["HEAD", "POST", "GET", "PUT"],
              AllowedOrigins: allowedOrigins,
              ExposeHeaders: ["ETag"],
              MaxAgeSeconds: 3600,
            },
          ],
        },
      })
    );
    _corsEnsured = true;
  } catch (err) {
    // If the storage provider key has restricted permissions (e.g. read/write only, no PutBucketCors),
    // do not crash the app. The bucket may already have CORS configured or server fallback will handle it.
    console.warn(
      "Storage CORS configuration notice:",
      (err as Error)?.message || err
    );
  }
}

/**
 * Generates a presigned URL for direct client-to-R2 upload via HTTP PUT
 * (or returns the local storage upload endpoint when fallback is active)
 */
export async function getPresignedUploadUrl(
  key: string,
  contentType: string,
  expiresIn = 3600
): Promise<string> {
  if (isLocalStorage()) {
    const { exp, sig } = signLocalStorageToken("upload", key, expiresIn);
    return `/api/storage/upload?key=${encodeURIComponent(key)}&exp=${exp}&sig=${encodeURIComponent(sig)}`;
  }

  // Ensure bucket has CORS configured for browser uploads (runs at most once)
  if (!_corsEnsured) await ensureBucketCors();

  const command = new PutObjectCommand({
    Bucket: getR2BucketName(),
    Key: key,
    ContentType: contentType,
  });
  return getSignedUrl(getR2Client(), command, { expiresIn });
}

/**
 * Generates a presigned URL for secure temporary download/reading
 * (or returns the local storage download endpoint when fallback is active)
 */
export async function getPresignedDownloadUrl(
  key: string,
  expiresIn = 3600,
  filename?: string
): Promise<string> {
  if (isLocalStorage()) {
    const { exp, sig } = signLocalStorageToken("download", key, expiresIn);
    const fnParam = filename ? `&filename=${encodeURIComponent(filename)}` : "";
    return `/api/storage/download?key=${encodeURIComponent(key)}${fnParam}&exp=${exp}&sig=${encodeURIComponent(sig)}`;
  }

  const command = new GetObjectCommand({
    Bucket: getR2BucketName(),
    Key: key,
  });
  return getSignedUrl(getR2Client(), command, { expiresIn });
}

/**
 * Deletes an object directly from storage (local disk or R2)
 */
export async function deleteR2Object(key: string): Promise<void> {
  if (isLocalStorage()) {
    const filePath = resolveSafeLocalPath(key);
    const exists = await assertNotSymlink(filePath);
    if (exists) {
      await fs.promises.unlink(filePath).catch((err: NodeJS.ErrnoException) => {
        if (err?.code !== "ENOENT") throw err;
      });
    }
    return;
  }

  await getR2Client().send(
    new DeleteObjectCommand({ Bucket: getR2BucketName(), Key: key })
  );
}

/**
 * Uploads a text or binary blob directly to storage (local disk or R2)
 */
export async function putR2Blob(
  key: string,
  body: string | Uint8Array | Buffer,
  contentType = "text/plain; charset=utf-8"
): Promise<void> {
  if (isLocalStorage()) {
    const filePath = resolveSafeLocalPath(key);
    await assertNotSymlink(filePath);
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
    await fs.promises.writeFile(filePath, Buffer.from(body));
    return;
  }

  await getR2Client().send(
    new PutObjectCommand({
      Bucket: getR2BucketName(),
      Key: key,
      Body: body,
      ContentType: contentType,
    })
  );
}

export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
export const SAFE_ASSET_KEY_REGEX = /^assets\/[a-zA-Z0-9._-]+$/;

const DANGEROUS_TEXT_PATTERNS = [
  "<script",
  "<html",
  "<!doctype html",
  "<svg",
  "javascript:",
  "onerror=",
  "onload=",
] as const;

export type FileValidationResult =
  | { valid: true }
  | { valid: false; error: string };

export type VerifyUploadedObjectResult =
  | { valid: true; sizeBytes: number }
  | { valid: false; missing: boolean; error: string };

/**
 * Validates that an asset storage key is strictly scoped under `assets/`
 * and contains no path traversal or unsafe characters.
 */
export function isValidAssetR2Key(key: string): boolean {
  const trimmed = key.trim();
  return (
    Boolean(trimmed) &&
    !trimmed.includes("..") &&
    !trimmed.includes("\\") &&
    !trimmed.includes("\0") &&
    SAFE_ASSET_KEY_REGEX.test(trimmed)
  );
}

function containsDangerousText(textLower: string): boolean {
  return DANGEROUS_TEXT_PATTERNS.some((pattern) => textLower.includes(pattern));
}

/**
 * Validates uploaded file content against magic bytes (PDF/PPTX) or strict
 * UTF-8 text without HTML/script/SVG payloads (Markdown/transcript).
 */
export function validateUploadedFileContent(
  fileType: SupportedFileType,
  buffer: Buffer
): FileValidationResult {
  if (buffer.length <= 0) {
    return { valid: false, error: "Validation Error: File cannot be empty" };
  }

  if (fileType === "pdf") {
    const isPdf =
      buffer.length >= 5 &&
      buffer[0] === 0x25 && // %
      buffer[1] === 0x50 && // P
      buffer[2] === 0x44 && // D
      buffer[3] === 0x46 && // F
      buffer[4] === 0x2d; // -
    if (!isPdf) {
      return {
        valid: false,
        error: "Validation Error: File content is not a valid PDF",
      };
    }
    const headerText = buffer.subarray(0, 512).toString("utf-8").toLowerCase();
    if (containsDangerousText(headerText)) {
      return {
        valid: false,
        error: "Validation Error: Malicious or executable content detected",
      };
    }
    return { valid: true };
  }

  if (fileType === "pptx") {
    const isZip =
      buffer.length >= 4 &&
      buffer[0] === 0x50 && // P
      buffer[1] === 0x4b && // K
      buffer[2] === 0x03 &&
      buffer[3] === 0x04;
    if (!isZip) {
      return {
        valid: false,
        error: "Validation Error: File content is not a valid PPTX document",
      };
    }
    const headerText = buffer.subarray(0, 512).toString("utf-8").toLowerCase();
    if (containsDangerousText(headerText)) {
      return {
        valid: false,
        error: "Validation Error: Malicious or executable content detected",
      };
    }
    return { valid: true };
  }

  // "md" | "transcript": must be valid UTF-8 without null bytes or active HTML/script payloads
  if (buffer.includes(0x00)) {
    return {
      valid: false,
      error: "Validation Error: File content is not valid UTF-8 text",
    };
  }

  let decodedText: string;
  try {
    decodedText = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return {
      valid: false,
      error: "Validation Error: File content is not valid UTF-8 text",
    };
  }

  if (containsDangerousText(decodedText.toLowerCase())) {
    return {
      valid: false,
      error: "Validation Error: Malicious or executable content detected",
    };
  }

  return { valid: true };
}

function validateObjectSize(
  actualSize: number,
  expectedSizeBytes?: number
): string | null {
  if (!Number.isFinite(actualSize) || actualSize <= 0) {
    return "Validation Error: Uploaded file cannot be empty";
  }
  if (actualSize > MAX_FILE_SIZE_BYTES) {
    return `Validation Error: Uploaded file exceeds maximum allowed limit of ${MAX_FILE_SIZE_BYTES} bytes (5MB)`;
  }
  if (expectedSizeBytes !== undefined && actualSize !== expectedSizeBytes) {
    return "Validation Error: Uploaded file size does not match declared size";
  }
  return null;
}

function isS3NotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    e.name === "NotFound" ||
    e.name === "NoSuchKey" ||
    e.Code === "NotFound" ||
    e.Code === "NoSuchKey" ||
    e.$metadata?.httpStatusCode === 404
  );
}

/**
 * Inspects a stored object's real metadata size and content bytes (local disk or R2/S3)
 * without buffering oversized objects into memory.
 */
export async function verifyUploadedR2Object(
  key: string,
  fileType: SupportedFileType,
  expectedSizeBytes?: number
): Promise<VerifyUploadedObjectResult> {
  const isText = fileType === "md" || fileType === "transcript";

  if (isLocalStorage()) {
    const filePath = resolveSafeLocalPath(key);
    const exists = await assertNotSymlink(filePath);
    if (!exists) {
      return {
        valid: false,
        missing: true,
        error: "Validation Error: Uploaded file not found in storage",
      };
    }

    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(filePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
        return {
          valid: false,
          missing: true,
          error: "Validation Error: Uploaded file not found in storage",
        };
      }
      throw err;
    }

    if (!stat.isFile()) {
      return {
        valid: false,
        missing: true,
        error: "Validation Error: Uploaded path is not a file",
      };
    }

    const sizeError = validateObjectSize(stat.size, expectedSizeBytes);
    if (sizeError) {
      return { valid: false, missing: false, error: sizeError };
    }

    let buffer: Buffer;
    if (isText) {
      buffer = await fs.promises.readFile(filePath);
    } else {
      const fh = await fs.promises.open(filePath, "r");
      try {
        const readLen = Math.min(stat.size, 512);
        const temp = Buffer.alloc(readLen);
        const { bytesRead } = await fh.read(temp, 0, readLen, 0);
        buffer = temp.subarray(0, bytesRead);
      } finally {
        await fh.close();
      }
    }

    const contentCheck = validateUploadedFileContent(fileType, buffer);
    if (!contentCheck.valid) {
      return { valid: false, missing: false, error: contentCheck.error };
    }

    return { valid: true, sizeBytes: stat.size };
  }

  const client = getR2Client();
  const bucket = getR2BucketName();

  let actualSize: number;
  try {
    const head = await client.send(
      new HeadObjectCommand({ Bucket: bucket, Key: key })
    );
    actualSize = head.ContentLength ?? 0;
  } catch (err) {
    if (isS3NotFoundError(err)) {
      return {
        valid: false,
        missing: true,
        error: "Validation Error: Uploaded file not found in storage",
      };
    }
    throw err;
  }

  const sizeError = validateObjectSize(actualSize, expectedSizeBytes);
  if (sizeError) {
    return { valid: false, missing: false, error: sizeError };
  }

  const rangeEnd = isText
    ? Math.min(actualSize, MAX_FILE_SIZE_BYTES) - 1
    : Math.min(actualSize, 512) - 1;

  let buffer: Buffer;
  try {
    const res = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        Range: `bytes=0-${rangeEnd}`,
      })
    );
    if (!res.Body) {
      return {
        valid: false,
        missing: true,
        error: "Validation Error: Uploaded file not found in storage",
      };
    }
    const byteArray = await res.Body.transformToByteArray();
    buffer = Buffer.from(byteArray);
  } catch (err) {
    if (isS3NotFoundError(err)) {
      return {
        valid: false,
        missing: true,
        error: "Validation Error: Uploaded file not found in storage",
      };
    }
    throw err;
  }

  const contentCheck = validateUploadedFileContent(fileType, buffer);
  if (!contentCheck.valid) {
    return { valid: false, missing: false, error: contentCheck.error };
  }

  return { valid: true, sizeBytes: actualSize };
}

/**
 * Retrieves a stored object as a Buffer (local disk or R2)
 */
export async function getR2Blob(
  key: string
): Promise<{ buffer: Buffer; contentType?: string } | null> {
  if (isLocalStorage()) {
    const filePath = resolveSafeLocalPath(key);
    const exists = await assertNotSymlink(filePath);
    if (!exists) return null;
    try {
      const buffer = await fs.promises.readFile(filePath);
      return { buffer };
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return null;
      throw err;
    }
  }

  try {
    const res = await getR2Client().send(
      new GetObjectCommand({ Bucket: getR2BucketName(), Key: key })
    );
    if (!res.Body) return null;
    const byteArray = await res.Body.transformToByteArray();
    return { buffer: Buffer.from(byteArray), contentType: res.ContentType };
  } catch {
    return null;
  }
}
