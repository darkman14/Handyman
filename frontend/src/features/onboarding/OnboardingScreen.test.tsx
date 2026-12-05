import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { supabase } from '@/lib/supabase';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { OnboardingScreen } from './OnboardingScreen';

const getSession = supabase.auth.getSession as jest.Mock;
const signOut = supabase.auth.signOut as jest.Mock;

const renderScreen = () => render(<AuthProvider><OnboardingScreen /></AuthProvider>);

beforeEach(() => {
  jest.clearAllMocks();
  getSession.mockResolvedValue({ data: { session: { access_token: 't', user: { id: 'u1' } } }, error: null });
});

describe('OnboardingScreen', () => {
  it('AC1 asks how the user will use Handyman with two choices and the permanent-choice note', async () => {
    await renderScreen();
    expect(screen.getByText('Welcome to Handyman')).toBeTruthy();
    expect(screen.getByText('How will you use Handyman?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'I need something fixed' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'I fix things' })).toBeTruthy();
    expect(screen.getByText('Post a repair and get offers from local workers')).toBeTruthy();
    expect(screen.getByText('Get repair jobs in the neighborhoods you cover')).toBeTruthy();
    expect(screen.getByText("You can't change this later.")).toBeTruthy();
    expect(screen.queryByText('Something went wrong. Try again.')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a choice card opens its placeholder step and Back returns to step 1', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'I fix things' }));
    expect(screen.getByText('Worker setup is coming soon.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText('How will you use Handyman?')).toBeTruthy();
  });

  it('AC3 Sign out asks for confirmation and signs out only after confirming', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    expect(screen.getByText('Sign out?')).toBeTruthy();
    expect(signOut).not.toHaveBeenCalled();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Sign out' }).at(-1)!);
    await waitFor(() => expect(signOut).toHaveBeenCalledWith({ scope: 'local' }));
  });
});
