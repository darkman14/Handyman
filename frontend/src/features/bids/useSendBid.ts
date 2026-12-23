import { useMutation } from '@tanstack/react-query';
import { apiClient, ensureOk } from '@/api/client';
import type { components } from '@/api/schema';
import { useReloadOpenJobs } from '@/features/openJobs/useOpenJobs';
import { useInvalidateWorkerJobs } from '@/features/jobs/useWorkerJob';
import { useReloadMyBids, type MyBid } from './useMyBids';

export type NewBid = components['schemas']['CreateBidRequest'];

/** POST /api/jobs/{id}/bids. On success both lists reload (the job leaves Open jobs, the bid tops My bids). */
export function useSendBid(jobId: string) {
  const reloadOpen = useReloadOpenJobs();
  const reloadBids = useReloadMyBids();
  const invalidateJobs = useInvalidateWorkerJobs();
  return useMutation({
    mutationFn: async (body: NewBid): Promise<MyBid> => {
      const { response, data, error } = await apiClient.POST('/api/jobs/{id}/bids', { params: { path: { id: jobId } }, body });
      await ensureOk(response, error);
      return data as MyBid;
    },
    onSuccess: () => {
      void reloadOpen();
      void reloadBids();
      void invalidateJobs();
    },
  });
}
