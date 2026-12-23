import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { clientMe, installFetch, json, newQueryClient, problem, renderWithProviders, signIn, workerMe } from '@/features/requests/testSupport';
import { BidFormScreen } from './BidFormScreen';
import { toDateInput } from './bidUtils';
import { openJobsKey } from '@/features/openJobs/useOpenJobs';
import { myBid, page, workerJob } from './testSupport';

const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn(), setParams: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));

let me: object;
let posts: { path: string; body: Record<string, unknown> }[];
let jobAnswer: () => Response;
let postAnswer: (() => Response | Promise<Response>) | null;

const day = (offset: number) => toDateInput(new Date(Date.now() + offset * 86_400_000));
const SENT = { pathname: '/home', params: { bidSent: '1' } };

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { id: 'j1' };
  me = workerMe();
  posts = [];
  postAnswer = null;
  jobAnswer = () => json(200, workerJob());
  signIn();
  installFetch(async (req, url) => {
    if (url.pathname === '/api/me') return json(200, me);
    if (url.pathname === '/api/jobs/open') {
      return json(200, page([]));
    }
    if (url.pathname === '/api/jobs/j1' && req.method === 'GET') return jobAnswer();
    if (url.pathname === '/api/bids/mine') return json(200, page([]));
    if (url.pathname.endsWith('/bids') && req.method === 'POST') {
      posts.push({ path: url.pathname, body: (await req.clone().json()) as Record<string, unknown> });
      return postAnswer ? postAnswer() : json(201, { id: 'b1' });
    }
    return json(404);
  });
});

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);
const renderForm = async () => {
  const client = newQueryClient();
  client.setQueryData(openJobsKey('u1'), { pages: [page([])], pageParams: [undefined] });
  await renderWithProviders(<BidFormScreen />, client);
  return client;
};
const fillValid = async (over: Partial<Record<string, string>> = {}) => {
  const v = { 'From date': day(1), 'From time': '10:00', 'To time': '12:00', 'Diagnostic fee (RSD)': '1500', 'Hourly rate (RSD)': '2500', 'Note (optional)': 'I bring spare switches', ...over };
  for (const [label, text] of Object.entries(v)) await type(label, text as string);
};

