export const MAX_ASSET_UPLOAD_BYTES = 5 * 1024 * 1024;

export interface UploadLoungeAssetParams {
  groupId: string;
  file: File;
  title?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Uploads a File to a study lounge using presigned storage PUT + metadata save,
 * automatically falling back to `/api/assets/direct-upload` if direct upload fails.
 */
export async function uploadLoungeAsset({
  groupId,
  file,
  title,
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

      const uploadRes = await fetchImpl(uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type":
            mimeType || file.type || "application/octet-stream",
        },
        body: file,
      });

      if (uploadRes.ok) {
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
          uploadRes.status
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
  }
}
