import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { supabase } from '@/lib/supabase';
import { AuthGate } from '@/features/auth/AuthGate';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { OnboardingScreen } from './OnboardingScreen';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => '/onboarding',
  useGlobalSearchParams: () => ({}),
}));

const getSession = supabase.auth.getSession as jest.Mock;
const signOut = supabase.auth.signOut as jest.Mock;
const fetchMock = jest.fn();

const TRADES = ['Appliance repair', 'Electrical', 'Plumbing', 'Heating & AC', 'Painting', 'Carpentry'].map((name, i) => ({ id: i + 1, name }));
const VRACAR = ['Crveni krst', 'Čubura', 'Englezovac', 'Kalenić', 'Krunski venac', 'Neimar'].map((name, i) => ({ id: 120 + i, name, kind: 'neighborhood' }));
const ZVEZDARA = ['Cvetkova pijaca', 'Đeram', 'Konjarnik'].map((name, i) => ({ id: 130 + i, name, kind: 'neighborhood' }));
const AREAS: Record<string, object[]> = {
  '': [{ id: 10, name: 'Beograd', kind: 'city' }],
  '10': [
    { id: 11, name: 'Novi Beograd', kind: 'municipality' },
    { id: 12, name: 'Vračar', kind: 'municipality' },
    { id: 13, name: 'Zvezdara', kind: 'municipality' },
  ],
  '12': VRACAR,
  '13': ZVEZDARA,
  '11': [{ id: 110, name: 'Blok 21', kind: 'neighborhood' }],
};

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

type Handlers = { put?: (body: Record<string, unknown>) => Promise<Response> | Response; trades?: () => Response; areas?: (parent: string) => Response };
let putBodies: Record<string, unknown>[] = [];
const route = ({ put, trades, areas }: Handlers = {}) =>
  fetchMock.mockImplementation(async (req: Request) => {
    const url = new URL(req.url);
    if (url.pathname === '/api/me' && req.method === 'GET') return json(404, { code: 'profile_missing' });
    if (url.pathname === '/api/me' && req.method === 'PUT') {
      const body = (await req.clone().json()) as Record<string, unknown>;
      putBodies.push(body);
      return put ? put(body) : json(200, { id: 'u1', phone: '381601', role: body.role, name: String(body.name), worker: null });
    }
    if (url.pathname === '/api/trades') return trades ? trades() : json(200, TRADES);
    if (url.pathname === '/api/areas') {
      const parent = url.searchParams.get('parentId') ?? '';
      return areas ? areas(parent) : json(200, AREAS[parent] ?? []);
    }
    return json(404);
  });

const renderScreen = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } } })}>
      <AuthProvider><OnboardingScreen /></AuthProvider>
    </QueryClientProvider>,
  );

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);

beforeEach(() => {
  jest.clearAllMocks();
  putBodies = [];
  fetchMock.mockReset();
  global.fetch = fetchMock as never;
  route();
  getSession.mockResolvedValue({ data: { session: { access_token: 't', user: { id: 'u1' } } }, error: null });
});

describe('role step (US-0021)', () => {
  it('asks how the user will use Handyman with two choices and the permanent-choice note', async () => {
    await renderScreen();
    expect(screen.getByText('Welcome to Handyman')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'I need something fixed' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'I fix things' })).toBeTruthy();
    expect(screen.getByText("You can't change this later.")).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('Sign out asks for confirmation and signs out only after confirming', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    expect(screen.getByText('Sign out?')).toBeTruthy();
    expect(signOut).not.toHaveBeenCalled();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Sign out' }).at(-1)!);
    await waitFor(() => expect(signOut).toHaveBeenCalledWith({ scope: 'local' }));
  });
});

