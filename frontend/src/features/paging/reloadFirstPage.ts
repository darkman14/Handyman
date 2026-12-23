import type { InfiniteData, QueryClient, QueryKey } from '@tanstack/react-query';

/** Drops pages after the first (their cursors are stale) and reloads the list from the first page. */
export function reloadFirstPage(queryClient: QueryClient, key: QueryKey) {
  queryClient.setQueryData<InfiniteData<unknown, string | undefined>>(key, (d) =>
    d ? { pages: d.pages.slice(0, 1), pageParams: d.pageParams.slice(0, 1) } : d,
  );
  return queryClient.invalidateQueries({ queryKey: key });
}
