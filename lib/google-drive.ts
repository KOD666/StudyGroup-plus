export const MAX_DRIVE_IMPORT_BYTES = 5 * 1024 * 1024; // 5MB

export const GOOGLE_DRIVE_IMPORT_SCOPE =
  "https://www.googleapis.com/auth/drive.readonly";
export const GOOGLE_DRIVE_EXPORT_SCOPE =
  "https://www.googleapis.com/auth/drive.file";

export const GOOGLE_DOCS_MIME = "application/vnd.google-apps.document";
export const GOOGLE_SLIDES_MIME = "application/vnd.google-apps.presentation";
export const PDF_MIME = "application/pdf";
export const PPTX_MIME =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";
export const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export const PICKER_ALLOWED_MIME_TYPES = [
  PDF_MIME,
  PPTX_MIME,
  DOCX_MIME,
  GOOGLE_DOCS_MIME,
  GOOGLE_SLIDES_MIME,
] as const;

export type GoogleDriveErrorCode =
  | "NOT_CONFIGURED"
  | "CANCELLED"
  | "AUTH_EXPIRED"
  | "UNSUPPORTED_FORMAT"
  | "FILE_TOO_LARGE"
  | "NETWORK_ERROR";

export class GoogleDriveError extends Error {
  readonly code: GoogleDriveErrorCode;

  constructor(message: string, code: GoogleDriveErrorCode) {
    super(message);
    this.name = "GoogleDriveError";
    this.code = code;
  }
}

export interface GoogleDriveConfig {
  clientId: string;
  apiKey: string;
  appId: string;
}

export function getGoogleDriveConfig(
  envOverride?: Record<string, string | undefined>
): GoogleDriveConfig {
  const clientId = (
    envOverride
      ? envOverride.NEXT_PUBLIC_GOOGLE_CLIENT_ID
      : process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
  )?.trim() ?? "";

  const apiKey = (
    envOverride
      ? envOverride.NEXT_PUBLIC_GOOGLE_API_KEY
      : process.env.NEXT_PUBLIC_GOOGLE_API_KEY
  )?.trim() ?? "";

  const appId = (
    envOverride
      ? envOverride.NEXT_PUBLIC_GOOGLE_APP_ID
      : process.env.NEXT_PUBLIC_GOOGLE_APP_ID
  )?.trim() ?? "";

  return { clientId, apiKey, appId };
}

export function isGoogleDriveConfigured(
  config: GoogleDriveConfig = getGoogleDriveConfig()
): boolean {
  return Boolean(config.clientId && config.apiKey);
}

export interface PickedDriveFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes?: number;
}

export interface DriveDownloadPlan {
  kind: "export" | "media";
  url: string;
  filename: string;
  extension: ".pdf" | ".pptx" | ".docx";
  targetMimeType: string;
}

export function ensureFilenameExtension(
  name: string,
  extension: string
): string {
  const clean = name.trim() || "google-drive-file";
  if (clean.toLowerCase().endsWith(extension.toLowerCase())) {
    return clean;
  }
  return `${clean}${extension}`;
}

export function resolveDriveDownloadPlan(
  file: PickedDriveFile
): DriveDownloadPlan {
  if (
    typeof file.sizeBytes === "number" &&
    file.sizeBytes > MAX_DRIVE_IMPORT_BYTES
  ) {
    const sizeMb = (file.sizeBytes / (1024 * 1024)).toFixed(2);
    throw new GoogleDriveError(
      `Drive file "${file.name}" (${sizeMb} MB) exceeds the 5MB limit.`,
      "FILE_TOO_LARGE"
    );
  }

  const encodedId = encodeURIComponent(file.id);

  if (file.mimeType === GOOGLE_DOCS_MIME) {
    return {
      kind: "export",
      url: `https://www.googleapis.com/drive/v3/files/${encodedId}/export?mimeType=${encodeURIComponent(DOCX_MIME)}`,
      filename: ensureFilenameExtension(file.name, ".docx"),
      extension: ".docx",
      targetMimeType: DOCX_MIME,
    };
  }

  if (file.mimeType === GOOGLE_SLIDES_MIME) {
    return {
      kind: "export",
      url: `https://www.googleapis.com/drive/v3/files/${encodedId}/export?mimeType=${encodeURIComponent(PPTX_MIME)}`,
      filename: ensureFilenameExtension(file.name, ".pptx"),
      extension: ".pptx",
      targetMimeType: PPTX_MIME,
    };
  }

  if (file.mimeType === PDF_MIME || file.name.toLowerCase().endsWith(".pdf")) {
    return {
      kind: "media",
      url: `https://www.googleapis.com/drive/v3/files/${encodedId}?alt=media`,
      filename: ensureFilenameExtension(file.name, ".pdf"),
      extension: ".pdf",
      targetMimeType: PDF_MIME,
    };
  }

  if (
    file.mimeType === PPTX_MIME ||
    file.name.toLowerCase().endsWith(".pptx")
  ) {
    return {
      kind: "media",
      url: `https://www.googleapis.com/drive/v3/files/${encodedId}?alt=media`,
      filename: ensureFilenameExtension(file.name, ".pptx"),
      extension: ".pptx",
      targetMimeType: PPTX_MIME,
    };
  }

  if (
    file.mimeType === DOCX_MIME ||
    file.name.toLowerCase().endsWith(".docx")
  ) {
    return {
      kind: "media",
      url: `https://www.googleapis.com/drive/v3/files/${encodedId}?alt=media`,
      filename: ensureFilenameExtension(file.name, ".docx"),
      extension: ".docx",
      targetMimeType: DOCX_MIME,
    };
  }

  throw new GoogleDriveError(
    `Unsupported Google Drive format for "${file.name}". Choose a .pdf, .pptx, .docx, Google Doc, or Google Slides file.`,
    "UNSUPPORTED_FORMAT"
  );
}
