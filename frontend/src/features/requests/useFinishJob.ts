import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiClient, ensureOk } from '@/api/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { openJobsKey } from '@/features/openJobs/useOpenJobs';
import type { ClientJob } from './requestUtils';
import { requestKey, useReloadMyRequests } from './useMyRequests';

/** POST /api/jobs/{id}/finish as the client. The answer is the Done client job; a 404/409 means the page is stale, so it reloads. */
export function useFinishJob(jobId: string) {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const reloadList = useReloadMyRequests();
  const userId = session?.user?.id;
  const key = requestKey(userId, jobId);
  return useMutation({
    mutationFn: async (): Promise<ClientJob> => {
      const { response, data, error } = await apiClient.POST('/api/jobs/{id}/finish', { params: { path: { id: jobId } } });
      await ensureOk(response, error);
      return data as unknown as ClientJob;
    },
    onSuccess: (job) => {
      queryClient.setQueryData(key, job);
      void reloadList();
      void queryClient.invalidateQueries({ queryKey: openJobsKey(userId) });
    },
    onError: (e) => {
      if (e instanceof ApiError && (e.status === 409 || e.status === 404)) {
        void queryClient.invalidateQueries({ queryKey: key });
        void reloadList();
      }
    },
  });
}
