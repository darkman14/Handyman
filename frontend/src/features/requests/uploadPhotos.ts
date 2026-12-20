import { ApiError, apiClient, ensureOk } from '@/api/client';
import type { PickedPhoto } from '@/lib/pickPhotos';

/** One photo: ask the API for a signed upload URL, PUT the file there, then confirm the stored path. */
export async function uploadPhoto(jobId: string, photo: PickedPhoto): Promise<void> {
  const url = await apiClient.POST('/api/jobs/{id}/photos/upload-url', {
    params: { path: { id: jobId } },
    body: { contentType: photo.contentType, sizeBytes: photo.sizeBytes },
  });
  await ensureOk(url.response, url.error);
  const target = url.data as { path: string; uploadUrl: string };

  const blob = await (await fetch(photo.uri)).blob();
  const put = await fetch(target.uploadUrl, { method: 'PUT', headers: { 'Content-Type': photo.contentType }, body: blob });
  if (!put.ok) throw new ApiError(put.status, 'upload_failed');

  const confirm = await apiClient.POST('/api/jobs/{id}/photos', {
    params: { path: { id: jobId } },
    body: { path: target.path },
  });
  await ensureOk(confirm.response, confirm.error);
}

export type UploadOutcome = { uploaded: number; failed: number; error: unknown };

/**
 * Uploads the photos one after another. A failed photo never stops the job from existing; when the API says
 * the limit is reached or the job is not open, the rest would fail the same way, so they count as failed without a call.
 */
export async function uploadPhotos(
  jobId: string,
  photos: PickedPhoto[],
  onProgress?: (n: number, total: number) => void,
): Promise<UploadOutcome> {
  let uploaded = 0;
  let error: unknown = null;
  for (let i = 0; i < photos.length; i++) {
    if (error instanceof ApiError && error.status === 409) break;
    onProgress?.(i + 1, photos.length);
    try {
      await uploadPhoto(jobId, photos[i]);
      uploaded++;
    } catch (e) {
      error ??= e;
    }
  }
  return { uploaded, failed: photos.length - uploaded, error };
}
