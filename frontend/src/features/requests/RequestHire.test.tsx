import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { dial } from '@/lib/dial';
import { RequestDetailScreen } from './RequestDetailScreen';
import { arrivalLabel } from './requestUtils';
import { bid, clientMe, installFetch, job, json, newQueryClient, problem, renderWithProviders, signIn } from './testSupport';
import { requestKey } from './useMyRequests';

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({ id: 'j1' }),
}));
jest.mock('@/lib/pickPhotos', () => ({ canTakePhoto: false, pickPhotos: jest.fn() }));
jest.mock('@/lib/dial', () => ({ dial: jest.fn().mockResolvedValue(true) }));

const JELENA = bid({ id: 'b1', workerName: 'Jelena Ilić', workerId: 'w1' });
const NIKOLA = bid({ id: 'b2', workerName: 'Nikola Đorđević', workerId: 'w2', arrivalWindowStart: '2026-12-09T22:00:00Z', arrivalWindowEnd: '2026-12-10T01:00:00Z' });
const openJob = () => job({ bidCount: 2, bids: [JELENA, NIKOLA] });
const hiredJob = () =>
  job({
    status: 'assigned', bidCount: 2,
    bids: [{ ...JELENA, status: 'accepted', workerPhone: '+381600000102' }, { ...NIKOLA, status: 'rejected' }],
  });

let detail: () => Response;
let hires: Record<string, unknown>[];
let hireAnswer: () => Response | Promise<Response>;
let detailCalls: number;
let listCalls: number;

beforeEach(() => {
  jest.clearAllMocks();
  detail = () => json(200, openJob());
  hires = [];
  detailCalls = 0;
  listCalls = 0;
  hireAnswer = () => json(200, hiredJob());
  signIn();
  installFetch(async (req, url) => {
    if (url.pathname === '/api/me') return json(200, clientMe());
    if (url.pathname === '/api/jobs/j1/hire' && req.method === 'POST') {
      hires.push((await req.clone().json()) as Record<string, unknown>);
      return hireAnswer();
    }
    if (url.pathname === '/api/jobs/j1') {
      detailCalls++;
      return detail();
    }
    if (url.pathname === '/api/jobs/mine') {
      listCalls++;
      return json(200, { items: [], nextCursor: null });
    }
    return json(404);
  });
});

const renderDetail = (client = newQueryClient()) => renderWithProviders(<RequestDetailScreen />, client);
const openDialog = async (name = 'Hire Jelena') => await fireEvent.press(await screen.findByRole('button', { name: new RegExp(`^${name}`) }));

