import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, ensureOk } from '@/api/client';
import type { components } from '@/api/schema';
import { useAuth } from '@/features/auth/AuthProvider';
import { reloadFirstPage } from '@/features/paging/reloadFirstPage';

export type MyBid = components['schemas']['BidResponse'];
type Page = components['schemas']['MyBidsPageResponse'];

export const myBidsKey = (userId: string | null | undefined) => ['bids', 'mine', userId ?? null] as const;

/** GET /api/bids/mine, 20 at a time. Allowed for pending workers too. */
export function useMyBids({ enabled = true }: { enabled?: boolean } = {}) {
  const { session, status } = useAuth();
  return useInfiniteQuery({
    queryKey: myBidsKey(session?.user?.id),
    enabled: status === 'signedIn' && enabled,
    retry: false,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }): Promise<Page> => {
      const { response, data, error } = await apiClient.GET('/api/bids/mine', {
        params: { query: pageParam ? { cursor: pageParam } : {} },
      });
      await ensureOk(response, error);
      return { items: data?.items ?? [], nextCursor: data?.nextCursor ?? null };
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useReloadMyBids() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  return () => reloadFirstPage(queryClient, myBidsKey(session?.user?.id));
}
