export const MAX_ASSET_UPLOAD_BYTES = 5 * 1024 * 1024;

export interface UploadLoungeAssetParams {
  groupId: string;
  file: File;
  title?: string;
  onProgress?: (percent: number) => void;
  fetchImpl?: typeof fetch;
}

function putWithProgress(
  url: string,
  contentType: string,
  file: File,
  onProgress: (percent: number) => void
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const pct = Math.min(90, Math.max(10, Math.round((ev.loaded / ev.total) * 80) + 10));
        onProgress(pct);
      }
    };
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => reject(new Error("Network error during upload"));
    xhr.send(file);
  });
}

/**
 * Uploads a File to a study lounge using presigned storage PUT + metadata save,
 * automatically falling back to `/api/assets/direct-upload` if direct upload fails.
 */
export async function uploadLoungeAsset({
  groupId,
  file,
  title,
  onProgress,
  fetchImpl = fetch,
}: UploadLoungeAssetParams): Promise<void> {
  if (file.size <= 0) {
    throw new Error("File cannot be empty.");
  }
  if (file.size > MAX_ASSET_UPLOAD_BYTES) {
    throw new Error("File size exceeds 5MB limit.");
  }

  const documentTitle = title?.trim() || file.name;
  let uploadSucceeded = false;
  onProgress?.(5);

  // 1. Primary Strategy: Direct Presigned Storage Upload
  try {
    const presignRes = await fetchImpl("/api/assets/upload-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId,
        filename: file.name,
        sizeBytes: file.size,
      }),
    });

    if (presignRes.ok) {
      const presignData = await presignRes.json();
      const { uploadUrl, r2Key, fileType, mimeType, uploadToken } = presignData;
      const contentType = mimeType || file.type || "application/octet-stream";

      onProgress?.(15);

      let putOk = false;
      let putStatus = 0;
      if (
        onProgress &&
        fetchImpl === fetch &&
        typeof XMLHttpRequest !== "undefined"
      ) {
        putOk = await putWithProgress(uploadUrl, contentType, file, onProgress);
      } else {
        const uploadRes = await fetchImpl(uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": contentType },
          body: file,
        });
        putOk = uploadRes.ok;
        putStatus = uploadRes.status;
      }

      if (putOk) {
        onProgress?.(92);
        const saveRes = await fetchImpl("/api/assets", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId,
            title: documentTitle,
            fileType,
            sizeBytes: file.size,
            r2Key,
            mimeType,
            uploadToken,
          }),
        });

        if (saveRes.ok) {
          onProgress?.(100);
          uploadSucceeded = true;
        } else {
          const saveErr = await saveRes.json().catch(() => ({}));
          console.warn(
            "Failed to save asset record after direct upload:",
            saveErr
          );
        }
      } else {
        console.warn(
          "Direct upload to storage endpoint returned non-OK status:",
          putStatus
        );
      }
    }
  } catch (directErr) {
    console.warn(
      "Direct storage upload failed, falling back to server-side upload:",
      directErr
    );
  }

  // 2. Resilient Server-Side Fallback Upload
  if (!uploadSucceeded) {
    onProgress?.(45);
    const formData = new FormData();
    formData.append("file", file);
    formData.append("groupId", groupId);
    formData.append("title", documentTitle);

    const serverRes = await fetchImpl("/api/assets/direct-upload", {
      method: "POST",
      body: formData,
    });

    const serverData = await serverRes.json().catch(() => ({}));
    if (!serverRes.ok) {
      throw new Error(
        serverData.error ||
          "Failed to upload file. Please check your connection and try again."
      );
    }
    onProgress?.(100);
  }
}
