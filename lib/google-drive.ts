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

interface CachedTokenEntry {
  accessToken: string;
  expiresAtMs: number;
}

const tokenCache = new Map<string, CachedTokenEntry>();

export function clearCachedGoogleToken(scope?: string): void {
  if (scope) {
    tokenCache.delete(scope);
  } else {
    tokenCache.clear();
  }
}

export async function downloadDriveFileAsFile(params: {
  file: PickedDriveFile;
  accessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<File> {
  const { file, accessToken, fetchImpl = fetch } = params;
  const plan = resolveDriveDownloadPlan(file);

  let response: Response;
  try {
    response = await fetchImpl(plan.url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new GoogleDriveError(
      "Network error while downloading the file from Google Drive.",
      "NETWORK_ERROR"
    );
  }

  if (response.status === 401 || response.status === 403) {
    clearCachedGoogleToken(GOOGLE_DRIVE_IMPORT_SCOPE);
    throw new GoogleDriveError(
      "Google Drive authorization expired or was denied. Please sign in again.",
      "AUTH_EXPIRED"
    );
  }

  if (!response.ok) {
    throw new GoogleDriveError(
      `Google Drive download failed (HTTP ${response.status}).`,
      "NETWORK_ERROR"
    );
  }

  const buffer = await response.arrayBuffer();
  if (buffer.byteLength <= 0) {
    throw new GoogleDriveError(
      `The selected Google Drive file "${file.name}" is empty.`,
      "UNSUPPORTED_FORMAT"
    );
  }

  if (buffer.byteLength > MAX_DRIVE_IMPORT_BYTES) {
    const sizeMb = (buffer.byteLength / (1024 * 1024)).toFixed(2);
    throw new GoogleDriveError(
      `Downloaded file "${plan.filename}" (${sizeMb} MB) exceeds the 5MB limit.`,
      "FILE_TOO_LARGE"
    );
  }

  return new File([buffer], plan.filename, {
    type: plan.targetMimeType,
  });
}

export interface UploadedDriveFile {
  id: string;
  name: string;
  webViewLink?: string;
}

export async function uploadFileToGoogleDrive(params: {
  file: File;
  accessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<UploadedDriveFile> {
  const { file, accessToken, fetchImpl = fetch } = params;
  const boundary = `studygroup_${Math.random().toString(36).slice(2)}`;
  const metadata = JSON.stringify({
    name: file.name,
    mimeType: file.type || "application/octet-stream",
  });

  const body = new Blob(
    [
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
      metadata,
      `\r\n--${boundary}\r\nContent-Type: ${file.type || "application/octet-stream"}\r\n\r\n`,
      file,
      `\r\n--${boundary}--`,
    ],
    { type: `multipart/related; boundary=${boundary}` }
  );

  let response: Response;
  try {
    response = await fetchImpl(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body,
      }
    );
  } catch {
    throw new GoogleDriveError(
      "Network error while uploading to Google Drive.",
      "NETWORK_ERROR"
    );
  }

  if (response.status === 401 || response.status === 403) {
    clearCachedGoogleToken(GOOGLE_DRIVE_EXPORT_SCOPE);
    throw new GoogleDriveError(
      "Google Drive write authorization expired or was denied. Please sign in again.",
      "AUTH_EXPIRED"
    );
  }

  if (!response.ok) {
    throw new GoogleDriveError(
      `Failed to save file to Google Drive (HTTP ${response.status}).`,
      "NETWORK_ERROR"
    );
  }

  const data = (await response.json()) as UploadedDriveFile;
  return data;
}

const scriptLoadPromises = new Map<string, Promise<void>>();

function loadExternalScript(src: string): Promise<void> {
  if (typeof document === "undefined") {
    return Promise.reject(
      new GoogleDriveError("Google Drive requires a browser environment.", "NOT_CONFIGURED")
    );
  }

  const existing = scriptLoadPromises.get(src);
  if (existing) return existing;

  const promise = new Promise<void>((resolve, reject) => {
    const existingEl = document.querySelector<HTMLScriptElement>(
      `script[src="${src}"]`
    );
    if (existingEl?.dataset.loaded === "true") {
      resolve();
      return;
    }

    const script = existingEl ?? document.createElement("script");
    script.src = src;
    script.async = true;
    script.defer = true;

    script.onload = () => {
      script.dataset.loaded = "true";
      resolve();
    };
    script.onerror = () => {
      scriptLoadPromises.delete(src);
      reject(
        new GoogleDriveError(
          "Could not load Google Drive client scripts. Check your connection or browser blockers.",
          "NETWORK_ERROR"
        )
      );
    };

    if (!existingEl) {
      document.head.appendChild(script);
    }
  });

  scriptLoadPromises.set(src, promise);
  return promise;
}

interface GoogleGlobals {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient(config: {
          client_id: string;
          scope: string;
          callback: (resp: {
            access_token?: string;
            expires_in?: number;
            error?: string;
          }) => void;
          error_callback?: (err: { type?: string }) => void;
        }): { requestAccessToken(opts?: { prompt?: string }): void };
      };
    };
    picker?: {
      Action: { PICKED: string; CANCEL: string };
      ViewId: { DOCS: string };
      DocsView: new (viewId?: string) => {
        setMimeTypes(mimeTypes: string): unknown;
        setIncludeFolders(include: boolean): unknown;
      };
      PickerBuilder: new () => {
        setOAuthToken(token: string): unknown;
        setDeveloperKey(key: string): unknown;
        setAppId(appId: string): unknown;
        addView(view: unknown): unknown;
        setCallback(
          cb: (data: {
            action: string;
            docs?: Array<{
              id: string;
              name: string;
              mimeType: string;
              sizeBytes?: number;
            }>;
          }) => void
        ): unknown;
        build(): { setVisible(visible: boolean): void };
      };
    };
  };
  gapi?: {
    load(api: string, cb: () => void): void;
  };
}

export async function requestGoogleDriveToken(
  scope: string,
  config: GoogleDriveConfig = getGoogleDriveConfig()
): Promise<string> {
  if (!isGoogleDriveConfigured(config)) {
    throw new GoogleDriveError(
      "Google Drive integration is not configured. Set NEXT_PUBLIC_GOOGLE_CLIENT_ID and NEXT_PUBLIC_GOOGLE_API_KEY.",
      "NOT_CONFIGURED"
    );
  }

  const cached = tokenCache.get(scope);
  if (cached && cached.expiresAtMs > Date.now() + 30_000) {
    return cached.accessToken;
  }

  await loadExternalScript("https://accounts.google.com/gsi/client");
  const g = (window as unknown as GoogleGlobals).google;
  const initTokenClient = g?.accounts?.oauth2?.initTokenClient;
  if (!initTokenClient) {
    throw new GoogleDriveError(
      "Google Identity Services failed to initialize.",
      "NETWORK_ERROR"
    );
  }

  return new Promise<string>((resolve, reject) => {
    const client = initTokenClient({
      client_id: config.clientId,
      scope,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          if (resp.error === "access_denied") {
            reject(
              new GoogleDriveError(
                "Google Drive sign-in was cancelled.",
                "CANCELLED"
              )
            );
            return;
          }
          reject(
            new GoogleDriveError(
              "Could not obtain a Google Drive access token.",
              "AUTH_EXPIRED"
            )
          );
          return;
        }
        const ttlMs = ((resp.expires_in ?? 3600) - 60) * 1000;
        tokenCache.set(scope, {
          accessToken: resp.access_token,
          expiresAtMs: Date.now() + Math.max(60_000, ttlMs),
        });
        resolve(resp.access_token);
      },
      error_callback: (err) => {
        if (err.type === "popup_closed") {
          reject(
            new GoogleDriveError(
              "Google sign-in popup was closed.",
              "CANCELLED"
            )
          );
          return;
        }
        reject(
          new GoogleDriveError(
            "Google sign-in popup could not open. Allow popups for this site.",
            "NETWORK_ERROR"
          )
        );
      },
    });
    client.requestAccessToken({ prompt: "" });
  });
}

