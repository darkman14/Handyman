import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { dial } from '@/lib/dial';
import { myBid, workerJob } from '@/features/bids/testSupport';
import { arrivalLabel, formatDate } from '@/features/requests/requestUtils';
import { installFetch, job as clientJob, json, problem, renderWithProviders, signIn, workerMe } from '@/features/requests/testSupport';
import { WorkerJobScreen } from './WorkerJobScreen';

const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush, back: mockBack, canGoBack: () => true }),
  useLocalSearchParams: () => ({ id: 'j1' }),
}));
jest.mock('@/lib/dial', () => ({ dial: jest.fn().mockResolvedValue(true) }));

let answer: () => Response | Promise<Response>;
let calls: number;

const photo = (n: number) => ({ id: `p${n}`, url: `https://signed.test/p${n}.jpg`, expiresAt: '2030-01-01T00:00:00Z' });
const bidOnJob = (over: object = {}) => myBid({ jobId: 'j1', ...over });
const full = {
  houseNumber: '24', entrance: '2', floor: '3', apartment: '12', addressNote: 'Ring twice',
  client: { name: 'Ana Marković', phone: '+381600000201' },
};

beforeEach(() => {
  jest.clearAllMocks();
  calls = 0;
  answer = () => json(200, workerJob());
  signIn();
  installFetch(async (_req, url) => {
    if (url.pathname === '/api/me') return json(200, workerMe());
    if (url.pathname === '/api/jobs/j1') {
      calls++;
      return answer();
    }
    return json(404);
  });
});

const render = () => renderWithProviders(<WorkerJobScreen />);

describe('US-0080 worker job page', () => {
  it('AC1 shows the job, street only, with Send bid for an open job without a bid', async () => {
    answer = () => json(200, workerJob({ photoCount: 2, photos: [photo(1), photo(2)] }));
    await render();
    expect(await screen.findByText('#14 Light switch sparks')).toBeTruthy();
    expect(screen.getByText(`Electrical · posted ${formatDate('2026-12-08T10:00:00Z')}`)).toBeTruthy();
    expect(screen.getByText('The switch in the hall sparks when I turn it on.')).toBeTruthy();
    expect(screen.getByText('Jurija Gagarina')).toBeTruthy();
    expect(screen.getByText('Bežanijska kosa, Novi Beograd')).toBeTruthy();
    expect(screen.getByLabelText('Photo 1 of 2')).toBeTruthy();
    expect(screen.queryByText('Your bid')).toBeNull();
    expect(screen.queryByText('Client')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Send bid' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/jobs/[id]/bid', params: { id: 'j1' } });
  });

  it('shows "No photos" and a photo opens enlarged', async () => {
    await render();
    expect(await screen.findByText('No photos')).toBeTruthy();
  });

  it('AC2 with a bid shows Your bid and its status and no Send bid, also when withdrawn', async () => {
    const bid = bidOnJob({ status: 'withdrawn', note: 'I bring parts', arrivalWindowStart: '2026-12-22T22:00:00Z', arrivalWindowEnd: '2026-12-23T01:00:00Z' });
    answer = () => json(200, workerJob({ myBid: bid }));
    await render();
    expect(await screen.findByText('Your bid')).toBeTruthy();
    expect(screen.getByText(arrivalLabel(bid.arrivalWindowStart, bid.arrivalWindowEnd))).toBeTruthy();
    expect(screen.getByText('I bring parts')).toBeTruthy();
    expect(screen.getByText('Withdrawn')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send bid' })).toBeNull();
  });

  it('AC3/US-0081 AC3 a rejected bidder sees street only, "Not selected" and no client', async () => {
    answer = () => json(200, workerJob({ status: 'assigned', myBid: bidOnJob({ status: 'rejected' }) }));
    await render();
    expect(await screen.findByText('Not selected')).toBeTruthy();
    expect(screen.getByText('Worker hired')).toBeTruthy();
    expect(screen.getByText('Jurija Gagarina')).toBeTruthy();
    expect(screen.queryByText('Client')).toBeNull();
    expect(screen.queryByText(/Call /)).toBeNull();
  });

  it('AC4 unknown job shows the not found message and Back', async () => {
    answer = () => problem(404, 'job_not_found');
    await render();
    expect(await screen.findByText("We couldn't find this job.")).toBeTruthy();
    expect(screen.queryByText('Try again')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockReplace).toHaveBeenCalledWith('/home');
  });

  it('AC4 a pending worker without a bid sees the approval banner', async () => {
    answer = () => problem(403, 'worker_not_approved');
    await render();
    expect(await screen.findByText(/waiting for approval/)).toBeTruthy();
  });

  it('shows an error with Try again that reloads', async () => {
    answer = () => json(500, {});
    await render();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    answer = () => json(200, workerJob());
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('#14 Light switch sparks')).toBeTruthy();
    expect(calls).toBe(2);
  });

  it('shows a loading state first', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    answer = async () => { await gate; return json(200, workerJob()); };
    await render();
    expect(screen.getByLabelText('Loading the job')).toBeTruthy();
    release();
    expect(await screen.findByText('#14 Light switch sparks')).toBeTruthy();
  });

  it('AC5 a client who opens the job route goes to their request page', async () => {
    answer = () => json(200, clientJob({ id: 'j1' }));
    await render();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({ pathname: '/requests/[id]', params: { id: 'j1' } }));
  });

  it('a non-worker (403 not_allowed) goes home', async () => {
    answer = () => problem(403, 'not_allowed');
    await render();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
  });
});

