import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient, ensureOk } from '@/api/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { meKey } from '@/features/me/useMe';
import type { components } from '@/api/schema';
import type { ClientJob } from './requestUtils';
import { useReloadMyRequests } from './useMyRequests';

export type NewRequest = components['schemas']['CreateJobRequest'];

/** POST /api/jobs. On success the list reloads from its first page and the profile reloads (the first post sets the home neighborhood). */
export function usePostRequest() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const reload = useReloadMyRequests();
  return useMutation({
    mutationFn: async (body: NewRequest): Promise<ClientJob> => {
      const { response, data, error } = await apiClient.POST('/api/jobs', { body });
      await ensureOk(response, error);
      return data as ClientJob;
    },
    onSuccess: () => {
      void reload();
      void queryClient.invalidateQueries({ queryKey: meKey(session?.user?.id) });
    },
  });
}
