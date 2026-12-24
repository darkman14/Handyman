import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { pickPhotos } from '@/lib/pickPhotos';
import { RequestDetailScreen } from './RequestDetailScreen';
import { arrivalLabel, formatDate, formatMoney } from './requestUtils';
import { bid, installFetch, job, json, referenceAnswer, renderWithProviders, signIn, clientMe, problem } from './testSupport';

const mockReplace = jest.fn();
const mockBack = jest.fn();
let mockCanGoBack = true;
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn(), back: mockBack, canGoBack: () => mockCanGoBack }),
  useLocalSearchParams: () => ({ id: 'j1' }),
}));
jest.mock('@/lib/pickPhotos', () => ({ canTakePhoto: false, pickPhotos: jest.fn() }));

const pick = pickPhotos as jest.Mock;
const photo = (n: number) => ({ uri: `file:///photo-${n}.jpg`, contentType: 'image/jpeg', sizeBytes: 1000 + n });
const stored = (n: number) => ({ id: `p${n}`, url: `https://signed.test/p${n}.jpg`, expiresAt: '2030-01-01T00:00:00Z' });

let current: { status: number; body: unknown };
let detailGate: Promise<void> | null;
let detailCalls: number;
let uploadStatus: number;
let uploadBody: Response | null;
let uploads: string[];

beforeEach(() => {
  jest.clearAllMocks();
  mockCanGoBack = true;
  current = { status: 200, body: job() };
  detailGate = null;
  detailCalls = 0;
  uploadStatus = 200;
  uploadBody = null;
  uploads = [];
  signIn();
  installFetch(async (req, url) => {
    if (url.pathname === '/api/me') return json(200, clientMe());
    if (url.pathname === '/api/jobs/j1' && req.method === 'GET') {
      detailCalls++;
      await detailGate;
      return json(current.status, current.body);
    }
    if (url.pathname.endsWith('/photos/upload-url')) {
      return uploadBody ?? json(200, { path: `u1/j1/${uploads.length}.jpg`, uploadUrl: 'https://storage.test/up', expiresAt: '2030-01-01T00:00:00Z' });
    }
    if (url.host === 'storage.test') return new Response(null, { status: uploadStatus });
    if (url.pathname === '/api/jobs/j1/photos') {
      uploads.push(((await req.clone().json()) as { path: string }).path);
      const body = current.body as ReturnType<typeof job>;
      current = { status: 200, body: { ...body, photoCount: Number(body.photoCount) + 1, photos: [...(body.photos ?? []), stored(uploads.length)] } };
      return json(201, stored(uploads.length));
    }
    if (url.protocol === 'file:') return new Response('bytes');
    return referenceAnswer(url) ?? json(404);
  });
});

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const renderDetail = () => renderWithProviders(<RequestDetailScreen />);

const FULL = job({
  entrance: '2', floor: '3', apartment: '12', addressNote: 'Ring the bell marked Marković; the gate code is 1234.',
  bidCount: 2,
  bids: [
    bid({ id: 'b1', workerName: 'Nikola Đorđević', workerRatingAverage: 4.62, workerRatingCount: 12, diagnosticFee: 2000, hourlyRate: 2200, note: 'I have the part.' }),
    bid({ id: 'b2', workerName: 'Jelena Ilić', status: 'accepted' }),
  ],
});

