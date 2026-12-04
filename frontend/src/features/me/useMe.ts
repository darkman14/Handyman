import { ApiError, apiClient, ensureOk } from '@/api/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { useAuthedQuery } from '@/features/auth/useAuthedQuery';

/** Only 404 with code profile_missing means "signed in but no profile yet". */
export const isProfileMissing = (error: unknown) =>
  error instanceof ApiError && error.status === 404 && error.code === 'profile_missing';

/** The caller as the API sees them (GET /api/me). Retries are off so states are deterministic. */
export function useMe() {
  const { session } = useAuth();
  return useAuthedQuery({
    queryKey: ['me', session?.user?.id ?? null],
    retry: false,
    queryFn: async () => {
      const { response, error } = await apiClient.GET('/api/me');
      await ensureOk(response, error);
      return true as const;
    },
  });
}
