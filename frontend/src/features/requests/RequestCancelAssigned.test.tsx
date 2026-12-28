import { fireEvent, screen } from '@testing-library/react-native';
import { RequestDetailScreen } from './RequestDetailScreen';
import { bid, clientMe, installFetch, job, json, renderWithProviders, signIn } from './testSupport';

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({ id: 'j1' }),
}));
jest.mock('@/lib/pickPhotos', () => ({ canTakePhoto: false, pickPhotos: jest.fn() }));
jest.mock('@/lib/dial', () => ({ dial: jest.fn().mockResolvedValue(true) }));

const JELENA = bid({ id: 'b1', workerName: 'Jelena Ilić', workerId: 'w1' });
const NIKOLA = bid({ id: 'b2', workerName: 'Nikola Đorđević', workerId: 'w2' });
const assigned = () =>
  job({ status: 'assigned', bidCount: 2, bids: [{ ...JELENA, status: 'accepted', workerPhone: '+381600000102' }, { ...NIKOLA, status: 'rejected' }] });
const cancelled = (by: string) =>
  job({ status: 'cancelled', bidCount: 2, bids: [{ ...JELENA, status: 'accepted' }, { ...NIKOLA, status: 'rejected' }], cancelledBy: by } as never);

let detail: () => Response;
let cancels: number;
let cancelAnswer: () => Response;

beforeEach(() => {
  jest.clearAllMocks();
  cancels = 0;
  detail = () => json(200, assigned());
  cancelAnswer = () => json(200, cancelled('client'));
  signIn();
  installFetch(async (req, url) => {
    if (url.pathname === '/api/me') return json(200, clientMe());
    if (url.pathname === '/api/jobs/j1/cancel' && req.method === 'POST') {
      cancels++;
      return cancelAnswer();
    }
    if (url.pathname === '/api/jobs/j1') return detail();
    if (url.pathname === '/api/jobs/mine') return json(200, { items: [], nextCursor: null });
    return json(404);
  });
});

describe('US-0084 client cancels after hiring', () => {
  it('AC1 Assigned shows Cancel request with the worker dialog copy and cancels once', async () => {
    await renderWithProviders(<RequestDetailScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel request' }));
    expect(screen.getByText("Jelena will no longer see your address and phone number. If they are already on the way, call them first. You can't undo this.")).toBeTruthy();
    const confirm = screen.getAllByRole('button', { name: 'Cancel request' }).at(-1)!;
    await fireEvent.press(confirm);
    await fireEvent.press(confirm);
    expect(await screen.findByText('Request cancelled')).toBeTruthy();
    expect(screen.getByText('Cancelled')).toBeTruthy();
    expect(screen.getByText('You cancelled this request.')).toBeTruthy();
    expect(cancels).toBe(1);
    expect(screen.queryByRole('button', { name: /^Call/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel request' })).toBeNull();
  });

  it('AC3 a cancelled job keeps the client address and has no Call button', async () => {
    detail = () => json(200, cancelled('client'));
    await renderWithProviders(<RequestDetailScreen />);
    expect(await screen.findByText('Njegoševa 24')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Call/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel request' })).toBeNull();
  });

  it('shows who cancelled when the worker did', async () => {
    detail = () => json(200, cancelled('worker'));
    await renderWithProviders(<RequestDetailScreen />);
    expect(await screen.findByText('Jelena cancelled this job.')).toBeTruthy();
  });
});
