import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { HomeScreen } from '@/features/auth/HomeScreen';
import { arrivalLabel } from '@/features/requests/requestUtils';
import { installFetch, json, problem, renderWithProviders, signIn, workerMe } from '@/features/requests/testSupport';
import { myBid, page } from './testSupport';

const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
const mockSetParams = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), setParams: mockSetParams }),
  useLocalSearchParams: () => mockParams,
}));

let me: object;
let pages: Record<string, { items: object[]; nextCursor: string | null }>;
let bidsAnswer: (() => Response | Promise<Response>) | null;
let deleteAnswer: (() => Response) | null;
let failCursor: string | null;
const bidCalls: (string | null)[] = [];
const deletes: string[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  me = workerMe();
  pages = { '': page([]) };
  bidsAnswer = null;
  deleteAnswer = null;
  failCursor = null;
  bidCalls.length = 0;
  deletes.length = 0;
  signIn();
  installFetch(async (req, url) => {
    if (url.pathname === '/api/me') return json(200, me);
    if (url.pathname === '/api/jobs/open') return json(200, page([]));
    if (url.pathname === '/api/bids/mine') {
      const cursor = url.searchParams.get('cursor');
      bidCalls.push(cursor);
      if (bidsAnswer) return bidsAnswer();
      if (cursor && cursor === failCursor) return json(500, {});
      return json(200, pages[cursor ?? '']);
    }
    if (url.pathname.startsWith('/api/bids/') && req.method === 'DELETE') {
      deletes.push(url.pathname);
      return deleteAnswer ? deleteAnswer() : new Response(null, { status: 204 });
    }
    return json(404);
  });
});

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const renderHome = () => renderWithProviders(<HomeScreen />);

describe('US-0075 My bids', () => {
  it('AC1 a row shows number, title, trade, neighborhood, street, window, fees and the status', async () => {
    pages[''] = page([myBid({ note: 'I bring spare parts' })]);
    await renderHome();
    expect(await screen.findByText('#12 Dishwasher does not drain')).toBeTruthy();
    expect(screen.getByText('My bids')).toBeTruthy();
    expect(screen.getByText('Appliance repair · Čubura, Vračar')).toBeTruthy();
    expect(screen.getByText('Njegoševa')).toBeTruthy();
    expect(screen.getByText(arrivalLabel('2026-12-22T09:00:00Z', '2026-12-22T11:00:00Z'))).toBeTruthy();
    expect(screen.getByText(`Diagnostic ${(1500).toLocaleString()} RSD · ${(2500).toLocaleString()} RSD/h`)).toBeTruthy();
    expect(screen.getByText('I bring spare parts')).toBeTruthy();
    expect(screen.getByText('Waiting for the client')).toBeTruthy();
  });

  it('US-0080 AC2 every row has Open job, also hired and withdrawn ones, which opens the job page', async () => {
    pages[''] = page([
      myBid({ id: '1', jobId: 'jh', jobNumber: 1, jobTitle: 'Hired one', status: 'accepted', jobStatus: 'assigned' }),
      myBid({ id: '2', jobId: 'jw', jobNumber: 2, jobTitle: 'Withdrawn one', status: 'withdrawn' }),
    ]);
    await renderHome();
    expect(await screen.findAllByText('Open job')).toHaveLength(2);
    await press('Open job #1 Hired one');
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/jobs/[id]', params: { id: 'jh' } });
    await press('Open job #2 Withdrawn one');
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/jobs/[id]', params: { id: 'jw' } });
  });

  it('AC1 an overnight window shows both dates, a one-day window one', async () => {
    const start = new Date(2026, 11, 22, 23, 0);
    const end = new Date(2026, 11, 23, 1, 0);
    pages[''] = page([myBid({ arrivalWindowStart: start.toISOString(), arrivalWindowEnd: end.toISOString() })]);
    await renderHome();
    const label = arrivalLabel(start.toISOString(), end.toISOString());
    expect(await screen.findByText(label)).toBeTruthy();
    expect(label).toContain(end.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }));
  });

  it('AC2 every state has its text label', async () => {
    pages[''] = page([
      myBid({ id: '1', jobNumber: 1 }),
      myBid({ id: '2', jobNumber: 2, status: 'accepted', jobStatus: 'assigned' }),
      myBid({ id: '3', jobNumber: 3, status: 'rejected', jobStatus: 'assigned' }),
      myBid({ id: '4', jobNumber: 4, status: 'withdrawn' }),
      myBid({ id: '5', jobNumber: 5, status: 'active', jobStatus: 'cancelled' }),
    ]);
    await renderHome();
    await screen.findByText('#5 Dishwasher does not drain');
    for (const label of ['Waiting for the client', 'Hired', 'Not selected', 'Withdrawn', 'Job cancelled']) {
      expect(screen.getAllByText(label)).toHaveLength(1);
    }
  });

  it('AC3 an accepted bid shows the street only', async () => {
    pages[''] = page([{ ...myBid({ status: 'accepted', jobStatus: 'assigned' }), houseNumber: '24', clientPhone: '+381600000201' }]);
    await renderHome();
    await screen.findByText('Hired');
    expect(screen.queryByText(/24|\+381600000201/)).toBeNull();
  });

  it('AC4 Load more appends the next page', async () => {
    pages[''] = page([myBid({ id: 'a', jobNumber: 1, jobTitle: 'First' })], 'c2');
    pages.c2 = page([myBid({ id: 'b', jobNumber: 2, jobTitle: 'Second' })]);
    await renderHome();
    await screen.findByText('#1 First');
    await press('Load more');
    expect(await screen.findByText('#2 Second')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    expect(bidCalls).toEqual([null, 'c2']);
  });

  it('AC4 a failed Load more keeps the rows and offers Try again', async () => {
    pages[''] = page([myBid({ id: 'a', jobNumber: 1, jobTitle: 'First' })], 'c2');
    failCursor = 'c2';
    await renderHome();
    await screen.findByText('#1 First');
    await press('Load more');
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.getByText('#1 First')).toBeTruthy();
  });

  it('AC5 empty state', async () => {
    await renderHome();
    expect(await screen.findByText("You haven't sent any bids yet.")).toBeTruthy();
  });

  it('AC5 loading and error states, and Try again', async () => {
    bidsAnswer = () => json(500, {});
    await renderHome();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    bidsAnswer = null;
    pages[''] = page([myBid()]);
    await press('Try again');
    expect(await screen.findByText('#12 Dishwasher does not drain')).toBeTruthy();
  });

  it('shows the loading label while the first page loads', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    bidsAnswer = async () => {
      await gate;
      return json(200, page([]));
    };
    await renderHome();
    expect(await screen.findByLabelText('Loading your bids')).toBeTruthy();
    release();
    expect(await screen.findByText("You haven't sent any bids yet.")).toBeTruthy();
  });

  it('shows the "Bid sent" banner after sending a bid and clears the param', async () => {
    mockParams = { bidSent: '1' };
    await renderHome();
    expect(await screen.findByText('Bid sent')).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ bidSent: undefined });
  });
});