describe('US-0077 hire from the request page', () => {
  it('AC1 each active bid has a Hire button with a descriptive label', async () => {
    await renderDetail();
    expect(await screen.findByRole('button', { name: `Hire Jelena, ${arrivalLabel(JELENA.arrivalWindowStart, JELENA.arrivalWindowEnd).replace(/^Arrives/, 'arrives')}` })).toBeTruthy();
    expect(screen.getByText('Hire Jelena')).toBeTruthy();
    expect(screen.getByText('Hire Nikola')).toBeTruthy();
  });

  it('AC2 Hire opens the dialog; Not now sends nothing', async () => {
    await renderDetail();
    await openDialog();
    expect(screen.getByText('Hire Jelena?')).toBeTruthy();
    expect(screen.getByText("Jelena will see your full address and phone number. The other workers will see they weren't selected.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByText('Hire Jelena?')).toBeNull());
    expect(hires).toHaveLength(0);
  });

  it('AC2 confirming sends the bid id once, even on a double tap', async () => {
    await renderDetail();
    await openDialog();
    const confirm = screen.getByRole('button', { name: 'Hire' });
    await fireEvent.press(confirm);
    await fireEvent.press(confirm);
    expect(await screen.findByText('You hired Jelena.')).toBeTruthy();
    expect(hires).toEqual([{ bidId: 'b1' }]);
  });

  it('AC3 success shows the banner, Worker hired, Hired / Not selected and no buttons, and reloads My requests', async () => {
    const client = newQueryClient();
    await renderDetail(client);
    await openDialog();
    await fireEvent.press(screen.getByRole('button', { name: 'Hire' }));
    expect(await screen.findByText('You hired Jelena.')).toBeTruthy();
    expect(screen.getByText('Worker hired')).toBeTruthy();
    expect(screen.getByText('Hired')).toBeTruthy();
    expect(screen.getByText('Not selected')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Hire / })).toBeNull();
    expect(detailCalls).toBe(1);
    expect((client.getQueryData(requestKey('u1', 'j1')) as { status: string }).status).toBe('assigned');
  });

  it('AC4 job_not_open shows the message and reloads', async () => {
    hireAnswer = () => problem(409, 'job_not_open');
    await renderDetail();
    await openDialog();
    detail = () => json(200, hiredJob());
    await fireEvent.press(screen.getByRole('button', { name: 'Hire' }));
    expect(await screen.findByText('This request is no longer open.')).toBeTruthy();
    await waitFor(() => expect(detailCalls).toBe(2));
    expect(await screen.findByText('Worker hired')).toBeTruthy();
  });

  it.each([['409 bid_not_active', 409, 'bid_not_active'], ['404 bid_not_found', 404, 'bid_not_found']])(
    'AC4 %s shows "no longer available", reloads, the bid disappears and the other Hire stays',
    async (_n, status, code) => {
      hireAnswer = () => problem(status as number, code);
      await renderDetail();
      await openDialog();
      detail = () => json(200, job({ bidCount: 1, bids: [NIKOLA] }));
      await fireEvent.press(screen.getByRole('button', { name: 'Hire' }));
      expect(await screen.findByText('This worker is no longer available.')).toBeTruthy();
      await waitFor(() => expect(screen.queryByText('Jelena Ilić')).toBeNull());
      expect(screen.getByText('Hire Nikola')).toBeTruthy();
    },
  );

  it('AC5 a 5xx closes the dialog, shows the error and keeps the buttons', async () => {
    hireAnswer = () => json(500, {});
    await renderDetail();
    await openDialog();
    await fireEvent.press(screen.getByRole('button', { name: 'Hire' }));
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.queryByText('Hire Jelena?')).toBeNull();
    expect(screen.getByText('Hire Jelena')).toBeTruthy();
    expect(screen.getByText('Hire Nikola')).toBeTruthy();
  });

  it('AC5 a network error behaves the same', async () => {
    hireAnswer = () => { throw new TypeError('network'); };
    await renderDetail();
    await openDialog('Hire Nikola');
    await fireEvent.press(screen.getByRole('button', { name: 'Hire' }));
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByText('Hire Nikola')).toBeTruthy();
  });

  it('while sending, the other Hire buttons are disabled', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    hireAnswer = async () => { await gate; return json(200, hiredJob()); };
    await renderDetail();
    await openDialog();
    await fireEvent.press(screen.getByRole('button', { name: 'Hire' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Hire Nikola/ }).props.accessibilityState.disabled).toBe(true));
    release();
    expect(await screen.findByText('You hired Jelena.')).toBeTruthy();
  });

  it.each(['assigned', 'done', 'closed', 'cancelled'])('AC5 a %s job has no Hire button', async (status) => {
    detail = () => json(200, job({ status, bidCount: 2, bids: [JELENA, NIKOLA] }));
    await renderDetail();
    expect(await screen.findByText('Jelena Ilić')).toBeTruthy();
    expect(screen.queryByText(/^Hire /)).toBeNull();
  });

  it('AC5 an open job without bids has no Hire button', async () => {
    detail = () => json(200, job());
    await renderDetail();
    expect(await screen.findByText('No bids yet')).toBeTruthy();
    expect(screen.queryByText(/^Hire /)).toBeNull();
  });

  it('a withdrawn or rejected bid card never gets a Hire button', async () => {
    detail = () => json(200, job({ bidCount: 2, bids: [JELENA, { ...NIKOLA, status: 'rejected' }] }));
    await renderDetail();
    expect(await screen.findByText('Hire Jelena')).toBeTruthy();
    expect(screen.queryByText('Hire Nikola')).toBeNull();
  });
});

describe('US-0082 client calls the hired worker', () => {
  it('AC1/AC2 the Hired card shows the phone and Call Jelena, which opens the dialer', async () => {
    detail = () => json(200, hiredJob());
    await renderDetail();
    expect(await screen.findByText('+381 60 000 0102')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Call Jelena, +381 60 000 0102' }));
    expect(dial).toHaveBeenCalledWith('+381600000102');
    expect(screen.getAllByText(/^Call /)).toHaveLength(1);
  });

  it('AC1 the phone appears right after the hire without a second load', async () => {
    await renderDetail();
    await openDialog();
    await fireEvent.press(screen.getByRole('button', { name: 'Hire' }));
    expect(await screen.findByText('+381 60 000 0102')).toBeTruthy();
    expect(screen.getByText('Call Jelena')).toBeTruthy();
  });

  it('AC4 a Done job still shows the phone and Call Jelena', async () => {
    detail = () => json(200, { ...hiredJob(), status: 'done' });
    await renderDetail();
    expect(await screen.findByText('Call Jelena')).toBeTruthy();
  });

  it('AC4 a Closed job (no phone key) shows no call button', async () => {
    detail = () => json(200, job({ status: 'closed', bidCount: 1, bids: [{ ...JELENA, status: 'accepted' }] }));
    await renderDetail();
    expect(await screen.findByText('Hired')).toBeTruthy();
    expect(screen.queryByText(/^Call /)).toBeNull();
  });

  it('AC3 active and rejected bids show no phone or call button', async () => {
    detail = () => json(200, job({ bidCount: 2, bids: [JELENA, { ...NIKOLA, status: 'rejected' }] }));
    await renderDetail();
    expect(await screen.findByText('Jelena Ilić')).toBeTruthy();
    expect(screen.queryByText(/^Call /)).toBeNull();
    expect(screen.queryByText(/\+381/)).toBeNull();
  });
});
