import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { supabase } from '@/lib/supabase';
import { AuthProvider } from './AuthProvider';
import { useAuthedQuery } from './useAuthedQuery';

const getSession = supabase.auth.getSession as jest.Mock;
const queryFn = jest.fn().mockResolvedValue('data');

function Probe() {
  const q = useAuthedQuery({ queryKey: ['probe'], queryFn });
  return <Text>{q.data ?? 'none'}</Text>;
}
const renderProbe = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })}>
      <AuthProvider><Probe /></AuthProvider>
    </QueryClientProvider>,
  );

beforeEach(() => jest.clearAllMocks());

describe('BUG-0025 useAuthedQuery', () => {
  it('makes no call while the session is restoring', async () => {
    getSession.mockReturnValue(new Promise(() => {}));
    await renderProbe();
    expect(queryFn).not.toHaveBeenCalled();
  });

  it('makes no call while signed out', async () => {
    getSession.mockResolvedValue({ data: { session: null }, error: null });
    await renderProbe();
    await new Promise((r) => setTimeout(r, 20));
    expect(queryFn).not.toHaveBeenCalled();
  });

  it('runs once signed in', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } }, error: null });
    await renderProbe();
    await waitFor(() => expect(screen.getByText('data')).toBeTruthy());
  });
});
