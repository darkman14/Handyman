import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { ApiError } from '@/api/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { en } from '@/i18n/en';
import type { PickedPhoto } from '@/lib/pickPhotos';
import { fill } from './requestUtils';
import { requestKey, useReloadMyRequests } from './useMyRequests';
import { uploadPhotos } from './uploadPhotos';

/** What the person reads for a failed upload (US-0064 reactions). */
export function photoErrorMessage(error: unknown, failed: number): string {
  const p = en.requests.photos;
  if (error instanceof ApiError) {
    if (error.code === 'photo_limit_reached') return p.limit;
    if (error.code === 'job_not_open') return p.notOpen;
    if (error.status === 400) return p.invalid;
  }
  return failed === 1 ? p.failedOne : fill(p.failedMany, { count: failed });
}

/** Uploads photos to an existing request (the request page) and reloads it. */
export function useAddPhotos(jobId: string) {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const reloadList = useReloadMyRequests();
  const busy = useRef(false);
  const [progress, setProgress] = useState<{ n: number; total: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const add = async (photos: PickedPhoto[]) => {
    if (busy.current) return;
    busy.current = true;
    setMessage(null);
    const outcome = await uploadPhotos(jobId, photos, (n, total) => setProgress({ n, total }));
    setProgress(null);
    busy.current = false;
    if (outcome.failed > 0) setMessage(photoErrorMessage(outcome.error, outcome.failed));
    await queryClient.invalidateQueries({ queryKey: requestKey(session?.user?.id, jobId) });
    void reloadList();
  };
  return { add, progress, message };
}
