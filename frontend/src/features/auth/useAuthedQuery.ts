import { useQuery, type QueryKey, type UseQueryOptions } from '@tanstack/react-query';
import { useAuth } from './AuthProvider';

/**
 * Every protected query goes through this: it only runs once the session is known and signed in,
 * so nothing fires while the session is restoring or the user is signed out.
 */
export function useAuthedQuery<TData, TKey extends QueryKey = QueryKey>(
  options: Omit<UseQueryOptions<TData, Error, TData, TKey>, 'enabled'> & { enabled?: boolean },
) {
  const { status } = useAuth();
  return useQuery({ ...options, enabled: status === 'signedIn' && options.enabled !== false });
}