describe('US-0072 bid form', () => {
  it('AC1 shows the job summary and the fields', async () => {
    await renderForm();
    expect(await screen.findByText('#14 Light switch sparks')).toBeTruthy();
    expect(screen.getByText('The switch in the hall sparks when I turn it on.')).toBeTruthy();
    expect(screen.getByText('Electrical · Bežanijska kosa, Novi Beograd')).toBeTruthy();
    expect(screen.getByText('Jurija Gagarina')).toBeTruthy();
    for (const l of ['From date', 'From time', 'To date', 'To time', 'Diagnostic fee (RSD)', 'Hourly rate (RSD)', 'Note (optional)']) {
      expect(screen.getByLabelText(l)).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Send bid' })).toBeTruthy();
  });

  it('AC2 a valid bid is sent as UTC, trimmed, and goes home with the Bid sent banner param', async () => {
    const client = await renderForm();
    await fillValid({ 'Note (optional)': '  I bring spare switches  ' });
    await press('Send bid');
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(SENT));
    expect(posts).toHaveLength(1);
    expect(posts[0].path).toBe('/api/jobs/j1/bids');
    const [y, m, d] = day(1).split('-').map(Number);
    expect(posts[0].body).toEqual({
      arrivalWindowStart: new Date(y, m - 1, d, 10, 0).toISOString(),
      arrivalWindowEnd: new Date(y, m - 1, d, 12, 0).toISOString(),
      diagnosticFee: 1500,
      hourlyRate: 2500,
      note: 'I bring spare switches',
    });
    await waitFor(() => expect(client.getQueryState(openJobsKey('u1'))?.isInvalidated).toBe(true));
  });

  it('a note of only spaces is sent as no note and a fee of 0 is allowed', async () => {
    await renderForm();
    await fillValid({ 'Note (optional)': '   ', 'Diagnostic fee (RSD)': '0' });
    await press('Send bid');
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].body).toMatchObject({ note: null, diagnosticFee: 0 });
  });

  it('a double tap on Send bid sends one request', async () => {
    postAnswer = () => new Promise<Response>((r) => setTimeout(() => r(json(201, { id: 'b1' })), 50));
    await renderForm();
    await fillValid();
    const button = await screen.findByRole('button', { name: 'Send bid' });
    await fireEvent.press(button);
    await fireEvent.press(button);
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(posts).toHaveLength(1);
  });

  it('AC5 empty fields show their messages and send nothing', async () => {
    await renderForm();
    await press('Send bid');
    expect(await screen.findByText('Pick a start date')).toBeTruthy();
    expect(screen.getByText('Pick an end date')).toBeTruthy();
    expect(screen.getByText('Enter the diagnostic fee')).toBeTruthy();
    expect(screen.getByText('Enter the hourly rate')).toBeTruthy();
    expect(posts).toHaveLength(0);
  });

  it('AC5 missing times and an end that is not after the start', async () => {
    await renderForm();
    await type('From date', day(1));
    await press('Send bid');
    expect(await screen.findByText('Pick a start time')).toBeTruthy();
    expect(screen.getByText('Pick an end time')).toBeTruthy();
    await fillValid({ 'From time': '12:00', 'To time': '12:00' });
    await press('Send bid');
    expect(await screen.findByText('The end must be after the start')).toBeTruthy();
    expect(posts).toHaveLength(0);
  });

  it.each([
    ['a non-numeric fee', { 'Diagnostic fee (RSD)': 'abc' }, 'Enter an amount from 0 to 100,000'],
    ['a fee with decimals', { 'Diagnostic fee (RSD)': '1500.5' }, 'Enter an amount from 0 to 100,000'],
    ['a fee above 100,000', { 'Diagnostic fee (RSD)': '100001' }, 'Enter an amount from 0 to 100,000'],
    ['an hourly rate of 0', { 'Hourly rate (RSD)': '0' }, 'Enter an amount from 1 to 100,000'],
    ['a start in the past', { 'From date': day(-1) }, "The start can't be in the past"],
    ['a start more than 30 days ahead', { 'From date': day(31) }, 'Pick a start within the next 30 days'],
    ['a window over 12 hours', { 'From time': '06:00', 'To time': '18:01' }, 'The window can be at most 12 hours'],
    ['a note over 500 characters', { 'Note (optional)': 'x'.repeat(501) }, 'The note can be at most 500 characters'],
    ['an impossible start date', { 'From date': '2026-02-31' }, 'Pick a start date'],
    ['an impossible end date', { 'To date': '2026-02-31' }, 'Pick an end date'],
  ])('AC1 (US-0073) %s is refused on the form', async (_n, over, message) => {
    await renderForm();
    await fillValid(over);
    await press('Send bid');
    expect(await screen.findByText(message)).toBeTruthy();
    expect(posts).toHaveLength(0);
  });

  it('AC1 (US-0072) To date follows From date until it is edited', async () => {
    await renderForm();
    await type('From date', day(1));
    expect(screen.getByLabelText('To date').props.value).toBe(day(1));
    await type('To date', day(2));
    await type('From date', day(3));
    expect(screen.getByLabelText('To date').props.value).toBe(day(2));
  });

  it('AC6 (US-0072) an overnight window 23:00 to 01:00 next day is sent as UTC instants', async () => {
    await renderForm();
    await fillValid({ 'From time': '23:00', 'To date': day(2), 'To time': '01:00' });
    await press('Send bid');
    await waitFor(() => expect(posts).toHaveLength(1));
    const [y, m, d] = day(1).split('-').map(Number);
    expect(posts[0].body).toMatchObject({
      arrivalWindowStart: new Date(y, m - 1, d, 23, 0).toISOString(),
      arrivalWindowEnd: new Date(y, m - 1, d + 1, 1, 0).toISOString(),
    });
  });

  it('the same-day 23:00 to 01:00 is refused: the end must be after the start', async () => {
    await renderForm();
    await fillValid({ 'From time': '23:00', 'To time': '01:00' });
    await press('Send bid');
    expect(await screen.findByText('The end must be after the start')).toBeTruthy();
    expect(posts).toHaveLength(0);
  });

  it('a window of exactly 12 hours and a fee of 100,000 are accepted', async () => {
    await renderForm();
    await fillValid({ 'From time': '06:00', 'To time': '18:00', 'Diagnostic fee (RSD)': '100000' });
    await press('Send bid');
    await waitFor(() => expect(posts).toHaveLength(1));
  });

  it('AC5 a server 400 shows on the named fields and keeps what was typed', async () => {
    postAnswer = () => problem(400, 'validation_failed', { arrivalWindowStart: ['bad'], hourlyRate: ['bad'] });
    await renderForm();
    await fillValid();
    await press('Send bid');
    expect(await screen.findByText('Check the arrival date and start time')).toBeTruthy();
    expect(screen.getByText('Enter an amount from 1 to 100,000')).toBeTruthy();
    expect(screen.getByLabelText('Hourly rate (RSD)').props.value).toBe('2500');
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('AC5 a server error shows a message near the button and keeps the values', async () => {
    postAnswer = () => json(500, {});
    await renderForm();
    await fillValid();
    await press('Send bid');
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByLabelText('Note (optional)').props.value).toBe('I bring spare switches');
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('US-0080 AC5 opening the bid route directly (a reload) loads the job from its URL', async () => {
    await renderForm();
    expect(await screen.findByText('#14 Light switch sparks')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('a job I already bid on goes to the job page', async () => {
    jobAnswer = () => json(200, workerJob({ myBid: myBid({ jobId: 'j1' }) }));
    await renderForm();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({ pathname: '/jobs/[id]', params: { id: 'j1' } }));
  });

  it('a job that is no longer open goes to the job page', async () => {
    jobAnswer = () => json(200, workerJob({ status: 'assigned' }));
    await renderForm();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({ pathname: '/jobs/[id]', params: { id: 'j1' } }));
  });

  it('an unknown job shows the not found message and Back', async () => {
    jobAnswer = () => problem(404, 'job_not_found');
    await renderForm();
    expect(await screen.findByText("We couldn't find this job.")).toBeTruthy();
    await press('Back to Open jobs');
    expect(mockReplace).toHaveBeenCalledWith('/home');
  });

  it('a pending worker goes home (the approval banner)', async () => {
    jobAnswer = () => problem(403, 'worker_not_approved');
    await renderForm();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
  });

  it('a server error offers Try again', async () => {
    jobAnswer = () => json(500, {});
    await renderForm();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    jobAnswer = () => json(200, workerJob());
    await press('Try again');
    expect(await screen.findByText('#14 Light switch sparks')).toBeTruthy();
  });

  it('a client who opens the bid route goes back home', async () => {
    me = clientMe();
    await renderForm();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
  });
});

describe('US-0073 refusals from the API', () => {
  let client: ReturnType<typeof newQueryClient>;
  const send = async () => {
    client = await renderForm();
    await fillValid();
    await press('Send bid');
  };

  it('AC2 already_bid', async () => {
    postAnswer = () => problem(409, 'already_bid');
    await send();
    expect(await screen.findByText('You already sent a bid for this job.')).toBeTruthy();
    expect(screen.getByLabelText('Hourly rate (RSD)').props.value).toBe('2500');
  });

  it('AC4 job_not_open reloads Open jobs', async () => {
    postAnswer = () => problem(409, 'job_not_open');
    await send();
    expect(await screen.findByText('This job is no longer open.')).toBeTruthy();
    await waitFor(() => expect(client.getQueryState(openJobsKey('u1'))?.isInvalidated).toBe(true));
  });

  it('AC5 job_not_found shows a message and a way back to Open jobs', async () => {
    postAnswer = () => problem(404, 'job_not_found');
    await send();
    expect(await screen.findByText("We couldn't find this job.")).toBeTruthy();
    await press('Back to Open jobs');
    expect(mockReplace).toHaveBeenCalledWith('/home');
  });
});

describe('US-0074 rating gate', () => {
  it('AC1 shows the gate message only after Send bid is tapped, keeping the form', async () => {
    postAnswer = () => problem(409, 'rating_pending');
    await renderForm();
    expect(screen.queryByText('Rate your finished job before sending a new bid.')).toBeNull();
    await fillValid();
    await press('Send bid');
    expect(await screen.findByText('Rate your finished job before sending a new bid.')).toBeTruthy();
    expect(screen.getByRole('alert', { name: /Rate your finished job/ })).toBeTruthy();
    expect(screen.getByLabelText('Diagnostic fee (RSD)').props.value).toBe('1500');
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe('US-0071 approval on submit', () => {
  it('shows the approval text when the API answers worker_not_approved', async () => {
    postAnswer = () => problem(403, 'worker_not_approved');
    await renderForm();
    await fillValid();
    await press('Send bid');
    expect(await screen.findByText(/Your profile is waiting for approval/)).toBeTruthy();
  });
});
