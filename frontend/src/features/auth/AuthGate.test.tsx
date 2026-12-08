import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { supabase } from '@/lib/supabase';
import { AuthGate } from './AuthGate';
import { AuthProvider } from './AuthProvider';
import { useMe } from '@/features/me/useMe';

const mockReplace = jest.fn();
let mockPathname = '/home';
let mockParams: { redirect?: string } = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => mockPathname,
  useGlobalSearchParams: () => mockParams,
}));

const getSession = supabase.auth.getSession as jest.Mock;
const onAuthStateChange = supabase.auth.onAuthStateChange as jest.Mock;
const session = { user: { phone: '381600000201' } };

const fetchMock = jest.fn();
const answer = (status: number, body?: object) =>
  fetchMock.mockImplementation(async () =>
    new Response(body ? JSON.stringify(body) : null, { status, headers: { 'content-type': 'application/json' } }));
const renderGate = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } })}>
      <AuthProvider><AuthGate><Text>app</Text></AuthGate></AuthProvider>
    </QueryClientProvider>,
  );
const loading = () => screen.queryByRole('progressbar');

beforeEach(() => {
  jest.clearAllMocks();
  fetchMock.mockReset();
  global.fetch = fetchMock as never;
  answer(200, {});
  mockPathname = '/home';
  mockParams = {};
  getSession.mockResolvedValue({ data: { session: null }, error: null });
});

