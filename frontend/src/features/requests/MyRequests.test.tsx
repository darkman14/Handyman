import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { HomeScreen } from '@/features/auth/HomeScreen';
import { formatDate } from './requestUtils';
import { bid, clientMe, installFetch, job, json, newQueryClient, referenceAnswer, renderWithProviders, signIn, workerMe } from './testSupport';

const mockPush = jest.fn();
const mockSetParams = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), setParams: mockSetParams }),
  useLocalSearchParams: () => mockParams,
}));

let me: object;
let pages: Record<string, { items: object[]; nextCursor: string | null }>;
let listGate: Promise<void> | null;
let failCursor: string | null;
let listStatus: number;
const listCalls: (string | null)[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  me = clientMe();
  pages = { '': { items: [], nextCursor: null } };
  listGate = null;
  failCursor = null;
  listStatus = 200;
  listCalls.length = 0;
  signIn();
  installFetch(async (req, url) => {
    if (url.pathname === '/api/me') return json(200, me);
    if (url.pathname === '/api/jobs/mine') {
      const cursor = url.searchParams.get('cursor');
      listCalls.push(cursor);
      await listGate;
      if (listStatus !== 200) return json(listStatus, { code: 'boom' });
      if (cursor && cursor === failCursor) return json(500, {});
      return json(200, pages[cursor ?? '']);
    }
    return referenceAnswer(url) ?? json(404);
  });
});

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const renderHome = () => renderWithProviders(<HomeScreen />);

