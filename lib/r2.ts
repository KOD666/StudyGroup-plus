import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  PutBucketCorsCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import crypto from "crypto";
import fs from "fs";
import path from "path";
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