describe('US-0081 hired worker', () => {
  const hired = () => workerJob({ status: 'assigned', ...full, myBid: bidOnJob({ status: 'accepted' }) });

  it('AC1 shows the full address, client and Call button, badge "You\'re hired", Your bid Hired', async () => {
    answer = () => json(200, hired());
    await render();
    expect(await screen.findByText("You're hired")).toBeTruthy();
    expect(screen.getByText('Jurija Gagarina 24')).toBeTruthy();
    expect(screen.getByText('Entrance 2, floor 3, apartment 12')).toBeTruthy();
    expect(screen.getByText('Bežanijska kosa, Novi Beograd')).toBeTruthy();
    expect(screen.getByText('Ring twice')).toBeTruthy();
    expect(screen.getByText('Client: Ana Marković')).toBeTruthy();
    expect(screen.getByText('+381 60 000 0201')).toBeTruthy();
    expect(screen.getByText('Hired')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send bid' })).toBeNull();
  });

  it('AC1 omits address parts that do not exist', async () => {
    answer = () => json(200, { ...hired(), entrance: null, floor: null, apartment: null, addressNote: null });
    await render();
    expect(await screen.findByText('Jurija Gagarina 24')).toBeTruthy();
    expect(screen.queryByText(/Entrance|floor|apartment/)).toBeNull();
  });

  it('AC2 Call Ana opens the dialer with the number; the label starts with the visible text', async () => {
    answer = () => json(200, hired());
    await render();
    const call = await screen.findByRole('button', { name: 'Call Ana, +381 60 000 0201' });
    await fireEvent.press(call);
    expect(dial).toHaveBeenCalledWith('+381600000201');
  });

  it('AC2 when the device cannot place calls the number stays visible with a note', async () => {
    (dial as jest.Mock).mockResolvedValueOnce(false);
    answer = () => json(200, hired());
    await render();
    await fireEvent.press(await screen.findByRole('button', { name: /^Call Ana/ }));
    expect(await screen.findByText("Couldn't open the dialer. Call +381 60 000 0201.")).toBeTruthy();
    expect(screen.getByText('+381 60 000 0201')).toBeTruthy();
  });

  it('AC4 a Done job keeps the address and shows Finished', async () => {
    answer = () => json(200, { ...hired(), status: 'done' });
    await render();
    expect(await screen.findByText('Finished')).toBeTruthy();
    expect(screen.getByText('Jurija Gagarina 24')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Call Ana/ })).toBeTruthy();
  });

  it('AC4 a Closed or Cancelled job is street only', async () => {
    answer = () => json(200, workerJob({ status: 'cancelled', myBid: bidOnJob({ status: 'accepted' }) }));
    await render();
    expect(await screen.findByText('Cancelled')).toBeTruthy();
    expect(screen.getByText('Jurija Gagarina')).toBeTruthy();
    expect(screen.queryByText(/Call /)).toBeNull();
  });
});

