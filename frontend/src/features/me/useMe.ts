import { apiClient, ensureOk } from '@/api/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { useAuthedQuery } from '@/features/auth/useAuthedQuery';

/** The caller as the API sees them (GET /api/me). Retries are off so states are deterministic. */
export function useMe() {
  const { session } = useAuth();
  return useAuthedQuery({
    queryKey: ['me', session?.user?.id ?? null],
    retry: false,
    queryFn: async () => {
      const { response } = await apiClient.GET('/api/me');
      await ensureOk(response);
      return true as const;
    },
  });
}