describe('US-0057 My requests', () => {
  it('AC1 shows Post request and a row with number, title, trade, neighborhood, status, bids and date', async () => {
    pages[''] = { items: [job({ bidCount: 2, bids: [bid(), bid({ id: 'b2' })] })], nextCursor: null };
    await renderHome();
    expect(await screen.findByText('#12 Dishwasher does not drain')).toBeTruthy();
    expect(screen.getByText('Appliance repair · Čubura')).toBeTruthy();
    expect(screen.getByText('Open')).toBeTruthy();
    expect(screen.getByText('2 bids')).toBeTruthy();
    expect(screen.getByText(formatDate('2026-12-08T10:00:00Z'))).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Post request' })).toBeTruthy();
    expect(screen.getByText('My requests')).toBeTruthy();
  });

  it('AC1 Post request opens the new-request form', async () => {
    await renderHome();
    await press('Post request');
    expect(mockPush).toHaveBeenCalledWith('/requests/new');
  });

  it('AC1 labels every status in words, with the bid counts', async () => {
    pages[''] = {
      items: [
        job({ id: 'a', number: 5, status: 'assigned', bidCount: 1 }),
        job({ id: 'b', number: 4, status: 'done', bidCount: 1 }),
        job({ id: 'c', number: 3, status: 'closed' }),
        job({ id: 'd', number: 2, status: 'cancelled' }),
        job({ id: 'e', number: 1, status: 'open' }),
      ],
      nextCursor: null,
    };
    await renderHome();
    for (const label of ['Worker hired', 'Finished', 'Closed', 'Cancelled', 'Open']) expect(await screen.findByText(label)).toBeTruthy();
    expect(screen.getAllByText('1 bid')).toHaveLength(2);
    expect(screen.getAllByText('No bids yet')).toHaveLength(3);
  });

  it('opens the request page from a row', async () => {
    pages[''] = { items: [job({ id: 'job-77' })], nextCursor: null };
    await renderHome();
    await press(/#12 Dishwasher does not drain/);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/requests/[id]', params: { id: 'job-77' } });
  });

  it('AC3 Load more appends the next page after the first, sends the cursor, and disappears on the last page', async () => {
    pages[''] = { items: [job({ id: 'a', number: 3, title: 'Third' }), job({ id: 'b', number: 2, title: 'Second' })], nextCursor: 'c1' };
    pages['c1'] = { items: [job({ id: 'c', number: 1, title: 'First' })], nextCursor: null };
    await renderHome();
    await screen.findByText('#3 Third');
    await press('Load more');
    await screen.findByText('#1 First');
    expect(listCalls).toEqual([null, 'c1']);
    expect(screen.getAllByText(/^#\d /).map((n) => n.props.children)).toEqual(['#3 Third', '#2 Second', '#1 First']);
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('AC3 shows no Load more when the first page is the last', async () => {
    pages[''] = { items: [job()], nextCursor: null };
    await renderHome();
    await screen.findByText('#12 Dishwasher does not drain');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('AC4 explains an empty list and keeps Post request', async () => {
    await renderHome();
    expect(await screen.findByText("You haven't posted any requests yet.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Post request' })).toBeTruthy();
  });

  it('AC6 shows a loading state while the list loads', async () => {
    let release!: () => void;
    listGate = new Promise<void>((r) => (release = r));
    await renderHome();
    expect(await screen.findByLabelText('Loading your requests')).toBeTruthy();
    await act(async () => release());
    expect(await screen.findByText("You haven't posted any requests yet.")).toBeTruthy();
    expect(screen.queryByLabelText('Loading your requests')).toBeNull();
  });

  it('AC6 shows an error with Try again, and Try again loads the list', async () => {
    listStatus = 500;
    await renderHome();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    listStatus = 200;
    pages[''] = { items: [job()], nextCursor: null };
    await press('Try again');
    expect(await screen.findByText('#12 Dishwasher does not drain')).toBeTruthy();
  });

  it('AC6 keeps the loaded rows when Load more fails and offers Try again at the end', async () => {
    pages[''] = { items: [job()], nextCursor: 'c1' };
    pages['c1'] = { items: [job({ id: 'z', number: 1, title: 'Older' })], nextCursor: null };
    failCursor = 'c1';
    await renderHome();
    await screen.findByText('#12 Dishwasher does not drain');
    await press('Load more');
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByText('#12 Dishwasher does not drain')).toBeTruthy();
    failCursor = null;
    await press('Try again');
    expect(await screen.findByText('#1 Older')).toBeTruthy();
  });

  it('AC6 Refresh reloads from the first page and drops the extra pages', async () => {
    pages[''] = { items: [job()], nextCursor: 'c1' };
    pages['c1'] = { items: [job({ id: 'z', number: 1, title: 'Older' })], nextCursor: null };
    await renderHome();
    await press('Load more');
    await screen.findByText('#1 Older');
    pages[''] = { items: [job({ id: 'n', number: 13, title: 'Brand new' }), job()], nextCursor: 'c1' };
    await press('Refresh');
    expect(await screen.findByText('#13 Brand new')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('#1 Older')).toBeNull());
    expect(listCalls.slice(-1)).toEqual([null]);
    expect(screen.getByRole('button', { name: 'Load more' })).toBeTruthy();
  });

  it('shows "Request posted" once after posting, then clears the param', async () => {
    mockParams = { posted: '0' };
    await renderHome();
    expect(await screen.findByLabelText('Request posted')).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ posted: undefined });
  });

  it('US-0063 AC3 says how many photos did not upload when the request was posted anyway', async () => {
    mockParams = { posted: '1' };
    await renderHome();
    expect(await screen.findByLabelText("Request posted, but 1 photo couldn't be uploaded. Open the request to try again.")).toBeTruthy();
  });

  it('BUG-0066 keeps the photo-failure banner after the param is cleared and the screen renders again', async () => {
    mockParams = { posted: '2' };
    await renderHome();
    const message = "Request posted, but 2 photos couldn't be uploaded. Open the request to try again.";
    expect(await screen.findByLabelText(message)).toBeTruthy();
    // setParams cleared the param: the next render sees none, and must not replace the banner.
    mockParams = {};
    await press('Refresh');
    await waitFor(() => expect(listCalls.length).toBeGreaterThan(1));
    expect(screen.getByLabelText(message)).toBeTruthy();
    expect(screen.queryByLabelText('Request posted')).toBeNull();
  });

  it('US-0059 AC2 gives a worker no Post request, no My requests, and never calls the list', async () => {
    me = workerMe();
    await renderHome();
    await screen.findByText('Hi Nikola Đorđević');
    expect(screen.queryByRole('button', { name: 'Post request' })).toBeNull();
    expect(screen.queryByText('My requests')).toBeNull();
    expect(listCalls).toEqual([]);
  });
});
