import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { apiClient, ensureOk } from '@/api/client';
import { useAuth } from '@/features/auth/AuthProvider';
import type { components } from '@/api/schema';

type Page = components['schemas']['MyJobsPageResponse'];

export const myRequestsKey = (userId: string | null | undefined) => ['jobs', 'mine', userId ?? null] as const;
export const requestKey = (userId: string | null | undefined, id: string) => ['jobs', 'detail', userId ?? null, id] as const;

/** GET /api/jobs/mine, one page of 20 at a time; `nextCursor` null on the last page. Enable only for clients. */
export function useMyRequests({ enabled = true }: { enabled?: boolean } = {}) {
  const { session, status } = useAuth();
  return useInfiniteQuery({
    queryKey: myRequestsKey(session?.user?.id),
    enabled: status === 'signedIn' && enabled,
    retry: false,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }): Promise<Page> => {
      const { response, data, error } = await apiClient.GET('/api/jobs/mine', {
        params: { query: pageParam ? { cursor: pageParam } : {} },
      });
      await ensureOk(response, error);
      return { items: data?.items ?? [], nextCursor: data?.nextCursor ?? null };
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** Drops pages after the first (their cursors are stale) and reloads the list from the first page. */
export function useReloadMyRequests() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const key = myRequestsKey(session?.user?.id);
  return () => {
    queryClient.setQueryData<InfiniteData<Page, string | undefined>>(key, (d) =>
      d ? { pages: d.pages.slice(0, 1), pageParams: d.pageParams.slice(0, 1) } : d,
    );
    return queryClient.invalidateQueries({ queryKey: key });
  };
}
