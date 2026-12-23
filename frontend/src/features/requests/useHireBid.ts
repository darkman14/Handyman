import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiClient, ensureOk } from '@/api/client';
import { useAuth } from '@/features/auth/AuthProvider';
import type { ClientJob } from './requestUtils';
import { requestKey, useReloadMyRequests } from './useMyRequests';

/** POST /api/jobs/{id}/hire. The answer is the updated client job; a 404/409 means the page is stale, so it reloads. */
export function useHireBid(jobId: string) {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const reloadList = useReloadMyRequests();
  const key = requestKey(session?.user?.id, jobId);
  return useMutation({
    mutationFn: async (bidId: string): Promise<ClientJob> => {
      const { response, data, error } = await apiClient.POST('/api/jobs/{id}/hire', { params: { path: { id: jobId } }, body: { bidId } });
      await ensureOk(response, error);
      return data as ClientJob;
    },
    onSuccess: (job) => {
      queryClient.setQueryData(key, job);
      void reloadList();
    },
    onError: (e) => {
      if (e instanceof ApiError && (e.status === 409 || e.status === 404)) {
        void queryClient.invalidateQueries({ queryKey: key });
        void reloadList();
      }
    },
  });
}