async function openGooglePicker(
  accessToken: string,
  config: GoogleDriveConfig
): Promise<PickedDriveFile> {
  await loadExternalScript("https://apis.google.com/js/api.js");
  const globals = window as unknown as GoogleGlobals;
  if (!globals.gapi?.load) {
    throw new GoogleDriveError(
      "Google Picker API failed to load.",
      "NETWORK_ERROR"
    );
  }

  await new Promise<void>((resolve) => {
    globals.gapi!.load("picker", resolve);
  });

  const pickerNs = (window as unknown as GoogleGlobals).google?.picker;
  if (!pickerNs) {
    throw new GoogleDriveError(
      "Google Picker failed to initialize.",
      "NETWORK_ERROR"
    );
  }

  return new Promise<PickedDriveFile>((resolve, reject) => {
    const view = new pickerNs.DocsView(pickerNs.ViewId.DOCS);
    view.setIncludeFolders(true);
    view.setMimeTypes(PICKER_ALLOWED_MIME_TYPES.join(","));

    const builder = new pickerNs.PickerBuilder();
    builder.setOAuthToken(accessToken);
    builder.setDeveloperKey(config.apiKey);
    if (config.appId) {
      builder.setAppId(config.appId);
    }
    builder.addView(view);
    builder.setCallback((data) => {
      if (data.action === pickerNs.Action.CANCEL) {
        reject(new GoogleDriveError("Google Drive selection cancelled.", "CANCELLED"));
        return;
      }
      if (data.action === pickerNs.Action.PICKED) {
        const picked = data.docs?.[0];
        if (!picked) {
          reject(new GoogleDriveError("No file was selected.", "CANCELLED"));
          return;
        }
        resolve({
          id: picked.id,
          name: picked.name,
          mimeType: picked.mimeType,
          sizeBytes: picked.sizeBytes,
        });
      }
    });

    const picker = builder.build();
    picker.setVisible(true);
  });
}

export async function importFileFromGoogleDrive(): Promise<File> {
  const config = getGoogleDriveConfig();
  const accessToken = await requestGoogleDriveToken(
    GOOGLE_DRIVE_IMPORT_SCOPE,
    config
  );
  const picked = await openGooglePicker(accessToken, config);
  return downloadDriveFileAsFile({ file: picked, accessToken });
}

export async function exportFileToGoogleDrive(
  file: File
): Promise<UploadedDriveFile> {
  const config = getGoogleDriveConfig();
  const accessToken = await requestGoogleDriveToken(
    GOOGLE_DRIVE_EXPORT_SCOPE,
    config
  );
  return uploadFileToGoogleDrive({ file, accessToken });
}
