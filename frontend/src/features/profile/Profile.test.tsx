import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { supabase } from '@/lib/supabase';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { EditProfileScreen } from './EditProfileScreen';
import { EditWorkScreen } from './EditWorkScreen';
import { ProfileScreen } from './ProfileScreen';

const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockSetParams = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush, setParams: mockSetParams }),
  useLocalSearchParams: () => mockParams,
}));

const getSession = supabase.auth.getSession as jest.Mock;
const signOut = supabase.auth.signOut as jest.Mock;
const fetchMock = jest.fn();

const TRADES = ['Appliance repair', 'Electrical', 'Plumbing', 'Heating & AC'].map((name, i) => ({ id: i + 1, name }));
const NB = [{ id: 110, name: 'Blok 21' }, { id: 111, name: 'Blok 45' }];
const VRACAR = ['Crveni krst', 'Čubura'].map((name, i) => ({ id: 120 + i, name }));
const ZVEZDARA = ['Cvetkova pijaca', 'Đeram'].map((name, i) => ({ id: 130 + i, name }));
const MUNICIPALITY: Record<string, string> = { '11': 'Novi Beograd', '12': 'Vračar', '13': 'Zvezdara' };
const CHILDREN: Record<string, { id: number; name: string }[]> = { '11': NB, '12': VRACAR, '13': ZVEZDARA };
const AREAS: Record<string, object[]> = {
  '': [{ id: 10, name: 'Beograd', kind: 'city' }],
  '10': [
    { id: 11, name: 'Novi Beograd', kind: 'municipality' },
    { id: 12, name: 'Vračar', kind: 'municipality' },
    { id: 13, name: 'Zvezdara', kind: 'municipality' },
  ],
  ...Object.fromEntries(Object.entries(CHILDREN).map(([k, v]) => [k, v.map((a) => ({ ...a, kind: 'neighborhood' }))])),
};
const area = (parentId: number, parentName: string, a: { id: number; name: string }) => ({ ...a, parentId, parentName });

type Me = {
  id: string; phone: string; role: string; name: string;
  worker: null | { bio: string | null; approved: boolean; trades: { id: number; name: string }[]; areas: ReturnType<typeof area>[] };
};
const client = (): Me => ({ id: 'u1', phone: '+381600000201', role: 'client', name: 'Ana Marković', worker: null });
const worker = (over: Partial<NonNullable<Me['worker']>> = {}, name = 'Marko Jovanović'): Me => ({
  id: 'u1', phone: '+381600000101', role: 'worker', name,
  worker: {
    bio: 'Electrician for 15 years',
    approved: true,
    trades: [TRADES[1], TRADES[3]],
    areas: [...NB.map((a) => area(11, 'Novi Beograd', a)), ...ZVEZDARA.map((a) => area(13, 'Zvezdara', a))],
    ...over,
  },
});

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let server: Me;
let putBodies: Record<string, unknown>[] = [];
let meStatus = 200;
let putAnswer: (() => Response) | null = null;
let meGate: Promise<void> | null = null;

fetchMock.mockImplementation(async (req: Request) => {
  const url = new URL(req.url);
  if (url.pathname === '/api/me' && req.method === 'GET') await meGate;
  if (url.pathname === '/api/me' && req.method === 'GET') return meStatus === 200 ? json(200, server) : json(meStatus, {});
  if (url.pathname === '/api/me' && req.method === 'PUT') {
    const body = (await req.clone().json()) as { name?: string; bio?: string; tradeIds?: number[]; areaIds?: number[] };
    putBodies.push(body);
    // Same rule as the real API: a name is required on every PUT.
    if (typeof body.name !== 'string' || body.name.trim().length < 2) return json(400, { code: 'validation_failed', errors: { name: ['Name must have 2 to 60 characters, including a letter.'] } });
    if (putAnswer) return putAnswer();
    const next: Me = JSON.parse(JSON.stringify(server));
    if (body.name !== undefined) next.name = body.name;
    if (next.worker) {
      if (body.bio !== undefined) next.worker.bio = body.bio || null;
      const before = JSON.stringify([next.worker.trades.map((t) => t.id).sort(), next.worker.areas.map((a) => a.id).sort()]);
      if (body.tradeIds) next.worker.trades = TRADES.filter((t) => body.tradeIds!.includes(t.id));
      if (body.areaIds) {
        next.worker.areas = Object.entries(CHILDREN).flatMap(([pid, list]) =>
          list.filter((a) => body.areaIds!.includes(a.id)).map((a) => area(Number(pid), MUNICIPALITY[pid], a)),
        );
      }
      const after = JSON.stringify([next.worker.trades.map((t) => t.id).sort(), next.worker.areas.map((a) => a.id).sort()]);
      if (before !== after) next.worker.approved = false;
    }
    server = next;
    return json(200, next);
  }
  if (url.pathname === '/api/trades') return json(200, TRADES);
  if (url.pathname === '/api/areas') return json(200, AREAS[url.searchParams.get('parentId') ?? ''] ?? []);
  return json(404);
});

