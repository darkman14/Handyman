import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiClient, ensureOk } from '@/api/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { myBidsKey } from '@/features/bids/useMyBids';
import { openJobsKey } from '@/features/openJobs/useOpenJobs';
import { workerJobKey, type WorkerJob } from './useWorkerJob';

/** POST /api/jobs/{id}/finish as the hired worker. The answer is the Done worker job (full address and client phone stay). */
export function useFinishWorkerJob(jobId: string) {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const userId = session?.user?.id;
  const key = workerJobKey(userId, jobId);
  return useMutation({
    mutationFn: async (): Promise<WorkerJob> => {
      const { response, data, error } = await apiClient.POST('/api/jobs/{id}/finish', { params: { path: { id: jobId } } });
      await ensureOk(response, error);
      return data as unknown as WorkerJob;
    },
    onSuccess: (job) => {
      queryClient.setQueryData(key, job);
      void queryClient.invalidateQueries({ queryKey: myBidsKey(userId) });
      void queryClient.invalidateQueries({ queryKey: openJobsKey(userId) });
    },
    onError: (e) => {
      if (e instanceof ApiError && (e.status === 409 || e.status === 404)) {
        void queryClient.invalidateQueries({ queryKey: key });
        void queryClient.invalidateQueries({ queryKey: myBidsKey(userId) });
      }
    },
  });
}