describe('US-0062 request page', () => {
  it('AC1 shows the number, title, status, trade, date, description and the full address', async () => {
    current.body = FULL;
    await renderDetail();
    expect(await screen.findByText('Request #12')).toBeTruthy();
    expect(screen.getByText('Dishwasher does not drain')).toBeTruthy();
    expect(screen.getByText('Open')).toBeTruthy();
    expect(screen.getByText(`Appliance repair · posted ${formatDate('2026-12-08T10:00:00Z')}`)).toBeTruthy();
    expect(screen.getByText('Water stays in the bottom after every wash.')).toBeTruthy();
    expect(screen.getByText('Njegoševa 24')).toBeTruthy();
    expect(screen.getByText('Entrance 2, floor 3, apartment 12')).toBeTruthy();
    expect(screen.getByText('Čubura, Vračar')).toBeTruthy();
    expect(screen.getByText('Ring the bell marked Marković; the gate code is 1234.')).toBeTruthy();
  });

  it('shows both dates when the bid window ends fall on different local days', async () => {
    const start = new Date(2026, 11, 9, 23, 0);
    const end = new Date(2026, 11, 10, 1, 0);
    current.body = job({ bidCount: 1, bids: [bid({ arrivalWindowStart: start.toISOString(), arrivalWindowEnd: end.toISOString() })] });
    await renderDetail();
    const label = arrivalLabel(start.toISOString(), end.toISOString());
    expect(await screen.findByText(label)).toBeTruthy();
    const day2 = end.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    expect(label.split(',').join(' ')).toContain(day2.split(',').join(' '));
  });

  it('AC2 lists the bids in the order sent with worker, rating, window, fees, note, time and outcome', async () => {
    current.body = FULL;
    await renderDetail();
    expect(await screen.findByText('Bids (2)')).toBeTruthy();
    const names = screen.getAllByText(/Nikola Đorđević|Jelena Ilić/).map((n) => n.props.children);
    expect(names).toEqual(['Nikola Đorđević', 'Jelena Ilić']);
    expect(screen.getByText('★ 4.6 (12)')).toBeTruthy();
    expect(screen.getByText('No ratings yet')).toBeTruthy();
    expect(screen.getAllByText(arrivalLabel('2026-12-09T08:00:00Z', '2026-12-09T11:00:00Z'))).toHaveLength(2);
    expect(screen.getByText(`Diagnostic fee ${formatMoney(2000)} RSD`)).toBeTruthy();
    expect(screen.getByText(`Hourly rate ${formatMoney(2200)} RSD`)).toBeTruthy();
    expect(screen.getByText('I have the part.')).toBeTruthy();
    expect(screen.getAllByText(/^Sent /)).toHaveLength(2);
    expect(screen.getByText('Hired')).toBeTruthy();
    expect(screen.queryByText('Not selected')).toBeNull();
  });

  it('AC2 labels a rejected bid "Not selected" and shows no phone', async () => {
    current.body = job({ bidCount: 1, bids: [bid({ status: 'rejected' })] });
    await renderDetail();
    expect(await screen.findByText('Not selected')).toBeTruthy();
    expect(screen.queryByText(/\+38160/)).toBeNull();
  });

  it('AC3 shows only the fields that were filled and "No bids yet"', async () => {
    await renderDetail();
    await screen.findByText('Request #12');
    expect(screen.queryByText(/Entrance|floor|apartment/i)).toBeNull();
    expect(screen.queryByText(/null/)).toBeNull();
    expect(screen.getByText('Bids (0)')).toBeTruthy();
    expect(screen.getByText('No bids yet')).toBeTruthy();
  });

  it('AC3 shows only the floor when only the floor was filled', async () => {
    current.body = job({ floor: '4' });
    await renderDetail();
    expect(await screen.findByText('Floor 4')).toBeTruthy();
  });

  it('AC4 says the request is not found for another client\'s or a missing job, and goes back to My requests', async () => {
    current = { status: 404, body: { code: 'job_not_found', status: 404 } };
    await renderDetail();
    expect(await screen.findByText("We couldn't find this request.")).toBeTruthy();
    expect(screen.queryByText('Try again')).toBeNull();
    await press('Back to My requests');
    expect(mockReplace).toHaveBeenCalledWith('/home');
  });

  it('AC4 Back goes to My requests when the page was opened by its URL with no history', async () => {
    mockCanGoBack = false;
    await renderDetail();
    await press('Back');
    expect(mockReplace).toHaveBeenCalledWith('/home');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('Back goes back in the history when there is one', async () => {
    await renderDetail();
    await press('Back');
    expect(mockBack).toHaveBeenCalled();
  });

  it('AC5 shows a loading state while the request loads', async () => {
    let release!: () => void;
    detailGate = new Promise<void>((r) => (release = r));
    await renderDetail();
    expect(await screen.findByLabelText('Loading the request')).toBeTruthy();
    await act(async () => release());
    expect(await screen.findByText('Request #12')).toBeTruthy();
  });

  it('AC5 shows an error with Try again, and Try again loads the request', async () => {
    current = { status: 500, body: {} };
    await renderDetail();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    current = { status: 200, body: job() };
    await press('Try again');
    expect(await screen.findByText('Request #12')).toBeTruthy();
  });

  it('US-0059 AC2 sends a worker who opens a request URL back home', async () => {
    current = { status: 403, body: { code: 'not_allowed', status: 403 } };
    await renderDetail();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
  });

  it('BUG-0100 sends a worker who gets the worker shape to the job page without showing the client page', async () => {
    const { bids: _bids, houseNumber: _house, ...workerShape } = job({ title: 'Worker view' });
    current = { status: 200, body: workerShape };
    await renderDetail();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({ pathname: '/jobs/[id]', params: { id: 'j1' } }));
    expect(screen.queryByText(/Bids \(/)).toBeNull();
    expect(screen.queryByText('Worker view')).toBeNull();
    expect(screen.queryByText(/Add photos/)).toBeNull();
  });
});

describe('US-0063 photos on the request page', () => {
  it('AC2 shows the photos from the API with labels and opens one full size with Close', async () => {
    current.body = job({ photoCount: 2, photos: [stored(1), stored(2)] });
    await renderDetail();
    expect(await screen.findByRole('button', { name: 'Photo 1 of 2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Photo 2 of 2' })).toBeTruthy();
    await press('Photo 2 of 2');
    expect(await screen.findByRole('button', { name: 'Close' })).toBeTruthy();
    await press('Close');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Close' })).toBeNull());
  });

  it('AC3 shows only the photos that arrived, never a placeholder for a missing one', async () => {
    current.body = job({ photoCount: 1, photos: [stored(1)] });
    await renderDetail();
    await screen.findByRole('button', { name: 'Photo 1 of 1' });
    expect(screen.queryByRole('button', { name: /Photo 2/ })).toBeNull();
  });

  it('AC4 offers Add photos on an Open request with fewer than 5, and uploads the pick then shows it', async () => {
    pick.mockResolvedValueOnce({ photos: [photo(1)], denied: false });
    await renderDetail();
    await press('Add photos');
    expect(await screen.findByRole('button', { name: 'Photo 1 of 1' })).toBeTruthy();
    expect(uploads).toEqual(['u1/j1/0.jpg']);
    expect(pick).toHaveBeenCalledWith('library', 5);
  });

  it('AC4 hides Add photos at 5 photos', async () => {
    current.body = job({ photoCount: 5, photos: [1, 2, 3, 4, 5].map(stored) });
    await renderDetail();
    await screen.findByRole('button', { name: 'Photo 5 of 5' });
    expect(screen.queryByRole('button', { name: 'Add photos' })).toBeNull();
  });

  it('AC4 hides Add photos when the request is not Open', async () => {
    current.body = job({ status: 'done' });
    await renderDetail();
    await screen.findByText('Request #12');
    expect(screen.queryByRole('button', { name: 'Add photos' })).toBeNull();
  });

  it('AC3 a failed upload is reported and Add photos stays so the person can try again', async () => {
    uploadStatus = 500;
    pick.mockResolvedValueOnce({ photos: [photo(1)], denied: false });
    await renderDetail();
    await press('Add photos');
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add photos' })).toBeTruthy();
  });

  it('US-0064 maps photo_limit_reached and job_not_open to their messages', async () => {
    uploadBody = problem(409, 'photo_limit_reached');
    pick.mockResolvedValueOnce({ photos: [photo(1)], denied: false });
    await renderDetail();
    await press('Add photos');
    expect(await screen.findByText('You can add up to 5 photos.')).toBeTruthy();
    uploadBody = problem(409, 'job_not_open');
    pick.mockResolvedValueOnce({ photos: [photo(2)], denied: false });
    await press('Add photos');
    expect(await screen.findByText('Photos can only be added while the request is open.')).toBeTruthy();
  });

  it('US-0064 AC4 a refused file type or size shows the file message', async () => {
    uploadBody = problem(400, 'validation_failed', { contentType: ['bad'] });
    pick.mockResolvedValueOnce({ photos: [photo(1)], denied: false });
    await renderDetail();
    await press('Add photos');
    expect(await screen.findByText("This file can't be added. Use a JPEG, PNG, WebP or HEIC photo up to 10 MB.")).toBeTruthy();
  });

  it('BUG-0063 keeps "You can add up to 5 photos." when the pick fills the last slots and Add photos goes away', async () => {
    current.body = job({ photoCount: 2, photos: [stored(1), stored(2)] });
    pick.mockResolvedValueOnce({ photos: [1, 2, 3, 4].map(photo), denied: false });
    await renderDetail();
    await press('Add photos');
    expect(await screen.findByRole('button', { name: 'Photo 5 of 5' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add photos' })).toBeNull();
    expect(screen.getByText('You can add up to 5 photos.')).toBeTruthy();
    expect(uploads).toHaveLength(3);
  });

  it('BUG-0064 a non-image file refused by the picker shows the file message, not "Something went wrong"', async () => {
    pick.mockRejectedValueOnce(new Error('Unsupported file type: text/plain. Only images and videos are supported.'));
    await renderDetail();
    await press('Add photos');
    expect(await screen.findByText("This file can't be added. Use a JPEG, PNG, WebP or HEIC photo up to 10 MB.")).toBeTruthy();
    expect(screen.queryByText('Something went wrong. Try again.')).toBeNull();
  });

  it('BUG-0064 any other picker failure stays "Something went wrong"', async () => {
    pick.mockRejectedValueOnce(new Error('boom'));
    await renderDetail();
    await press('Add photos');
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
  });

  it('BUG-0065 a 5xx on the upload URL says "Something went wrong. Try again."', async () => {
    uploadBody = json(500, {});
    pick.mockResolvedValueOnce({ photos: [photo(1)], denied: false });
    await renderDetail();
    await press('Add photos');
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.queryByText(/couldn't be uploaded/)).toBeNull();
  });
});