let queryClient: QueryClient;
const renderScreen = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>{ui}</AuthProvider>
    </QueryClientProvider>,
  );

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);
const saved = { pathname: '/profile', params: { saved: '1' } };

beforeEach(() => {
  jest.clearAllMocks();
  queryClient = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  putBodies = [];
  meStatus = 200;
  putAnswer = null;
  meGate = null;
  mockParams = {};
  server = client();
  global.fetch = fetchMock as never;
  getSession.mockResolvedValue({ data: { session: { access_token: 't', user: { id: 'u1' } } }, error: null });
});

describe('US-0025 see my profile', () => {
  it('AC1 shows a loading state, then a client name, formatted phone and Client', async () => {
    let release!: () => void;
    meGate = new Promise<void>((r) => { release = r; });
    await renderScreen(<ProfileScreen />);
    expect(screen.getByText('Loading your profile')).toBeTruthy();
    release();
    expect(await screen.findByText('Ana Marković')).toBeTruthy();
    expect(screen.getByText('+381 60 000 0201')).toBeTruthy();
    expect(screen.getByText('Client')).toBeTruthy();
    expect(screen.queryByText('Trades')).toBeNull();
    expect(screen.queryByText('Status')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change trades and coverage' })).toBeNull();
  });

  it('AC2 shows an approved worker with bio, trades in order, coverage as "All of ..." and Approved', async () => {
    server = worker();
    await renderScreen(<ProfileScreen />);
    expect(await screen.findByText('Marko Jovanović')).toBeTruthy();
    expect(screen.getByText('Worker')).toBeTruthy();
    expect(screen.getByText('Electrician for 15 years')).toBeTruthy();
    const trades = screen.getAllByText(/^(Electrical|Heating & AC)$/).map((n) => n.props.children);
    expect(trades).toEqual(['Electrical', 'Heating & AC']);
    expect(await screen.findByText('All of Novi Beograd')).toBeTruthy();
    expect(screen.getByText('All of Zvezdara')).toBeTruthy();
    expect(screen.getByText('Approved')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit profile' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change trades and coverage' })).toBeTruthy();
  });

  it('lists the neighborhoods under the municipality when only some are covered', async () => {
    server = worker({ areas: [area(12, 'Vračar', VRACAR[1])] });
    await renderScreen(<ProfileScreen />);
    expect(await screen.findByText('Vračar')).toBeTruthy();
    expect(screen.getByText('Čubura')).toBeTruthy();
    await waitFor(() => expect(fetchMock.mock.calls.some(([r]) => new URL(r.url).searchParams.get('parentId') === '12')).toBe(true));
    expect(screen.queryByText('All of Vračar')).toBeNull();
  });

  it('shows "Not added yet" for an empty bio', async () => {
    server = worker({ bio: null });
    await renderScreen(<ProfileScreen />);
    expect(await screen.findByText('Not added yet')).toBeTruthy();
  });

  it('AC3 shows Waiting for approval for a pending worker', async () => {
    server = worker({ approved: false });
    await renderScreen(<ProfileScreen />);
    expect(await screen.findByText('Waiting for approval')).toBeTruthy();
    expect(screen.queryByText('Approved')).toBeNull();
  });

  it('shows Admin for an admin and no worker sections', async () => {
    server = { ...client(), role: 'admin', name: 'Admin' };
    await renderScreen(<ProfileScreen />);
    expect(await screen.findAllByText('Admin')).toHaveLength(2);
    expect(screen.queryByText('Trades')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change trades and coverage' })).toBeNull();
  });

  it('AC5 shows the error with Try again, and retrying loads the profile', async () => {
    meStatus = 500;
    await renderScreen(<ProfileScreen />);
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    meStatus = 200;
    await press('Try again');
    expect(await screen.findByText('Ana Marković')).toBeTruthy();
  });

  it('opens the edit screens, goes back home, and signs out after confirming', async () => {
    server = worker();
    await renderScreen(<ProfileScreen />);
    await press('Edit profile');
    expect(mockPush).toHaveBeenCalledWith('/profile-edit');
    await press('Change trades and coverage');
    expect(mockPush).toHaveBeenCalledWith('/profile-work');
    await press('Back');
    expect(mockReplace).toHaveBeenCalledWith('/home');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOut).not.toHaveBeenCalled();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Sign out' }).at(-1)!);
    await waitFor(() => expect(signOut).toHaveBeenCalled());
  });

  it('shows the "Changes saved" confirmation after an edit', async () => {
    mockParams = { saved: '1' };
    await renderScreen(<ProfileScreen />);
    expect(await screen.findByText('Changes saved')).toBeTruthy();
  });

  it('BUG-0053 clears the saved param after showing the confirmation so a reload does not repeat it', async () => {
    mockParams = { saved: '1' };
    const view = await renderScreen(<ProfileScreen />);
    expect(await screen.findByText('Changes saved')).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ saved: undefined });
    // The URL no longer carries the param: a fresh mount (reload) shows no banner.
    mockParams = {};
    await view.unmount();
    mockSetParams.mockClear();
    await renderScreen(<ProfileScreen />);
    expect(await screen.findByText('Ana Marković')).toBeTruthy();
    expect(screen.queryByText('Changes saved')).toBeNull();
    expect(mockSetParams).not.toHaveBeenCalled();
  });
});