describe('US-0021 onboarding redirect', () => {
  const signedIn = () => getSession.mockResolvedValue({ data: { session }, error: null });

  it('AC2 a user without a profile is sent from any protected screen to onboarding, content never shown', async () => {
    signedIn();
    answer(404, { code: 'profile_missing' });
    mockPathname = '/jobs/42';
    await renderGate();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/onboarding'));
    expect(screen.queryByText('app')).toBeNull(); // covered, hidden from users and screen readers
    expect(loading()).toBeTruthy();
  });

  it('AC2 does not show the protected screen while the profile is being checked', async () => {
    signedIn();
    fetchMock.mockImplementation(() => new Promise(() => {}));
    await renderGate();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByText('app')).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('AC1 stays on onboarding without looping and calls GET /me once (BUG-0031)', async () => {
    signedIn();
    answer(404, { code: 'profile_missing' });
    mockPathname = '/onboarding';
    await renderGate();
    await waitFor(() => expect(loading()).toBeNull());
    expect(screen.getByText('app')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('AC4 a user with a profile who opens onboarding goes home', async () => {
    signedIn();
    mockPathname = '/onboarding';
    await renderGate();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
    expect(screen.queryByText('app')).toBeNull();
  });

  it('AC4 a user with a profile on a protected screen is left alone', async () => {
    signedIn();
    mockPathname = '/jobs/42';
    await renderGate();
    await waitFor(() => expect(loading()).toBeNull());
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it.each([
    ['another 404 code', 404, { code: 'job_not_found' }],
    ['a 404 without body', 404, undefined],
    ['a 5xx', 503, undefined],
  ])('AC5 %s is not "no profile": onboarding goes to home where the error shows', async (_n, status, body) => {
    signedIn();
    answer(status, body);
    mockPathname = '/onboarding';
    await renderGate();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
    expect(mockReplace).not.toHaveBeenCalledWith('/onboarding');
  });

  it('AC5 a generic error on a protected screen does not redirect', async () => {
    signedIn();
    answer(503);
    await renderGate();
    await waitFor(() => expect(loading()).toBeNull());
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe('AuthGate', () => {
  it('shows a loading screen and does not redirect while the session is restored', async () => {
    getSession.mockReturnValue(new Promise(() => {}));
    await renderGate();
    expect(loading()).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('BUG-0025 hides the covered screen from screen readers while the session is restored', async () => {
    getSession.mockReturnValue(new Promise(() => {}));
    await renderGate();
    expect(screen.queryByText('app')).toBeNull(); // default queries skip hidden elements
    expect(screen.getByText('app', { includeHiddenElements: true })).toBeTruthy();
  });

  it('AC1 stays on the protected screen when a session is restored', async () => {
    getSession.mockResolvedValue({ data: { session }, error: null });
    await renderGate();
    await waitFor(() => expect(loading()).toBeNull());
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('AC2 sends a signed-out user from a protected screen to sign-in, remembering the screen', async () => {
    mockPathname = '/jobs/42';
    await renderGate();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({ pathname: '/', params: { redirect: '/jobs/42' } }));
  });

  it('AC2 does not remember the default home as a redirect', async () => {
    await renderGate();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({ pathname: '/', params: {} }));
  });

  it('AC2 sends a user who just signed in to the screen they asked for', async () => {
    mockPathname = '/code';
    mockParams = { redirect: '/jobs/42' };
    getSession.mockResolvedValue({ data: { session }, error: null });
    await renderGate();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/jobs/42'));
  });

  it.each(['https://evil.com', '//evil.com', 'javascript:alert(1)'])(
    'AC2 ignores the unsafe redirect target %p',
    async (redirect) => {
      mockPathname = '/code';
      mockParams = { redirect };
      getSession.mockResolvedValue({ data: { session }, error: null });
      await renderGate();
      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
    },
  );

  it.each(['/', '/code'])('AC3 sends a signed-in user from %p to home', async (path) => {
    mockPathname = path;
    getSession.mockResolvedValue({ data: { session }, error: null });
    await renderGate();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
  });

  it.each(['/', '/code'])('BUG-0042 does not call GET /me on the public path %p', async (path) => {
    mockPathname = path;
    getSession.mockResolvedValue({ data: { session }, error: null });
    await renderGate();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('leaves a signed-out user on the sign-in screen', async () => {
    mockPathname = '/';
    await renderGate();
    await waitFor(() => expect(loading()).toBeNull());
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it.each([
    ['an error result', () => getSession.mockResolvedValue({ data: { session: null }, error: { message: 'Invalid Refresh Token' } })],
    ['a thrown error', () => getSession.mockRejectedValue(new Error('refresh failed'))],
  ])('AC5 ends on sign-in after a refresh failure (%s)', async (_n, arrange) => {
    arrange();
    await renderGate();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({ pathname: '/', params: {} }));
    expect(loading()).toBeTruthy(); // covered until the navigation lands, never a blank error screen
  });

  it('BUG-0043 a screen that also reads the profile, mounted after the gate got its answer, does not call GET /me again', async () => {
    getSession.mockResolvedValue({ data: { session }, error: null });
    function Late() {
      const [show, setShow] = useState(false);
      useEffect(() => { const t = setTimeout(() => setShow(true), 300); return () => clearTimeout(t); }, []);
      return show ? <Reader /> : null;
    }
    function Reader() {
      useMe();
      return <Text>reader</Text>;
    }
    const view = await render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })}>
        <AuthProvider><AuthGate><Late /></AuthGate></AuthProvider>
      </QueryClientProvider>,
    );
    await act(async () => { await new Promise((r) => setTimeout(r, 700)); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('BUG-0043 a blocked answer shows only the blocked message and never navigates (no stable URL is promised)', async () => {
    getSession.mockResolvedValue({ data: { session }, error: null });
    answer(403, { status: 403, code: 'user_blocked' });
    await renderGate();
    expect(await screen.findByText('Your account has been blocked. Contact support.')).toBeTruthy();
    expect(screen.queryByText('app')).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('signs out when another tab signs out', async () => {
    getSession.mockResolvedValue({ data: { session }, error: null });
    await renderGate();
    await waitFor(() => expect(loading()).toBeNull());
    const listener = onAuthStateChange.mock.calls[0][0];
    await act(async () => listener('SIGNED_OUT', null));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({ pathname: '/', params: {} }));
  });
});
