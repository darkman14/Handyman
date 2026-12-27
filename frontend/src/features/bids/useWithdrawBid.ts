import { useMutation } from '@tanstack/react-query';
import { apiClient, ensureOk } from '@/api/client';
import { useInvalidateWorkerJobs } from '@/features/jobs/useWorkerJob';
import { useReloadMyBids } from './useMyBids';

/** DELETE /api/bids/{id}. The list reloads after success and after a 409 (the row's state changed). */
export function useWithdrawBid() {
  const reload = useReloadMyBids();
  const invalidateJobs = useInvalidateWorkerJobs();
  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const { response, error } = await apiClient.DELETE('/api/bids/{id}', { params: { path: { id } } });
      await ensureOk(response, error);
    },
    onSettled: () => {
      void reload();
      void invalidateJobs();
    },
  });
}
