import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { AuthProvider } from './AuthProvider';
import { HomeScreen } from './HomeScreen';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), setParams: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

const getSession = supabase.auth.getSession as jest.Mock;
const signOut = supabase.auth.signOut as jest.Mock;

const renderHome = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } })}>
      <AuthProvider><HomeScreen /></AuthProvider>
    </QueryClientProvider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = jest.fn(async () => new Response('{}', { status: 200 })) as never;
  getSession.mockResolvedValue({ data: { session: { access_token: 't', user: { id: 'u1', phone: '381600000201' } } }, error: null });
});

const me = (over: object) => ({ id: 'u1', phone: '381600000201', role: 'client', name: 'Ana Marković', worker: null, ...over });
const answer = (body: object) => (global.fetch = jest.fn(async () => new Response(JSON.stringify(body), { status: 200 })) as never);

it('US-0022 AC1 greets a client by name', async () => {
  answer(me({}));
  await renderHome();
  expect(await screen.findByText('Hi Ana Marković')).toBeTruthy();
  expect(screen.queryByText('Signed in')).toBeNull();
  expect(screen.queryByText(/waiting for approval/)).toBeNull();
});

it('US-0023 AC4 greets a pending worker by name with the approval banner', async () => {
  answer(me({ role: 'worker', name: 'Jelena Ilić', worker: { bio: null, approved: false, trades: [], areas: [] } }));
  await renderHome();
  expect(await screen.findByText('Hi Jelena Ilić')).toBeTruthy();
  expect(screen.getByText("Your profile is waiting for approval. You'll see jobs once an admin approves it.")).toBeTruthy();
});

it('an approved worker sees no approval banner', async () => {
  answer(me({ role: 'worker', worker: { bio: null, approved: true, trades: [], areas: [] } }));
  await renderHome();
  expect(await screen.findByText('Hi Ana Marković')).toBeTruthy();
  expect(screen.queryByText(/waiting for approval/)).toBeNull();
});

it('greets the signed-in user by phone', async () => {
  await renderHome();
  expect(await screen.findByText('Signed in as +381 60 000 0201')).toBeTruthy();
});

it('asks for confirmation before signing out and Cancel keeps the session', async () => {
  await renderHome();
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
  expect(screen.getByText('Sign out?')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByText('Sign out?')).toBeNull();
  expect(signOut).not.toHaveBeenCalled();
});

it('AC4 confirming clears this device session', async () => {
  await renderHome();
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
  const buttons = screen.getAllByRole('button', { name: 'Sign out' });
  await fireEvent.press(buttons[buttons.length - 1]);
  await waitFor(() => expect(signOut).toHaveBeenCalledWith({ scope: 'local' }));
  await waitFor(() => expect(screen.queryByText('Sign out?')).toBeNull());
});

it('US-0025 AC1 opens the profile from the Profile entry on home', async () => {
  answer(me({}));
  await renderHome();
  await fireEvent.press(await screen.findByRole('button', { name: 'Profile' }));
  expect(mockPush).toHaveBeenCalledWith('/profile');
});