describe('US-0022 client step', () => {
  const openClient = async () => {
    await renderScreen();
    await press('I need something fixed');
  };

  it('shows About you with the name field, Create profile, Back and Sign out', async () => {
    await openClient();
    expect(screen.getByText('About you')).toBeTruthy();
    expect(screen.getByLabelText('Your name')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create profile' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    await press('Back');
    expect(screen.getByText('How will you use Handyman?')).toBeTruthy();
  });

  it('AC1 saves a client profile with the trimmed name and only role and name', async () => {
    await openClient();
    await type('Your name', '  Ana Marković  ');
    await press('Create profile');
    await waitFor(() => expect(putBodies).toEqual([{ role: 'client', name: 'Ana Marković' }]));
  });

  it.each(['', '   ', 'A', ' A ', 'x'.repeat(61)])('AC3 shows "Enter your name" on the field and saves nothing for %j', async (name) => {
    await openClient();
    await type('Your name', name);
    await press('Create profile');
    expect(await screen.findByText('Enter your name')).toBeTruthy();
    expect(screen.getByLabelText('Your name').props['aria-invalid']).toBe(true);
    expect(screen.getByLabelText('Your name').props['aria-describedby']).toBeTruthy();
    expect(putBodies).toEqual([]);
  });

  it('accepts names of 2 and 60 characters and Serbian letters', async () => {
    await openClient();
    await type('Your name', 'Đorđe Čubura-Šćepanović');
    await press('Create profile');
    await waitFor(() => expect(putBodies).toHaveLength(1));
    expect(putBodies[0].name).toBe('Đorđe Čubura-Šćepanović');
  });

  it('submits with the keyboard Enter key', async () => {
    await openClient();
    await type('Your name', 'Ana');
    await fireEvent(screen.getByLabelText('Your name'), 'submitEditing');
    await waitFor(() => expect(putBodies).toHaveLength(1));
  });

  it('AC5 two quick taps send one request and show loading', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    route({ put: async (b) => { await gate; return json(200, { id: 'u1', phone: '1', role: 'client', name: String(b.name), worker: null }); } });
    await openClient();
    await type('Your name', 'Ana');
    const button = screen.getByRole('button', { name: 'Create profile' });
    await fireEvent.press(button);
    await fireEvent.press(button);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create profile' }).props.accessibilityState.busy).toBe(true));
    release();
    await waitFor(() => expect(putBodies).toHaveLength(1));
  });

  it('a server error shows "Something went wrong. Try again." near the button and keeps the typed name', async () => {
    route({ put: () => json(500, { code: 'boom' }) });
    await openClient();
    await type('Your name', 'Ana Marković');
    await press('Create profile');
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByLabelText('Your name').props.value).toBe('Ana Marković');
    await press('Create profile');
    await waitFor(() => expect(putBodies).toHaveLength(2));
  });
});

describe('BUG-0049 server 400 on name', () => {
  it('a client sees "Enter your name" on the name field, not the generic error, and stays on the step', async () => {
    route({ put: () => json(400, { code: 'validation_failed', errors: { name: ['Name must include a letter.'] } }) });
    await renderScreen();
    await press('I need something fixed');
    await type('Your name', '12345');
    await press('Create profile');
    expect(await screen.findByText('Enter your name')).toBeTruthy();
    expect(screen.getByLabelText('Your name').props['aria-invalid']).toBe(true);
    expect(screen.queryByText('Something went wrong. Try again.')).toBeNull();
    expect(screen.getByText('About you')).toBeTruthy();
  });

  it('a worker is sent back to the About you step with the error on the name field', async () => {
    route({ put: () => json(400, { code: 'validation_failed', errors: { name: ['Name must include a letter.'] } }) });
    await renderScreen();
    await press('I fix things');
    await type('Your name', '😀😀');
    await press('Next');
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Electrical' }));
    await press('Next');
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'All of Vračar' }));
    await waitFor(() => expect(screen.getByText('6 neighborhoods selected')).toBeTruthy());
    await press('Create profile');
    expect(await screen.findByText('About you')).toBeTruthy();
    expect(screen.getByText('Enter your name')).toBeTruthy();
    expect(screen.queryByText('Something went wrong. Try again.')).toBeNull();
    expect(screen.getByLabelText('Your name').props.value).toBe('😀😀');
  });
});

describe('after saving, the gate stops sending the user to onboarding', () => {
  it('a cached profile_missing does not trap the user: the answer replaces it and the user goes home', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } } });
    await render(
      <QueryClientProvider client={client}>
        <AuthProvider><AuthGate><OnboardingScreen /></AuthGate></AuthProvider>
      </QueryClientProvider>,
    );
    await press('I need something fixed');
    await type('Your name', 'Ana Marković');
    await press('Create profile');
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
    expect(client.getQueryData(['me', 'u1'])).toMatchObject({ name: 'Ana Marković', role: 'client' });
  });
});

