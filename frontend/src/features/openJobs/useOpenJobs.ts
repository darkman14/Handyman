import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, ensureOk } from '@/api/client';
import type { components } from '@/api/schema';
import { useAuth } from '@/features/auth/AuthProvider';
import { reloadFirstPage } from '@/features/paging/reloadFirstPage';

export type OpenJob = components['schemas']['OpenJobResponse'];
type Page = components['schemas']['OpenJobsPageResponse'];

export const openJobsKey = (userId: string | null | undefined) => ['jobs', 'open', userId ?? null] as const;

/** GET /api/jobs/open, 20 at a time. Enable only for approved workers; a pending worker gets 403 worker_not_approved. */
export function useOpenJobs({ enabled = true }: { enabled?: boolean } = {}) {
  const { session, status } = useAuth();
  return useInfiniteQuery({
    queryKey: openJobsKey(session?.user?.id),
    enabled: status === 'signedIn' && enabled,
    retry: false,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }): Promise<Page> => {
      const { response, data, error } = await apiClient.GET('/api/jobs/open', {
        params: { query: pageParam ? { cursor: pageParam } : {} },
      });
      await ensureOk(response, error);
      return { items: data?.items ?? [], nextCursor: data?.nextCursor ?? null };
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useReloadOpenJobs() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  return () => reloadFirstPage(queryClient, openJobsKey(session?.user?.id));
}

/** A job from the already loaded Open jobs pages (the bid form never fetches one by id). */
export function useCachedOpenJob(id: string | undefined): OpenJob | undefined {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const data = queryClient.getQueryData<{ pages: Page[] }>(openJobsKey(session?.user?.id));
  return data?.pages.flatMap((p) => p.items).find((j) => j.id === id);
}
