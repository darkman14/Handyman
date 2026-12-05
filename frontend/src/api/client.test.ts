import { supabase } from '@/lib/supabase';
import { apiBaseUrl, createApiClient, ensureOk, subscribeApiEvents } from './client';

const getSession = supabase.auth.getSession as jest.Mock;
const refreshSession = supabase.auth.refreshSession as jest.Mock;
const fetchMock = jest.fn();
const tok = (t: string) => ({ data: { session: { access_token: t } }, error: null });

beforeEach(() => {
  jest.clearAllMocks();
  fetchMock.mockReset();
  global.fetch = fetchMock as never;
  getSession.mockResolvedValue(tok('t1'));
  refreshSession.mockResolvedValue(tok('t2'));
});

it('derives the base URL without the /api suffix, so a LAN host from the env works', () => {
  expect(apiBaseUrl('http://192.168.1.20:5080/api')).toBe('http://192.168.1.20:5080');
  expect(apiBaseUrl('/api')).toBe('');
});

it('emits session-ended once per failing call and shares a single refresh for concurrent calls', async () => {
  fetchMock.mockImplementation(async () => new Response(null, { status: 401 }));
  const ended = jest.fn();
  const off = subscribeApiEvents({ onSessionEnded: ended });
  const api = createApiClient('http://api.test');
  await Promise.all([api.GET('/api/me'), api.GET('/api/me'), api.GET('/api/me')]);
  off();
  expect(refreshSession).toHaveBeenCalledTimes(1);
  expect(ended).toHaveBeenCalledTimes(3); // the provider ignores repeats
});

describe('ensureOk', () => {
  it('reads the code from the parsed error body when the response body is already used', async () => {
    const res = new Response('{"code":"profile_missing"}', { status: 404 });
    await res.text();
    await expect(ensureOk(res, { code: 'profile_missing' })).rejects.toMatchObject({ status: 404, code: 'profile_missing' });
  });
});