describe('US-0076 Withdraw', () => {
  const withdrawRow = () => screen.findByRole('button', { name: /^Withdraw bid, #12/ });

  it('AC1 confirming sends DELETE, shows "Bid withdrawn" and the row "Withdrawn"', async () => {
    pages[''] = page([myBid()]);
    await renderHome();
    fireEvent.press(await withdrawRow());
    expect(await screen.findByText('Withdraw your bid?')).toBeTruthy();
    expect(screen.getByText("The client won't see it any more, and you can't send another bid for this job.")).toBeTruthy();
    expect(deletes).toEqual([]);
    pages[''] = page([myBid({ status: 'withdrawn' })]);
    await press('Withdraw');
    expect(await screen.findByText('Bid withdrawn')).toBeTruthy();
    expect(deletes).toEqual(['/api/bids/b1']);
    await waitFor(() => expect(screen.getByText('Withdrawn')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /^Withdraw bid, / })).toBeNull();
  });

  it('AC1 "Keep bid" sends nothing', async () => {
    pages[''] = page([myBid()]);
    await renderHome();
    fireEvent.press(await withdrawRow());
    await press('Keep bid');
    expect(deletes).toEqual([]);
    expect(screen.queryByText('Bid withdrawn')).toBeNull();
  });

  it('AC3 only an active bid on an open job has the button', async () => {
    pages[''] = page([
      myBid({ id: '2', jobNumber: 2, status: 'withdrawn' }),
      myBid({ id: '3', jobNumber: 3, jobStatus: 'cancelled' }),
      myBid({ id: '4', jobNumber: 4, status: 'accepted', jobStatus: 'assigned' }),
      myBid({ id: '5', jobNumber: 5, status: 'rejected', jobStatus: 'assigned' }),
    ]);
    await renderHome();
    await screen.findByText('#5 Dishwasher does not drain');
    expect(screen.queryByRole('button', { name: /^Withdraw bid, / })).toBeNull();
  });

  it('AC3 a 409 shows "This bid can no longer be withdrawn." and reloads the list', async () => {
    pages[''] = page([myBid()]);
    deleteAnswer = () => problem(409, 'job_not_open');
    await renderHome();
    fireEvent.press(await withdrawRow());
    pages[''] = page([myBid({ jobStatus: 'assigned', status: 'rejected' })]);
    await press('Withdraw');
    expect(await screen.findByText('This bid can no longer be withdrawn.')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Not selected')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /^Withdraw bid, / })).toBeNull();
  });

  it('a server error shows the generic message and keeps the button', async () => {
    pages[''] = page([myBid()]);
    deleteAnswer = () => json(500, {});
    await renderHome();
    fireEvent.press(await withdrawRow());
    await press('Withdraw');
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(within(screen.getByText('#12 Dishwasher does not drain').parent!.parent!).queryByText('Waiting for the client')).toBeTruthy();
    expect(await withdrawRow()).toBeTruthy();
  });

  it('AC5 a pending worker can withdraw', async () => {
    me = { ...workerMe(), worker: { bio: null, approved: false, trades: [], areas: [] } };
    pages[''] = page([myBid()]);
    await renderHome();
    fireEvent.press(await withdrawRow());
    await press('Withdraw');
    expect(await screen.findByText('Bid withdrawn')).toBeTruthy();
  });
});
