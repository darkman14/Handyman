import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { supabase } from '@/lib/supabase';
import { AuthGate } from './AuthGate';
import { AuthProvider, useAuth } from './AuthProvider';
import { HomeScreen } from './HomeScreen';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn(), setParams: jest.fn() }),
  useLocalSearchParams: () => ({}),
  usePathname: () => '/home',
  useGlobalSearchParams: () => ({}),
}));

const getSession = supabase.auth.getSession as jest.Mock;
const refreshSession = supabase.auth.refreshSession as jest.Mock;
const signOut = supabase.auth.signOut as jest.Mock;
const session = (token: string) => ({ access_token: token, user: { id: 'u1', phone: '381600000201' } });
const fetchMock = jest.fn();

// A worker: a client home also loads My requests, which would add calls these /api/me tests don't count.
const ME = { id: 'u1', phone: '381600000201', role: 'worker', name: 'Ana Marković', worker: { bio: null, approved: true, trades: [], areas: [] } };

const json = (status: number, body?: object) =>
  new Response(body ? JSON.stringify(body) : null, { status, headers: { 'content-type': 'application/problem+json' } });

function Status() {
  const { status, sessionEnded } = useAuth();
  return <Text>{`status:${status} ended:${sessionEnded}`}</Text>;
}

const renderHome = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } })}>
      <AuthProvider>
        <AuthGate>
          <HomeScreen />
          <Status />
        </AuthGate>
      </AuthProvider>
    </QueryClientProvider>,
  );

const authHeaders = () => fetchMock.mock.calls.map(([req]) => (req as Request).headers.get('Authorization'));

beforeEach(() => {
  jest.clearAllMocks();
  fetchMock.mockReset();
  global.fetch = fetchMock as never;
  getSession.mockResolvedValue({ data: { session: session('t1') }, error: null });
  refreshSession.mockResolvedValue({ data: { session: session('t2') }, error: null });
});

describe('home calls GET /api/me', () => {
  it('AC1 shows loading, then the greeting, sending the access token', async () => {
    // hold the response back so the loading state is observable on any machine speed
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    fetchMock.mockImplementation(async () => {
      await gate;
      return json(200, ME);
    });
    await renderHome();
    expect(await screen.findByLabelText('Loading')).toBeTruthy();
    expect(screen.queryByText('Hi Ana Marković')).toBeNull();
    release();
    expect(await screen.findByText('Hi Ana Marković')).toBeTruthy();
    expect((fetchMock.mock.calls[0][0] as Request).url).toBe('http://api.test/api/me');
    expect(authHeaders()).toEqual(['Bearer t1']);
  });

  it('AC2 retries once with a refreshed token after 401', async () => {
    fetchMock.mockImplementationOnce(async () => json(401)).mockImplementationOnce(async () => json(200, ME));
    await renderHome();
    expect(await screen.findByText('Hi Ana Marković')).toBeTruthy();
    expect(authHeaders()).toEqual(['Bearer t1', 'Bearer t2']);
    expect(signOut).not.toHaveBeenCalled();
  });

  it('AC3 signs out once and flags the ended session when 401 persists', async () => {
    fetchMock.mockImplementation(async () => json(401));
    await renderHome();
    expect(await screen.findByText('status:signedOut ended:true', { includeHiddenElements: true })).toBeTruthy();
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('AC4 403 user_blocked covers the app with the blocked screen and one Sign out button', async () => {
    fetchMock.mockImplementation(async () => json(403, { code: 'user_blocked' }));
    await renderHome();
    expect(await screen.findByText('Your account has been blocked. Contact support.')).toBeTruthy();
    // BUG-0028: only the blocked screen is rendered, nothing else is reachable
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByText(/^status:/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(signOut).toHaveBeenCalledWith({ scope: 'local' }));
    await waitFor(() => expect(screen.queryByText(/has been blocked/)).toBeNull());
  });

  it('403 with another code is a generic error, not the blocked screen', async () => {
    fetchMock.mockImplementation(async () => json(403, { code: 'not_allowed' }));
    await renderHome();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.queryByText(/has been blocked/)).toBeNull();
  });

  it('US-0021 404 profile_missing sends the user to onboarding, not the generic error', async () => {
    fetchMock.mockImplementation(async () => json(404, { code: 'profile_missing' }));
    await renderHome();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/onboarding'));
    expect(screen.queryByText('Something went wrong. Try again.')).toBeNull();
  });

  it('US-0021 AC5 404 with another code or no body is still the generic error', async () => {
    fetchMock.mockImplementationOnce(async () => json(404, { code: 'job_not_found' }));
    await renderHome();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('US-0021 AC5 404 without a body is still the generic error', async () => {
    fetchMock.mockImplementationOnce(async () => json(404));
    await renderHome();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('US-0021 AC5 403 user_blocked never shows onboarding', async () => {
    fetchMock.mockImplementation(async () => json(403, { code: 'user_blocked' }));
    await renderHome();
    expect(await screen.findByText(/has been blocked/)).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('AC5 network error shows the error, and Try again repeats the call', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed')).mockImplementationOnce(async () => json(200, ME));
    await renderHome();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Hi Ana Marković')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('AC5 a 5xx shows the error', async () => {
    fetchMock.mockImplementation(async () => json(503));
    await renderHome();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(signOut).not.toHaveBeenCalled();
  });
});