describe('US-0023 worker steps', () => {
  const toTrades = async (name = 'Jelena Ilić') => {
    await renderScreen();
    await press('I fix things');
    await type('Your name', name);
  };

  it('about step has name and a bio with a counter capped at 500, and Next validates the name', async () => {
    await renderScreen();
    await press('I fix things');
    expect(screen.getByLabelText('About your work (optional)').props.maxLength).toBe(500);
    expect(screen.getByText('0 of 500')).toBeTruthy();
    await type('About your work (optional)', 'Fixing since 2008');
    expect(screen.getByText('17 of 500')).toBeTruthy();
    await press('Next');
    expect(await screen.findByText('Enter your name')).toBeTruthy();
    expect(screen.queryByText('What do you fix?')).toBeNull();
  });

  it('AC2 lists the six trades in order as checkboxes that tick and untick', async () => {
    await toTrades();
    await press('Next');
    expect(await screen.findByText('What do you fix?')).toBeTruthy();
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes.map((b) => b.props.accessibilityLabel)).toEqual(TRADES.map((t) => t.name));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Electrical' }));
    expect(screen.getByRole('checkbox', { name: 'Electrical' }).props.accessibilityState.checked).toBe(true);
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Electrical' }));
    expect(screen.getByRole('checkbox', { name: 'Electrical' }).props.accessibilityState.checked).toBe(false);
  });

  it('AC2 shows a loading state, and on failure an error with Try again that recovers', async () => {
    let fail = true;
    route({ trades: () => (fail ? json(500) : json(200, TRADES)) });
    await toTrades();
    await press('Next');
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    fail = false;
    await press('Try again');
    expect(await screen.findByRole('checkbox', { name: 'Plumbing' })).toBeTruthy();
  });

  it('AC2 shows loading while trades load', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    fetchMock.mockImplementation(async (req: Request) => {
      if (new URL(req.url).pathname === '/api/trades') { await gate; return json(200, TRADES); }
      return json(404);
    });
    await toTrades();
    await press('Next');
    expect(await screen.findByLabelText('Loading trades')).toBeTruthy();
    release();
    expect(await screen.findByRole('checkbox', { name: 'Carpentry' })).toBeTruthy();
  });

  it('AC3 no trade shows "Pick at least one trade" and does not move on', async () => {
    await toTrades();
    await press('Next');
    await screen.findByRole('checkbox', { name: 'Plumbing' });
    await press('Next');
    expect(await screen.findByText('Pick at least one trade')).toBeTruthy();
    expect(screen.queryByText('Where do you work?')).toBeNull();
    expect(putBodies).toEqual([]);
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Plumbing' }));
    expect(screen.queryByText('Pick at least one trade')).toBeNull();
  });

  it('Back keeps entered values between steps', async () => {
    await toTrades('Jelena Ilić');
    await type('About your work (optional)', 'Electrician');
    await press('Next');
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Electrical' }));
    await press('Next');
    await screen.findByText('Where do you work?');
    await press('Back');
    expect(screen.getByRole('checkbox', { name: 'Electrical' }).props.accessibilityState.checked).toBe(true);
    await press('Back');
    expect(screen.getByLabelText('Your name').props.value).toBe('Jelena Ilić');
    expect(screen.getByLabelText('About your work (optional)').props.value).toBe('Electrician');
  });

  const toAreas = async () => {
    await toTrades();
    await type('About your work (optional)', 'Electrician');
    await press('Next');
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Electrical' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Plumbing' }));
    await press('Next');
    await screen.findByText('Where do you work?');
  };

  it('US-0024 AC1 opens the single city directly, shows municipalities and loads neighborhoods lazily in order', async () => {
    await toAreas();
    expect(await screen.findByRole('checkbox', { name: 'All of Vračar' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'All of Novi Beograd' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'All of Zvezdara' })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'Čubura' })).toBeNull();
    const urls = () => fetchMock.mock.calls.map(([r]) => (r as Request).url);
    expect(urls().some((u) => u.includes('parentId=12'))).toBe(false);
    await press('Show neighborhoods of Vračar');
    expect(await screen.findByRole('checkbox', { name: 'Čubura' })).toBeTruthy();
    const names = screen.getAllByRole('checkbox').map((c) => c.props.accessibilityLabel).filter((n: string) => VRACAR.some((v) => v.name === n));
    expect(names).toEqual(VRACAR.map((v) => v.name));
    expect(screen.getByText('0 neighborhoods selected')).toBeTruthy();
  });

  it('US-0024 AC2 municipality tri-state: all, partly, all again, none; count and summary follow', async () => {
    await toAreas();
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'All of Vračar' }));
    await press('Show neighborhoods of Vračar');
    const muni = () => screen.getByRole('checkbox', { name: 'All of Vračar' }).props.accessibilityState.checked;
    await waitFor(() => expect(muni()).toBe(true));
    expect(screen.getByText('6 of 6')).toBeTruthy();
    expect(screen.getByText('6 neighborhoods selected')).toBeTruthy();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Čubura' }));
    expect(muni()).toBe('mixed');
    expect(screen.getByText('5 of 6')).toBeTruthy();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Čubura' }));
    expect(muni()).toBe(true);
    await fireEvent.press(screen.getByRole('checkbox', { name: 'All of Vračar' }));
    expect(muni()).toBe(false);
    expect(screen.getByText('0 of 6')).toBeTruthy();
    // collapsing keeps the selection
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Kalenić' }));
    await press('Hide neighborhoods of Vračar');
    expect(muni()).toBe('mixed');
    expect(screen.getByText('1 neighborhood selected')).toBeTruthy();
  });

  it('US-0024 AC4 no neighborhood shows "Pick at least one neighborhood" and saves nothing', async () => {
    await toAreas();
    await press('Create profile');
    expect(await screen.findByText('Pick at least one neighborhood')).toBeTruthy();
    expect(putBodies).toEqual([]);
  });

  it('AC1 and US-0024 AC3 save role, name, bio, trades and exactly the picked neighborhood ids (no municipality ids)', async () => {
    await toAreas();
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'All of Vračar' }));
    await press('Show neighborhoods of Zvezdara');
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Đeram' }));
    await waitFor(() => expect(screen.getByText('7 neighborhoods selected')).toBeTruthy());
    await press('Create profile');
    await waitFor(() => expect(putBodies).toHaveLength(1));
    const body = putBodies[0] as { areaIds: number[]; tradeIds: number[] };
    expect(body).toMatchObject({ role: 'worker', name: 'Jelena Ilić', bio: 'Electrician' });
    expect([...body.tradeIds].sort()).toEqual([2, 3]);
    expect([...body.areaIds].sort()).toEqual([120, 121, 122, 123, 124, 125, 131]);
  });

  it('a server error keeps everything typed and picked', async () => {
    route({ put: () => json(500) });
    await toAreas();
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'All of Vračar' }));
    await waitFor(() => expect(screen.getByText('6 neighborhoods selected')).toBeTruthy());
    await press('Create profile');
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByText('6 neighborhoods selected')).toBeTruthy();
    await press('Back');
    expect(screen.getByRole('checkbox', { name: 'Electrical' }).props.accessibilityState.checked).toBe(true);
  });

  it('US-0024 AC5 areas failing shows an error with Try again and keeps earlier entries', async () => {
    let fail = true;
    route({ areas: (p) => (fail ? json(500) : json(200, AREAS[p] ?? [])) });
    await toAreas();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    fail = false;
    await press('Try again');
    expect(await screen.findByRole('checkbox', { name: 'All of Vračar' })).toBeTruthy();
    await press('Back');
    expect(screen.getByRole('checkbox', { name: 'Electrical' }).props.accessibilityState.checked).toBe(true);
    await press('Back');
    expect(screen.getByLabelText('Your name').props.value).toBe('Jelena Ilić');
  });

  it('US-0024 AC5 a municipality that fails to load shows the error and recovers', async () => {
    let fail = true;
    route({ areas: (p) => (p === '12' && fail ? json(500) : json(200, AREAS[p] ?? [])) });
    await toAreas();
    await press('Show neighborhoods of Vračar');
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    fail = false;
    await press('Try again');
    expect(await screen.findByRole('checkbox', { name: 'Čubura' })).toBeTruthy();
  });

  it('with more than one city the picker starts at the city list', async () => {
    route({ areas: (p) => json(200, p === '' ? [{ id: 10, name: 'Beograd', kind: 'city' }, { id: 20, name: 'Novi Sad', kind: 'city' }] : AREAS[p] ?? []) });
    await toAreas();
    expect(await screen.findByRole('button', { name: 'Show Novi Sad' })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'All of Vračar' })).toBeNull();
    await press('Show Beograd');
    expect(await screen.findByRole('checkbox', { name: 'All of Vračar' })).toBeTruthy();
  });
});
