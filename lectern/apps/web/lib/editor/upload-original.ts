import { ApiError } from "./client-api";

const FAILED = "The upload did not finish. Check your connection and try again.";

// Sends a file straight to storage with the signed URL the server issued.
// XMLHttpRequest, not fetch, because fetch cannot report upload progress.
export function uploadOriginal(
  signedUrl: string,
  file: File,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", signedUrl);
    request.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    request.setRequestHeader("x-upsert", "false");
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) resolve();
      else if (request.status === 413) {
        reject(new ApiError("That file is too large.", "file_too_large", 413));
      } else reject(new ApiError(FAILED, "upload_failed", request.status));
    };
    request.onerror = () => reject(new ApiError(FAILED, "network", 0));
    request.onabort = () => reject(new ApiError(FAILED, "network", 0));
    request.send(file);
  });
}
