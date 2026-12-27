import { useAuth } from '@/features/auth/AuthProvider';
import { useAuthedQuery } from '@/features/auth/useAuthedQuery';
import { ApiError, apiClient, ensureOk } from '@/api/client';
import { requestKey } from './useMyRequests';
import type { ClientJob } from './requestUtils';

/** Another client's job and a missing one both answer 404 (an id that isn't a guid never matches a route). */
export const isRequestNotFound = (error: unknown) => error instanceof ApiError && error.status === 404 && error.code !== 'profile_missing';

/** GET /api/jobs/{id}: one of the caller's own requests, with bids and photos (fresh signed URLs on each load). */
export function useMyRequest(id: string | undefined) {
  const { session } = useAuth();
  return useAuthedQuery({
    queryKey: requestKey(session?.user?.id, id ?? ''),
    enabled: !!id,
    retry: false,
    queryFn: async (): Promise<ClientJob> => {
      const { response, data, error } = await apiClient.GET('/api/jobs/{id}', { params: { path: { id: id! } } });
      await ensureOk(response, error);
      return data as unknown as ClientJob;
    },
  });
}