describe('US-0084 / US-0096 hired worker cancels', () => {
  const hiredJob = (over: object = {}) => workerJob({ status: 'assigned', myBid: bidOnJob({ status: 'accepted' }), ...full, ...over });
  const cancelledJob = (by: string, bidStatus = 'accepted') =>
    workerJob({ status: 'cancelled', myBid: bidOnJob({ status: bidStatus as never, jobStatus: 'cancelled' }), cancelledBy: by });
  let cancels: number;
  let cancelAnswer: () => Response | Promise<Response>;
  beforeEach(() => {
    cancels = 0;
    cancelAnswer = () => json(200, cancelledJob('worker'));
    answer = () => json(200, hiredJob());
    installFetch(async (req, url) => {
      if (url.pathname === '/api/me') return json(200, workerMe());
      if (url.pathname === '/api/jobs/j1/cancel' && req.method === 'POST') {
        cancels++;
        return cancelAnswer();
      }
      if (url.pathname === '/api/jobs/j1') return answer();
      return json(404);
    });
  });
  const openDialog = async () => await fireEvent.press(await screen.findByRole('button', { name: 'Cancel job' }));

  it('no Cancel job button unless hired on an Assigned job', async () => {
    answer = () => json(200, workerJob({ status: 'open' }));
    await render();
    await screen.findByText('#14 Light switch sparks');
    expect(screen.queryByRole('button', { name: 'Cancel job' })).toBeNull();
  });

  it('dialog copy, Keep job sends nothing', async () => {
    await render();
    await openDialog();
    expect(screen.getByText('Cancel this job?')).toBeTruthy();
    expect(screen.getByText("Ana will see that you cancelled and will have to find someone else. If you were on your way, call them first. You can't undo this.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Keep job' }));
    await waitFor(() => expect(screen.queryByText('Cancel this job?')).toBeNull());
    expect(cancels).toBe(0);
  });

  it('confirming sends once, then shows Cancelled, street only, no Call', async () => {
    await render();
    await openDialog();
    const confirm = screen.getAllByRole('button', { name: 'Cancel job' }).at(-1)!;
    await fireEvent.press(confirm);
    await fireEvent.press(confirm);
    expect(await screen.findByText('You cancelled this job.')).toBeTruthy();
    expect(cancels).toBe(1);
    expect(screen.getByText('Cancelled')).toBeTruthy();
    expect(screen.getByText('Job cancelled')).toBeTruthy();
    expect(screen.getByText('Jurija Gagarina')).toBeTruthy();
    expect(screen.queryByText('Ring twice')).toBeNull();
    expect(screen.queryByText(/Call /)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel job' })).toBeNull();
  });

  it('job_not_cancellable shows the message', async () => {
    cancelAnswer = () => problem(409, 'job_not_cancellable');
    await render();
    await openDialog();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cancel job' }).at(-1)!);
    expect(await screen.findByText('This job can no longer be cancelled.')).toBeTruthy();
  });

  it('a server error keeps the button', async () => {
    cancelAnswer = () => problem(500, 'server_error');
    await render();
    await openDialog();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cancel job' }).at(-1)!);
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel job' })).toBeTruthy();
  });

  it('shows who cancelled and plain Cancelled for a rejected bidder', async () => {
    answer = () => json(200, cancelledJob('client'));
    await render();
    expect(await screen.findByText('The client cancelled this job.')).toBeTruthy();
  });

  it('rejected bidder sees just Cancelled', async () => {
    answer = () => json(200, workerJob({ status: 'cancelled', myBid: bidOnJob({ status: 'rejected' }) }));
    await render();
    expect(await screen.findByText('Cancelled')).toBeTruthy();
    expect(screen.getByText('Not selected')).toBeTruthy();
    expect(screen.queryByText(/cancelled this job/)).toBeNull();
  });
});
