import { useQuery } from '@tanstack/react-query';
import { apiClient, ensureOk } from '@/api/client';
import { useAuth } from '@/features/auth/AuthProvider';

/** The caller as the API sees them (GET /api/me). Retries are off so states are deterministic. */
export function useMe() {
  const { session } = useAuth();
  return useQuery({
    queryKey: ['me', session?.user?.id ?? null],
    retry: false,
    enabled: !!session,
    queryFn: async () => {
      const { response } = await apiClient.GET('/api/me');
      await ensureOk(response);
      return true as const;
    },
  });
}
