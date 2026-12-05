import { ApiError, apiClient, ensureOk } from '@/api/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { useAuthedQuery } from '@/features/auth/useAuthedQuery';
import type { components } from '@/api/schema';

export type Me = components['schemas']['MeResponse'];

/** Only 404 with code profile_missing means "signed in but no profile yet". */
export const isProfileMissing = (error: unknown) =>
  error instanceof ApiError && error.status === 404 && error.code === 'profile_missing';

export const meKey = (userId: string | null | undefined) => ['me', userId ?? null] as const;

/** The caller as the API sees them (GET /api/me). Retries are off so states are deterministic. Pass enabled: false on public paths. */
export function useMe({ enabled = true }: { enabled?: boolean } = {}) {
  const { session } = useAuth();
  return useAuthedQuery({
    queryKey: meKey(session?.user?.id),
    retry: false,
    // A second observer (HomeScreen next to AuthGate) must not refetch an errored query: one call per load.
    retryOnMount: false,
    // AuthGate and HomeScreen observe the same query; a later observer must reuse the answer, not call again (BUG-0043).
    staleTime: 30_000,
    enabled,
    queryFn: async (): Promise<Me> => {
      const { response, data, error } = await apiClient.GET('/api/me');
      await ensureOk(response, error);
      return (data ?? {}) as Me;
    },
  });
}
