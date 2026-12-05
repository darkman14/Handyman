import { ApiError, apiClient, ensureOk } from '@/api/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { useAuthedQuery } from '@/features/auth/useAuthedQuery';

/** Only 404 with code profile_missing means "signed in but no profile yet". */
export const isProfileMissing = (error: unknown) =>
  error instanceof ApiError && error.status === 404 && error.code === 'profile_missing';

/** The caller as the API sees them (GET /api/me). Retries are off so states are deterministic. Pass enabled: false on public paths. */
export function useMe({ enabled = true }: { enabled?: boolean } = {}) {
  const { session } = useAuth();
  return useAuthedQuery({
    queryKey: ['me', session?.user?.id ?? null],
    retry: false,
    // A second observer (HomeScreen next to AuthGate) must not refetch an errored query: one call per load.
    retryOnMount: false,
    // AuthGate and HomeScreen observe the same query; a later observer must reuse the answer, not call again (BUG-0043).
    staleTime: 30_000,
    // AuthGate and HomeScreen observe the same query; a later observer must reuse the answer, not call again (BUG-0043).
    enabled,
    queryFn: async () => {
      const { response, error } = await apiClient.GET('/api/me');
      await ensureOk(response, error);
      return true as const;
    },
  });
}
