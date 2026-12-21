import { fireEvent, screen } from '@testing-library/react-native';
import { HomeScreen } from '@/features/auth/HomeScreen';
import { formatDate } from '@/features/requests/requestUtils';
import { installFetch, json, problem, renderWithProviders, signIn, workerMe } from '@/features/requests/testSupport';
import { openJob, page } from './testSupport';

const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), setParams: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));

let me: object;
let pages: Record<string, { items: object[]; nextCursor: string | null }>;
let openAnswer: (() => Response | Promise<Response>) | null;
let gate: Promise<void> | null;
let failCursor: string | null;
const openCalls: (string | null)[] = [];
let bidsCalls = 0;

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  me = workerMe();
  pages = { '': page([]) };
  openAnswer = null;
  gate = null;
  failCursor = null;
  openCalls.length = 0;
  bidsCalls = 0;
  signIn();
  installFetch(async (req, url) => {
    if (url.pathname === '/api/me') return json(200, me);
    if (url.pathname === '/api/jobs/open') {
      const cursor = url.searchParams.get('cursor');
      openCalls.push(cursor);
      await gate;
      if (openAnswer) return openAnswer();
      if (cursor && cursor === failCursor) return json(500, {});
      return json(200, pages[cursor ?? '']);
    }
    if (url.pathname === '/api/bids/mine') {
      bidsCalls++;
      return json(200, page([]));
    }
    return json(404);
  });
});

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const renderHome = () => renderWithProviders(<HomeScreen />);

describe('US-0069 Open jobs', () => {
  it('AC1 shows number, title, trade, neighborhood with municipality, street and date; the placeholder is gone', async () => {
    pages[''] = page([openJob()]);
    await renderHome();
    expect(await screen.findByText('#14 Light switch sparks')).toBeTruthy();
    expect(screen.getByText('Open jobs')).toBeTruthy();
    expect(screen.getByText('Electrical · Bežanijska kosa, Novi Beograd')).toBeTruthy();
    expect(screen.getByText('Jurija Gagarina')).toBeTruthy();
    expect(screen.getByText(formatDate('2026-12-08T10:00:00Z'))).toBeTruthy();
    expect(screen.queryByText('Your home screen is coming soon.')).toBeNull();
  });

  it('shows no house number, entrance, floor, apartment or phone even if the row had them', async () => {
    pages[''] = page([{ ...openJob(), houseNumber: '24', entrance: '2', floor: '3', apartment: '12', phone: '+381600000202' }]);
    await renderHome();
    await screen.findByText('#14 Light switch sparks');
    expect(screen.queryByText(/24|\+381600000202/)).toBeNull();
  });

  it('a row opens the bid form for that job', async () => {
    pages[''] = page([openJob()]);
    await renderHome();
    await press(/Send a bid for #14 Light switch sparks/);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/jobs/[id]/bid', params: { id: 'j1' } });
  });

  it('AC5 empty state', async () => {
    await renderHome();
    expect(await screen.findByText('No open jobs in your trades and neighborhoods right now.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('shows a loading state, then the list', async () => {
    let release!: () => void;
    gate = new Promise<void>((r) => (release = r));
    await renderHome();
    expect(await screen.findByLabelText('Loading open jobs')).toBeTruthy();
    release();
    expect(await screen.findByText('No open jobs in your trades and neighborhoods right now.')).toBeTruthy();
  });

  it('error state with Try again', async () => {
    openAnswer = () => json(500, {});
    await renderHome();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    openAnswer = null;
    pages[''] = page([openJob()]);
    await press('Try again');
    expect(await screen.findByText('#14 Light switch sparks')).toBeTruthy();
  });

  it('client homes do not call or show Open jobs and My bids', async () => {
    me = { id: 'u1', phone: '+381600000204', role: 'client', name: 'Petar', worker: null, homeArea: null };
    await renderHome();
    await screen.findByText('Hi Petar');
    expect(openCalls).toHaveLength(0);
    expect(screen.queryByText('Open jobs')).toBeNull();
    expect(screen.queryByText('My bids')).toBeNull();
  });
});

describe('US-0070 paging', () => {
  it('AC2 Load more appends the next page and disappears on the last page', async () => {
    pages[''] = page([openJob({ id: 'a', number: 1, title: 'First' })], 'c2');
    pages.c2 = page([openJob({ id: 'b', number: 2, title: 'Second' })]);
    await renderHome();
    await screen.findByText('#1 First');
    await press('Load more');
    expect(await screen.findByText('#2 Second')).toBeTruthy();
    expect(screen.getByText('#1 First')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    expect(openCalls).toEqual([null, 'c2']);
  });

  it('AC5 a failed Load more keeps the rows and offers Try again', async () => {
    pages[''] = page([openJob({ id: 'a', number: 1, title: 'First' })], 'c2');
    pages.c2 = page([openJob({ id: 'b', number: 2, title: 'Second' })]);
    failCursor = 'c2';
    await renderHome();
    await screen.findByText('#1 First');
    await press('Load more');
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.getByText('#1 First')).toBeTruthy();
    failCursor = null;
    await press('Try again');
    expect(await screen.findByText('#2 Second')).toBeTruthy();
  });

  it('AC5 Refresh reloads the whole home from the first page', async () => {
    pages[''] = page([openJob({ id: 'a', number: 1, title: 'First' })], 'c2');
    pages.c2 = page([openJob({ id: 'b', number: 2, title: 'Second' })]);
    await renderHome();
    await screen.findByText('#1 First');
    await press('Load more');
    await screen.findByText('#2 Second');
    pages[''] = page([openJob({ id: 'n', number: 3, title: 'Newest' })]);
    const bidsBefore = bidsCalls;
    await press('Refresh');
    expect(await screen.findByText('#3 Newest')).toBeTruthy();
    expect(screen.queryByText('#2 Second')).toBeNull();
    expect(bidsCalls).toBeGreaterThan(bidsBefore);
    expect(openCalls.at(-1)).toBeNull();
  });
});

describe('US-0071 approval', () => {
  it('AC1 a pending worker sees the banner and no Open jobs, and never calls the list', async () => {
    me = { ...workerMe(), worker: { bio: null, approved: false, trades: [], areas: [] } };
    await renderHome();
    expect(await screen.findByText(/Your profile is waiting for approval/)).toBeTruthy();
    expect(screen.queryByText('Open jobs')).toBeNull();
    expect(openCalls).toHaveLength(0);
    expect(await screen.findByText('My bids')).toBeTruthy();
    expect(screen.queryByText('Something went wrong. Try again.')).toBeNull();
  });

  it('UI notes: a 403 worker_not_approved on an approved-looking worker becomes the banner after reloading me', async () => {
    openAnswer = () => problem(403, 'worker_not_approved');
    await renderHome();
    expect(await screen.findByText(/Your profile is waiting for approval/)).toBeTruthy();
    expect(screen.queryByText('Something went wrong. Try again.')).toBeNull();
    expect(screen.queryByText('No open jobs in your trades and neighborhoods right now.')).toBeNull();
  });

  it('AC5 a pending worker still sees My bids', async () => {
    me = { ...workerMe(), worker: { bio: null, approved: false, trades: [], areas: [] } };
    await renderHome();
    expect(await screen.findByText("You haven't sent any bids yet.")).toBeTruthy();
    expect(bidsCalls).toBe(1);
  });
});
