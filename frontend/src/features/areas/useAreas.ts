import { useQuery } from '@tanstack/react-query';
import { apiClient, ensureOk } from '@/api/client';

export type Area = { id: number; name: string; kind: string };

/** One level of GET /api/areas: no parent = cities. Public reference data, loaded lazily per level. */
export function useAreas(parentId: number | null, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ['areas', parentId],
    enabled,
    retry: false,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Area[]> => {
      const { response, data, error } = await apiClient.GET('/api/areas', {
        params: { query: parentId === null ? {} : { parentId: String(parentId) } },
      });
      await ensureOk(response, error);
      return (data ?? []).map((a) => ({ id: Number(a.id), name: a.name, kind: a.kind }));
    },
  });
}
