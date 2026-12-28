import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { myBid, workerJob } from '@/features/bids/testSupport';
import { installFetch, json, problem, renderWithProviders, signIn, workerMe } from '@/features/requests/testSupport';
import { WorkerJobScreen } from './WorkerJobScreen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({ id: 'j1' }),
}));
jest.mock('@/lib/dial', () => ({ dial: jest.fn().mockResolvedValue(true) }));

const full = {
  houseNumber: '24', entrance: '2', floor: '3', apartment: '12', addressNote: 'Ring twice',
  client: { name: 'Ana Marković', phone: '+381600000201' },
};
const jobWith = (status: string, bidStatus = 'accepted') =>
  workerJob({ status, myBid: myBid({ jobId: 'j1', status: bidStatus as never, jobStatus: status as never }), ...full } as never);

let answer: () => Response;
let finishAnswer: () => Response;
let finishes: number;

beforeEach(() => {
  jest.clearAllMocks();
  finishes = 0;
  answer = () => json(200, jobWith('assigned'));
  finishAnswer = () => json(200, jobWith('done'));
  signIn();
  installFetch(async (req, url) => {
    if (url.pathname === '/api/me') return json(200, workerMe());
    if (url.pathname === '/api/jobs/j1/finish' && req.method === 'POST') {
      finishes++;
      return finishAnswer();
    }
    if (url.pathname === '/api/jobs/j1') return answer();
    return json(404);
  });
});

const render = () => renderWithProviders(<WorkerJobScreen />);

describe('US-0085 hired worker marks work as finished', () => {
  it('AC1 only the hired worker on an Assigned job sees the button', async () => {
    answer = () => json(200, jobWith('assigned', 'rejected'));
    await render();
    await screen.findByText('#14 Light switch sparks');
    expect(screen.queryByRole('button', { name: 'Mark work as finished' })).toBeNull();
  });

  it('AC2 Not now sends nothing, dialog names the client', async () => {
    await render();
    await fireEvent.press(await screen.findByRole('button', { name: 'Mark work as finished' }));
    expect(screen.getByText("You and Ana will then rate each other. You can't undo this.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByText('Mark work as finished?')).toBeNull());
    expect(finishes).toBe(0);
  });

  it('AC2/AC3/AC4 confirming sends once, shows Finished, keeps address and Call', async () => {
    await render();
    await fireEvent.press(await screen.findByRole('button', { name: 'Mark work as finished' }));
    const confirm = screen.getByRole('button', { name: 'Mark as finished' });
    await fireEvent.press(confirm);
    await fireEvent.press(confirm);
    expect(await screen.findByText('Finished')).toBeTruthy();
    expect(finishes).toBe(1);
    expect(screen.getByText('Job finished')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mark work as finished' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel job' })).toBeNull();
    expect(screen.getByText('Ring twice')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Call Ana/ })).toBeTruthy();
  });

  it('AC5 job_not_assigned reloads and shows the current status', async () => {
    finishAnswer = () => problem(409, 'job_not_assigned');
    await render();
    await fireEvent.press(await screen.findByRole('button', { name: 'Mark work as finished' }));
    answer = () => json(200, jobWith('cancelled'));
    await fireEvent.press(screen.getByRole('button', { name: 'Mark as finished' }));
    expect(await screen.findByText('This job was already updated.')).toBeTruthy();
    expect(await screen.findByText('Cancelled')).toBeTruthy();
  });

  it('AC5 a server error keeps the button', async () => {
    finishAnswer = () => problem(500, 'server_error');
    await render();
    await fireEvent.press(await screen.findByRole('button', { name: 'Mark work as finished' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Mark as finished' }));
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mark work as finished' })).toBeTruthy();
  });
});
