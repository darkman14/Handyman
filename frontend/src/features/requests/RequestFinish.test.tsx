import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { RequestDetailScreen } from './RequestDetailScreen';
import { bid, clientMe, installFetch, job, json, problem, renderWithProviders, signIn } from './testSupport';

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({ id: 'j1' }),
}));
jest.mock('@/lib/pickPhotos', () => ({ canTakePhoto: false, pickPhotos: jest.fn() }));
jest.mock('@/lib/dial', () => ({ dial: jest.fn().mockResolvedValue(true) }));

const JELENA = bid({ id: 'b1', workerName: 'Jelena Ilić', workerId: 'w1' });
const NIKOLA = bid({ id: 'b2', workerName: 'Nikola Đorđević', workerId: 'w2' });
const withStatus = (status: string, extra: object = {}) =>
  job({ status, bidCount: 2, bids: [{ ...JELENA, status: 'accepted', workerPhone: '+381600000102' }, { ...NIKOLA, status: 'rejected' }], ...extra } as never);

let detail: () => Response;
let finishAnswer: () => Response;
let finishes: number;

beforeEach(() => {
  jest.clearAllMocks();
  finishes = 0;
  detail = () => json(200, withStatus('assigned'));
  finishAnswer = () => json(200, withStatus('done'));
  signIn();
  installFetch(async (req, url) => {
    if (url.pathname === '/api/me') return json(200, clientMe());
    if (url.pathname === '/api/jobs/j1/finish' && req.method === 'POST') {
      finishes++;
      return finishAnswer();
    }
    if (url.pathname === '/api/jobs/j1') return detail();
    if (url.pathname === '/api/jobs/mine') return json(200, { items: [], nextCursor: null });
    return json(404);
  });
});

describe('US-0085 client marks work as finished', () => {
  it('AC1 shows the button on an Assigned job only', async () => {
    await renderWithProviders(<RequestDetailScreen />);
    expect(await screen.findByRole('button', { name: 'Mark work as finished' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeTruthy();
  });

  it('AC1 no button on an Open job', async () => {
    detail = () => json(200, job({ status: 'open' }));
    await renderWithProviders(<RequestDetailScreen />);
    await screen.findByRole('button', { name: 'Cancel request' });
    expect(screen.queryByRole('button', { name: 'Mark work as finished' })).toBeNull();
  });

  it('AC2 Not now sends nothing', async () => {
    await renderWithProviders(<RequestDetailScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Mark work as finished' }));
    expect(screen.getByText('Mark work as finished?')).toBeTruthy();
    expect(screen.getByText("You and Jelena will then rate each other. You can't undo this.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByText('Mark work as finished?')).toBeNull());
    expect(finishes).toBe(0);
  });

  it('AC2/AC3/AC4 confirming sends once and shows Finished, keeps address and Call', async () => {
    await renderWithProviders(<RequestDetailScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Mark work as finished' }));
    const confirm = screen.getByRole('button', { name: 'Mark as finished' });
    await fireEvent.press(confirm);
    await fireEvent.press(confirm);
    expect(await screen.findByText('Finished')).toBeTruthy();
    expect(finishes).toBe(1);
    expect(screen.queryByRole('button', { name: 'Mark work as finished' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel request' })).toBeNull();
    expect(screen.getByText('Njegoševa 24')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Call Jelena/ })).toBeTruthy();
  });

  it('AC5 job_not_assigned reloads and shows the current status', async () => {
    finishAnswer = () => problem(409, 'job_not_assigned');
    await renderWithProviders(<RequestDetailScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Mark work as finished' }));
    detail = () => json(200, withStatus('cancelled', { cancelledBy: 'worker' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Mark as finished' }));
    expect(await screen.findByText('This job was already updated.')).toBeTruthy();
    expect(await screen.findByText('Cancelled')).toBeTruthy();
  });

  it('AC5 a server error keeps the button', async () => {
    finishAnswer = () => problem(500, 'server_error');
    await renderWithProviders(<RequestDetailScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Mark work as finished' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Mark as finished' }));
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mark work as finished' })).toBeTruthy();
  });
});
