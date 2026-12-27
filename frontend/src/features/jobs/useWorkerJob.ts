import { useQueryClient } from '@tanstack/react-query';
import { ApiError, apiClient, ensureOk } from '@/api/client';
import type { components } from '@/api/schema';
import { useAuth } from '@/features/auth/AuthProvider';
import { useAuthedQuery } from '@/features/auth/useAuthedQuery';

export type WorkerJob = components['schemas']['WorkerJobResponse'];

export const workerJobKey = (userId: string | null | undefined, id: string) => ['jobs', 'worker', userId ?? null, id] as const;

/** A client calling this endpoint gets the client shape (it has `bids`); the page sends them to their request page. */
export const isClientShape = (data: unknown) => !!data && typeof data === 'object' && 'bids' in data;

export const isJobNotFound = (e: unknown) => e instanceof ApiError && e.status === 404 && e.code !== 'profile_missing';
export const isNotApproved = (e: unknown) => e instanceof ApiError && e.status === 403 && e.code === 'worker_not_approved';
export const isNotWorker = (e: unknown) => e instanceof ApiError && e.status === 403 && e.code === 'not_allowed';

/** GET /api/jobs/{id} as a worker: street only before a hire, full address and client contact for the hired worker. */
export function useWorkerJob(id: string | undefined) {
  const { session } = useAuth();
  return useAuthedQuery({
    queryKey: workerJobKey(session?.user?.id, id ?? ''),
    enabled: !!id,
    retry: false,
    queryFn: async (): Promise<WorkerJob> => {
      const { response, data, error } = await apiClient.GET('/api/jobs/{id}', { params: { path: { id: id! } } });
      await ensureOk(response, error);
      return data as WorkerJob;
    },
  });
}

/** Marks every cached worker job page stale (after a bid is sent or withdrawn). */
export function useInvalidateWorkerJobs() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ['jobs', 'worker'] });
}
