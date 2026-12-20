import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configure, render } from '@testing-library/react-native';
import { supabase } from '@/lib/supabase';
import { AuthProvider } from '@/features/auth/AuthProvider';
import type { ClientBid, ClientJob } from './requestUtils';

// A cold first render (module compile) can exceed the 1 s default on a busy machine.
configure({ asyncUtilTimeout: 5000 });

/** Shared helpers for the E04 app tests: fake API answers and a provider tree. */
export const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export const problem = (status: number, code: string, errors?: Record<string, string[]>) =>
  json(status, { code, status, ...(errors ? { errors } : {}) });

export const NEIMAR = { id: 121, name: 'Neimar', parentId: 12, parentName: 'Vračar' };
export const CUBURA = { id: 122, name: 'Čubura', parentId: 12, parentName: 'Vračar' };
export const TRADES = ['Appliance repair', 'Electrical', 'Plumbing', 'Heating & AC'].map((name, i) => ({ id: i + 1, name }));

export const clientMe = (over: object = {}) => ({
  id: 'u1', phone: '+381600000204', role: 'client', name: 'Petar Stojanović', worker: null, homeArea: NEIMAR, ...over,
});
export const workerMe = () => ({
  id: 'u1', phone: '+381600000103', role: 'worker', name: 'Nikola Đorđević',
  worker: { bio: null, approved: true, trades: [], areas: [] }, homeArea: null,
});

export const bid = (over: Partial<ClientBid> = {}): ClientBid => ({
  id: 'b1', workerId: 'w1', workerName: 'Jelena Ilić', workerRatingAverage: null, workerRatingCount: 0,
  arrivalWindowStart: '2026-12-09T08:00:00Z', arrivalWindowEnd: '2026-12-09T11:00:00Z',
  diagnosticFee: 1500, hourlyRate: 2500, note: null, status: 'active', createdAt: new Date(Date.now() - 4 * 3600_000).toISOString(),
  ...over,
});

export const job = (over: Partial<ClientJob> = {}): ClientJob => ({
  id: 'j1', number: 12, title: 'Dishwasher does not drain', description: 'Water stays in the bottom after every wash.',
  trade: TRADES[0], area: CUBURA, street: 'Njegoševa', houseNumber: '24', entrance: null, floor: null, apartment: null, addressNote: null,
  status: 'open', createdAt: '2026-12-08T10:00:00Z', photoCount: 0, photos: [], bidCount: 0, bids: [], ...over,
});

export const AREAS: Record<string, object[]> = {
  '': [{ id: 10, name: 'Beograd', kind: 'city' }],
  '10': [{ id: 12, name: 'Vračar', kind: 'municipality' }, { id: 13, name: 'Zvezdara', kind: 'municipality' }],
  '12': [{ id: 121, name: 'Neimar', kind: 'neighborhood' }, { id: 122, name: 'Čubura', kind: 'neighborhood' }],
  '13': [{ id: 131, name: 'Đeram', kind: 'neighborhood' }],
};

/** Reference answers shared by every E04 test: GET /api/trades and GET /api/areas. */
export function referenceAnswer(url: URL): Response | null {
  if (url.pathname === '/api/trades') return json(200, TRADES);
  if (url.pathname === '/api/areas') return json(200, AREAS[url.searchParams.get('parentId') ?? ''] ?? []);
  return null;
}

export function newQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } } });
}

export function signIn() {
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({
    data: { session: { access_token: 't', user: { id: 'u1', phone: '381600000204' } } },
    error: null,
  });
}

/** Wraps `fetch` so tests can write `(req: Request) => Response` for both Request and (url, init) calls. */
export function installFetch(handler: (req: Request, url: URL) => Response | Promise<Response>) {
  const mock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input as string, init);
    return handler(req, new URL(req.url));
  });
  global.fetch = mock as never;
  return mock;
}

export const renderWithProviders = (ui: React.ReactElement, queryClient = newQueryClient()) =>
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>{ui}</AuthProvider>
    </QueryClientProvider>,
  );
