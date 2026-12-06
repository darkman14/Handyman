import createClient from 'openapi-fetch';
import { supabase } from '@/lib/supabase';
import type { paths } from './schema';

export type ApiEvents = { onSessionEnded: () => void; onBlocked: () => void };

/** Error thrown for non-success answers; `code` is the problem+json `code` extension when present. */
export class ApiError extends Error {
  constructor(public status: number, public code?: string, public fields?: Record<string, string[]>) {
    super(`API ${status}${code ? ` ${code}` : ''}`);
  }
}

const listeners = new Set<Partial<ApiEvents>>();
/** Lets the auth provider react to session-ended and blocked answers from any API call. */
export function subscribeApiEvents(l: Partial<ApiEvents>): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}
const emit = (k: keyof ApiEvents) => listeners.forEach((l) => l[k]?.());

/** The contract lists no 200 body or `code` yet, so the base URL may end in /api (paths already include it). */
export function apiBaseUrl(raw = process.env.EXPO_PUBLIC_API_URL ?? ''): string {
  return raw.replace(/\/+$/, '').replace(/\/api$/, '');
}

let refreshing: Promise<string | null> | null = null;
/** One refresh at a time, shared by calls that fail with 401 together. */
function refreshToken(): Promise<string | null> {
  refreshing ??= supabase.auth
    .refreshSession()
    .then(({ data, error }) => {
      if (error && error.name === 'AuthRetryableFetchError') throw error; // offline: keep the session
      return error ? null : (data.session?.access_token ?? null);
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function currentToken(): Promise<string | null> {
  // getSession refreshes an expired access token itself.
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

async function readCode(res: Response): Promise<string | undefined> {
  try {
    const body = (await res.clone().json()) as { code?: unknown };
    return typeof body.code === 'string' ? body.code : undefined;
  } catch {
    return undefined;
  }
}

/** problem+json `errors` of a 400 validation_failed: { field: [messages] }. */
function readFields(errors: unknown): Record<string, string[]> | undefined {
  if (!errors || typeof errors !== 'object') return undefined;
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(errors)) out[k] = Array.isArray(v) ? v.map(String) : [];
  return out;
}

export function createApiClient(baseUrl = apiBaseUrl()) {
  const authedFetch = async (request: Request): Promise<Response> => {
    const send = (token: string | null) => {
      const r = request.clone();
      if (token) r.headers.set('Authorization', `Bearer ${token}`);
      return fetch(r);
    };
    let res = await send(await currentToken());
    if (res.status === 401) {
      const token = await refreshToken();
      res = token ? await send(token) : res;
      if (res.status === 401) emit('onSessionEnded');
    }
    if (res.status === 403 && (await readCode(res)) === 'user_blocked') emit('onBlocked');
    return res;
  };
  return createClient<paths>({ baseUrl, fetch: authedFetch });
}

export const apiClient = createApiClient();

/**
 * Throws ApiError unless the answer is a success. openapi-fetch has already read the error body
 * of a non-2xx answer, so pass its parsed `error` too; the response is only a fallback.
 */
export async function ensureOk(res: Response, parsedError?: unknown): Promise<void> {
  if (res.ok) return;
  const parsed = parsedError as { code?: unknown; errors?: unknown } | undefined;
  const fromBody = parsed?.code;
  throw new ApiError(res.status, typeof fromBody === 'string' ? fromBody : await readCode(res), readFields(parsed?.errors));
}
