import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiClient, ensureOk } from '@/api/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { myBidsKey } from '@/features/bids/useMyBids';
import { workerJobKey } from '@/features/jobs/useWorkerJob';
import { openJobsKey } from '@/features/openJobs/useOpenJobs';
import { requestKey, useReloadMyRequests } from '@/features/requests/useMyRequests';

export type RateInput = { stars: number; comment: string | null };

/** POST /api/jobs/{id}/rating. The answer is the job in the caller's shape; it goes straight into that job's cache. */
export function useRateJob(jobId: string, side: 'client' | 'worker') {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const reloadList = useReloadMyRequests();
  const userId = session?.user?.id;
  const key = side === 'client' ? requestKey(userId, jobId) : workerJobKey(userId, jobId);
  const refreshLists = () => {
    void reloadList();
    void queryClient.invalidateQueries({ queryKey: myBidsKey(userId) });
    void queryClient.invalidateQueries({ queryKey: openJobsKey(userId) });
  };
  return useMutation({
    mutationFn: async (input: RateInput): Promise<unknown> => {
      const { response, data, error } = await apiClient.POST('/api/jobs/{id}/rating', {
        params: { path: { id: jobId } },
        body: input,
      });
      await ensureOk(response, error);
      return data;
    },
    onSuccess: (job) => {
      queryClient.setQueryData(key, job);
      refreshLists();
    },
    onError: (e) => {
      if (e instanceof ApiError && (e.status === 409 || e.status === 404)) {
        void queryClient.invalidateQueries({ queryKey: key });
        refreshLists();
      }
    },
  });
}
