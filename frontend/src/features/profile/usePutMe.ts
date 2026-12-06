import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient, ensureOk } from '@/api/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { meKey, type Me } from '@/features/me/useMe';

export type SaveMe = {
  role?: 'client' | 'worker';
  name?: string;
  bio?: string;
  tradeIds?: number[];
  areaIds?: number[];
};

/**
 * PUT /api/me (create or update). On success the answer becomes the cached profile, so the
 * AuthGate stops treating the user as "profile missing" without waiting for a refetch.
 */
export function usePutMe() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const userId = session?.user?.id;
  return useMutation({
    mutationFn: async (input: SaveMe): Promise<Me> => {
      // Omitted keys stay omitted: a client body must not carry worker fields at all.
      const { response, data, error } = await apiClient.PUT('/api/me', {
        body: input,
      });
      await ensureOk(response, error);
      return data as Me;
    },
    onSuccess: (me) => {
      queryClient.setQueryData(meKey(userId), me);
      void queryClient.invalidateQueries({ queryKey: meKey(userId), refetchType: 'none' });
    },
  });
}
