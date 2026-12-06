import { useQuery } from '@tanstack/react-query';
import { apiClient, ensureOk } from '@/api/client';

export type Trade = { id: number; name: string };

/** Public reference data (GET /api/trades, fixed order). No token needed, so a plain query. */
export function useTrades() {
  return useQuery({
    queryKey: ['trades'],
    retry: false,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Trade[]> => {
      const { response, data, error } = await apiClient.GET('/api/trades');
      await ensureOk(response, error);
      return (data ?? []).map((t) => ({ id: Number(t.id), name: t.name }));
    },
  });
}
