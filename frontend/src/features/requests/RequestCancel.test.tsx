import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { RequestDetailScreen } from './RequestDetailScreen';
import { bid, clientMe, installFetch, job, json, newQueryClient, problem, renderWithProviders, signIn } from './testSupport';
import { myRequestsKey, requestKey } from './useMyRequests';

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({ id: 'j1' }),
}));
jest.mock('@/lib/pickPhotos', () => ({ canTakePhoto: false, pickPhotos: jest.fn() }));
jest.mock('@/lib/dial', () => ({ dial: jest.fn().mockResolvedValue(true) }));

const JELENA = bid({ id: 'b1', workerName: 'Jelena Ilić', workerId: 'w1' });
const openJob = () => job({ bidCount: 1, bids: [JELENA] });
const cancelledJob = () => job({ status: 'cancelled', bidCount: 1, bids: [JELENA], cancelledBy: 'client' } as never);

let detail: () => Response;
let cancels: number;
let cancelAnswer: () => Response | Promise<Response>;
let detailCalls: number;

beforeEach(() => {
  jest.clearAllMocks();
  detail = () => json(200, openJob());
  cancels = 0;
  detailCalls = 0;
  cancelAnswer = () => json(200, cancelledJob());
  signIn();
  installFetch(async (req, url) => {
    if (url.pathname === '/api/me') return json(200, clientMe());
    if (url.pathname === '/api/jobs/j1/cancel' && req.method === 'POST') {
      cancels++;
      return cancelAnswer();
    }
    if (url.pathname === '/api/jobs/j1') {
      detailCalls++;
      return detail();
    }
    if (url.pathname === '/api/jobs/mine') return json(200, { items: [], nextCursor: null });
    return json(404);
  });
});

const openDialog = async () => await fireEvent.press(await screen.findByRole('button', { name: 'Cancel request' }));

describe('US-0083 client cancels an open request', () => {
  it('AC1 the dialog shows the copy and Keep request sends nothing', async () => {
    await renderWithProviders(<RequestDetailScreen />);
    await openDialog();
    expect(screen.getByText('Cancel this request?')).toBeTruthy();
    expect(screen.getByText("Workers will no longer be able to bid on it. You can't undo this.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Keep request' }));
    await waitFor(() => expect(screen.queryByText('Cancel this request?')).toBeNull());
    expect(cancels).toBe(0);
  });

  it('AC1 the button is there for an open request without bids too', async () => {
    detail = () => json(200, job());
    await renderWithProviders(<RequestDetailScreen />);
    expect(await screen.findByRole('button', { name: 'Cancel request' })).toBeTruthy();
  });

  it('AC1 confirming sends the cancel once, even on a double tap', async () => {
    await renderWithProviders(<RequestDetailScreen />);
    await openDialog();
    const confirm = screen.getAllByRole('button', { name: 'Cancel request' }).at(-1)!;
    await fireEvent.press(confirm);
    await fireEvent.press(confirm);
    expect(await screen.findByText('Request cancelled')).toBeTruthy();
    expect(cancels).toBe(1);
  });

  it('AC2 success shows the banner and Cancelled, drops the buttons and updates the caches', async () => {
    const client = newQueryClient();
    await renderWithProviders(<RequestDetailScreen />, client);
    await openDialog();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cancel request' }).at(-1)!);
    expect(await screen.findByText('Request cancelled')).toBeTruthy();
    expect(screen.getByText('Cancelled')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel request' })).toBeNull();
    expect(screen.queryByText(/^Hire /)).toBeNull();
    expect(screen.queryByText('Add photos')).toBeNull();
    expect((client.getQueryData(requestKey('u1', 'j1')) as { status: string }).status).toBe('cancelled');
    expect(client.getQueryState(myRequestsKey('u1'))?.isInvalidated ?? true).toBe(true);
    expect(detailCalls).toBe(1);
  });

  it('AC2 a job that is already cancelled shows no Cancel button', async () => {
    detail = () => json(200, cancelledJob());
    await renderWithProviders(<RequestDetailScreen />);
    expect(await screen.findByText('Cancelled')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel request' })).toBeNull();
  });

  it('AC5 job_not_cancellable shows the message and reloads', async () => {
    cancelAnswer = () => problem(409, 'job_not_cancellable');
    await renderWithProviders(<RequestDetailScreen />);
    await openDialog();
    detail = () => json(200, cancelledJob());
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cancel request' }).at(-1)!);
    expect(await screen.findByText('This request can no longer be cancelled.')).toBeTruthy();
    await waitFor(() => expect(detailCalls).toBe(2));
    expect(await screen.findByText('Cancelled')).toBeTruthy();
  });

  it.each([
    ['5xx', () => json(500, {})],
    ['network', () => { throw new TypeError('network'); }],
  ])('AC5 a %s error shows the message and the button stays', async (_n, answer) => {
    cancelAnswer = answer as () => Response;
    await renderWithProviders(<RequestDetailScreen />);
    await openDialog();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cancel request' }).at(-1)!);
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeTruthy();
    expect(screen.getByText('Hire Jelena')).toBeTruthy();
  });
});