describe('US-0026 edit name and bio', () => {
  it('AC1 saves a new name for a client (name only) and returns to the profile with the new name in the cache', async () => {
    await renderScreen(<EditProfileScreen />);
    expect(screen.queryByLabelText('About your work (optional)')).toBeNull();
    expect((await screen.findByRole('button', { name: 'Save changes' })).props.accessibilityState.disabled).toBe(true);
    await type('Your name', '  Ana Petrović ');
    await press('Save changes');
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(saved));
    expect(putBodies).toEqual([{ name: 'Ana Petrović' }]);
    expect((queryClient.getQueryData(['me', 'u1']) as Me).name).toBe('Ana Petrović');
  });

  it('AC2 a worker edits the bio; trades and coverage are not sent and approval stays', async () => {
    server = worker();
    await renderScreen(<EditProfileScreen />);
    expect(await screen.findByDisplayValue('Electrician for 15 years')).toBeTruthy();
    await type('About your work (optional)', 'Also boilers');
    expect(screen.getByText('12 of 500')).toBeTruthy();
    await press('Save changes');
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(saved));
    expect(putBodies).toEqual([{ name: 'Marko Jovanović', bio: 'Also boilers' }]);
    expect(putBodies[0]).not.toHaveProperty('tradeIds');
    expect(putBodies[0]).not.toHaveProperty('areaIds');
    const cached = queryClient.getQueryData(['me', 'u1']) as Me;
    expect(cached.worker?.bio).toBe('Also boilers');
    expect(cached.worker?.approved).toBe(true);
  });

  it('AC3 shows "Enter your name" for a short or empty name and sends nothing', async () => {
    await renderScreen(<EditProfileScreen />);
    await type('Your name', 'A');
    await press('Save changes');
    expect(await screen.findByText('Enter your name')).toBeTruthy();
    await type('Your name', 'x'.repeat(61));
    await press('Save changes');
    await waitFor(() => expect(screen.getByText('Enter your name')).toBeTruthy());
    expect(putBodies).toEqual([]);
  });

  it('AC3 shows "Keep it under 500 characters" for a long bio and sends nothing', async () => {
    server = worker();
    await renderScreen(<EditProfileScreen />);
    await type('About your work (optional)', 'x'.repeat(501));
    await press('Save changes');
    expect(await screen.findByText('Keep it under 500 characters')).toBeTruthy();
    expect(putBodies).toEqual([]);
  });

  it('maps a server 400 on name or bio onto the field instead of the generic error', async () => {
    server = worker();
    putAnswer = () => json(400, { code: 'validation_failed', errors: { name: ['bad'], bio: ['too long'] } });
    await renderScreen(<EditProfileScreen />);
    await type('Your name', 'Marko J');
    await press('Save changes');
    expect(await screen.findByText('Enter your name')).toBeTruthy();
    expect(screen.getByText('Keep it under 500 characters')).toBeTruthy();
    expect(screen.queryByText('Something went wrong. Try again.')).toBeNull();
  });

  it('AC5 keeps the edits and shows the generic error when saving fails', async () => {
    putAnswer = () => json(500, {});
    await renderScreen(<EditProfileScreen />);
    await type('Your name', 'Ana Nova');
    await press('Save changes');
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByDisplayValue('Ana Nova')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('BUG-0052 Enter in the name field saves a worker edit', async () => {
    server = worker();
    await renderScreen(<EditProfileScreen />);
    await type('Your name', 'Marko J.');
    await fireEvent(screen.getByLabelText('Your name'), 'submitEditing');
    await waitFor(() => expect(putBodies).toEqual([{ name: 'Marko J.', bio: 'Electrician for 15 years' }]));
  });

  it('AC5 Cancel leaves without saving', async () => {
    await renderScreen(<EditProfileScreen />);
    await type('Your name', 'Ana Nova');
    await press('Cancel');
    expect(mockReplace).toHaveBeenCalledWith('/profile');
    expect(putBodies).toEqual([]);
  });

  it('shows a loading state and an error with Try again while the profile loads', async () => {
    meStatus = 500;
    let release!: () => void;
    meGate = new Promise<void>((r) => { release = r; });
    await renderScreen(<EditProfileScreen />);
    expect(screen.getByText('Loading your profile')).toBeTruthy();
    release();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('US-0027 worker changes trades and coverage', () => {
  const nikola = (approved = true) => worker({ approved, trades: [TRADES[0], TRADES[2]], areas: [...VRACAR.map((a) => area(12, 'Vračar', a)), ...NB.map((a) => area(11, 'Novi Beograd', a))] }, 'Nikola Đorđević');

  const open = async () => {
    await renderScreen(<EditWorkScreen />);
    await screen.findByText('Appliance repair');
  };
  const checked = (name: string | RegExp) => screen.getByRole('checkbox', { name }).props.accessibilityState.checked;

  it('AC1 opens with current trades ticked and fully covered municipalities fully selected', async () => {
    server = nikola();
    await open();
    expect(checked('Appliance repair')).toBe(true);
    expect(checked('Plumbing')).toBe(true);
    expect(checked('Electrical')).toBe(false);
    await waitFor(() => expect(checked('All of Vračar')).toBe(true));
    expect(checked('All of Novi Beograd')).toBe(true);
    expect(checked('All of Zvezdara')).toBe(false);
    expect(screen.getByText('4 neighborhoods selected')).toBeTruthy();
  });

  it('AC2 saves exactly the new trades and neighborhoods and the profile shows them (pending worker: no dialog)', async () => {
    server = nikola(false);
    await open();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Electrical' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Plumbing' }));
    await waitFor(() => expect(checked('All of Novi Beograd')).toBe(true));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'All of Novi Beograd' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Show neighborhoods of Zvezdara' }));
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Đeram' }));
    expect(screen.queryByText('Send your profile for approval again?')).toBeNull();
    await press('Save changes');
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(saved));
    expect(putBodies).toHaveLength(1);
    expect([...(putBodies[0].tradeIds as number[])].sort()).toEqual([1, 2]);
    expect([...(putBodies[0].areaIds as number[])].sort()).toEqual([120, 121, 131]);
    expect(putBodies[0].name).toBe('Nikola Đorđević'); // the real API requires the name on every PUT
    expect(putBodies[0]).not.toHaveProperty('bio');
    const cached = queryClient.getQueryData(['me', 'u1']) as Me;
    expect(cached.worker?.trades.map((t) => t.name)).toEqual(['Appliance repair', 'Electrical']);
  });

  it('AC3 shows "Pick at least one trade" / "Pick at least one neighborhood" and sends nothing', async () => {
    server = nikola(false);
    await open();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Appliance repair' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Plumbing' }));
    await press('Save changes');
    expect(await screen.findByText('Pick at least one trade')).toBeTruthy();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Plumbing' }));
    await waitFor(() => expect(checked('All of Vračar')).toBe(true));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'All of Vračar' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'All of Novi Beograd' }));
    await press('Save changes');
    expect(await screen.findByText('Pick at least one neighborhood')).toBeTruthy();
    expect(putBodies).toEqual([]);
  });

  it('maps a server 400 on tradeIds and areaIds onto the pickers', async () => {
    server = nikola(false);
    putAnswer = () => json(400, { code: 'validation_failed', errors: { tradeIds: ['x'], areaIds: ['y'] } });
    await open();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Electrical' }));
    await press('Save changes');
    expect(await screen.findByText('Pick at least one trade')).toBeTruthy();
    expect(screen.getByText('Pick at least one neighborhood')).toBeTruthy();
    expect(screen.queryByText('Something went wrong. Try again.')).toBeNull();
  });

  it('AC6 an approved worker who changed trades sees the info line, then the dialog; Cancel keeps picks and saves nothing', async () => {
    server = nikola();
    await open();
    expect(screen.queryByText('Changes to trades or neighborhoods need a new approval.')).toBeNull();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Electrical' }));
    expect(screen.getByText('Changes to trades or neighborhoods need a new approval.')).toBeTruthy();
    await press('Save changes');
    expect(await screen.findByText('Send your profile for approval again?')).toBeTruthy();
    expect(screen.getByText("Changing your trades or neighborhoods means an admin must approve your profile again. Until then you won't see new jobs.")).toBeTruthy();
    expect(putBodies).toEqual([]);
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cancel' }).at(-1)!);
    expect(screen.queryByText('Send your profile for approval again?')).toBeNull();
    expect(putBodies).toEqual([]);
    expect(checked('Electrical')).toBe(true);
  });

  it('AC6 "Save and send" saves, and the cached profile is Waiting for approval', async () => {
    server = nikola();
    await open();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Electrical' }));
    await press('Save changes');
    await fireEvent.press(await screen.findByRole('button', { name: 'Save and send' }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(saved));
    expect(putBodies).toHaveLength(1);
    expect((queryClient.getQueryData(['me', 'u1']) as Me).worker?.approved).toBe(false);
    mockParams = { saved: '1' };
    await renderScreen(<ProfileScreen />);
    expect(await screen.findByText('Waiting for approval')).toBeTruthy();
  });

  it('AC6 narrowing coverage only also asks for confirmation', async () => {
    server = nikola();
    await open();
    await waitFor(() => expect(checked('All of Novi Beograd')).toBe(true));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'All of Novi Beograd' }));
    await press('Save changes');
    expect(await screen.findByText('Send your profile for approval again?')).toBeTruthy();
  });

  it('AC6 unticking and re-ticking the same trade is no change: no info line and Save stays disabled', async () => {
    server = nikola();
    await open();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Plumbing' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Plumbing' }));
    expect(screen.queryByText('Changes to trades or neighborhoods need a new approval.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save changes' }).props.accessibilityState.disabled).toBe(true);
  });

  it('keeps the picks and shows the generic error when saving fails', async () => {
    server = nikola(false);
    putAnswer = () => json(500, {});
    await open();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Electrical' }));
    await press('Save changes');
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(checked('Electrical')).toBe(true);
  });

  it('Cancel leaves without saving', async () => {
    server = nikola();
    await open();
    await press('Cancel');
    expect(mockReplace).toHaveBeenCalledWith('/profile');
    expect(putBodies).toEqual([]);
  });

  it('AC5 a client who opens the screen directly gets no pickers, only a way back', async () => {
    await renderScreen(<EditWorkScreen />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/profile'));
    expect(screen.queryByText('Plumbing')).toBeNull();
    expect(screen.queryByText('Something went wrong. Try again.')).toBeNull();
  });
});
