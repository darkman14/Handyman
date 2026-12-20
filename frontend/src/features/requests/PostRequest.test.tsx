import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { pickPhotos } from '@/lib/pickPhotos';
import { PostRequestScreen } from './PostRequestScreen';
import { clientMe, installFetch, job, json, newQueryClient, problem, referenceAnswer, renderWithProviders, signIn, workerMe } from './testSupport';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));
jest.mock('@/lib/pickPhotos', () => ({ canTakePhoto: true, pickPhotos: jest.fn() }));

const pick = pickPhotos as jest.Mock;
const photo = (n: number) => ({ uri: `file:///photo-${n}.jpg`, contentType: 'image/jpeg', sizeBytes: 1000 + n });

let me: object;
let posts: Record<string, unknown>[];
let postAnswer: (() => Response | Promise<Response>) | null;
let uploadCalls: { uploadUrls: string[]; puts: string[]; confirms: string[] };
let putFails: string[];
let meCalls: number;

beforeEach(() => {
  jest.clearAllMocks();
  me = clientMe();
  posts = [];
  postAnswer = null;
  putFails = [];
  meCalls = 0;
  uploadCalls = { uploadUrls: [], puts: [], confirms: [] };
  signIn();
  installFetch(async (req, url) => {
    if (url.pathname === '/api/me') {
      meCalls++;
      return json(200, me);
    }
    if (url.pathname === '/api/jobs' && req.method === 'POST') {
      posts.push((await req.clone().json()) as Record<string, unknown>);
      return postAnswer ? postAnswer() : json(201, job({ id: 'new-job', number: 13 }));
    }
    if (url.pathname.endsWith('/photos/upload-url')) {
      const n = uploadCalls.uploadUrls.push(url.pathname);
      return json(200, { path: `u1/new-job/${n}.jpg`, uploadUrl: `https://storage.test/upload/${n}`, expiresAt: '2030-01-01T00:00:00Z' });
    }
    if (url.host === 'storage.test') {
      uploadCalls.puts.push(`${req.method} ${url.pathname} ${req.headers.get('Content-Type')}`);
      return putFails.includes(url.pathname) ? new Response(null, { status: 500 }) : new Response(null, { status: 200 });
    }
    if (url.pathname.endsWith('/photos') && req.method === 'POST') {
      uploadCalls.confirms.push(((await req.clone().json()) as { path: string }).path);
      return json(201, { id: 'p', url: 'https://x/p.jpg', expiresAt: '2030-01-01T00:00:00Z' });
    }
    if (url.protocol === 'file:') return new Response('bytes', { status: 200 });
    return referenceAnswer(url) ?? json(404);
  });
});

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const choose = async (name: string) => fireEvent.press(await screen.findByRole('radio', { name }));
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);
const renderForm = async () => {
  const utils = await renderWithProviders(<PostRequestScreen />, newQueryClient());
  await screen.findByText('New request');
  return utils;
};
const fillRequired = async () => {
  await choose('Plumbing');
  await type('Title', 'Leaking pipe');
  await type('Describe the problem', 'Water drips under the kitchen sink all day.');
  await type('Street', 'Maksima Gorkog');
  await type('House number', '17');
};
const submit = () => press('Post request');
const postedWith = (failed: number) =>
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/home', params: { posted: String(failed) } });

describe('US-0058 post a request', () => {
  it('AC1 pre-fills the home neighborhood and posts the typed request, then lands on home with "Request posted"', async () => {
    await renderForm();
    expect(screen.getByText('Neimar, Vračar')).toBeTruthy();
    await fillRequired();
    await submit();
    await waitFor(() => postedWith(0));
    expect(posts).toEqual([
      {
        tradeId: 3, title: 'Leaking pipe', description: 'Water drips under the kitchen sink all day.', areaId: 121,
        street: 'Maksima Gorkog', houseNumber: '17', entrance: null, floor: null, apartment: null, addressNote: null,
      },
    ]);
  });

  it('AC1 reloads the profile after posting so the home neighborhood is current', async () => {
    await renderForm();
    expect(meCalls).toBe(1);
    await fillRequired();
    await submit();
    await waitFor(() => postedWith(0));
    await waitFor(() => expect(meCalls).toBe(2));
  });

  it('AC1 lists the trades as a single choice', async () => {
    await renderForm();
    await choose('Plumbing');
    await choose('Electrical');
    expect(screen.getByRole('radio', { name: 'Electrical' })).toBeSelected();
    expect(screen.getByRole('radio', { name: 'Plumbing' })).not.toBeSelected();
  });

  it('AC2 sends entrance, floor, apartment and note trimmed', async () => {
    await renderForm();
    await fillRequired();
    await type('Entrance (optional)', ' B ');
    await type('Floor (optional)', '4');
    await type('Apartment (optional)', '15');
    await type('Note for the worker (optional)', ' Intercom broken, call on arrival ');
    await submit();
    await waitFor(() => postedWith(0));
    expect(posts[0]).toMatchObject({ entrance: 'B', floor: '4', apartment: '15', addressNote: 'Intercom broken, call on arrival' });
  });

  it('AC2 explains who sees the house number and the note', async () => {
    await renderForm();
    expect(screen.getByText('Only the worker you hire sees your house number, entrance, floor, apartment and note.')).toBeTruthy();
  });

  it('AC3 starts with an empty neighborhood for a client without a home, and the picker sets it', async () => {
    me = clientMe({ homeArea: null });
    await renderForm();
    expect(screen.getByText('Not chosen yet')).toBeTruthy();
    await press('Choose neighborhood');
    await press('Show Zvezdara');
    await choose('Đeram');
    expect(await screen.findByText('Đeram, Zvezdara')).toBeTruthy();
    await fillRequired();
    await submit();
    await waitFor(() => postedWith(0));
    expect(posts[0]).toMatchObject({ areaId: 131 });
  });

  it('AC3 lets the pre-filled neighborhood be replaced for one request', async () => {
    await renderForm();
    await press('Change neighborhood');
    await press('Show Vračar');
    await choose('Čubura');
    expect(await screen.findByText('Čubura, Vračar')).toBeTruthy();
    await fillRequired();
    await submit();
    await waitFor(() => postedWith(0));
    expect(posts[0]).toMatchObject({ areaId: 122 });
  });

  it('AC3 the neighborhood picker has no "All of" shortcut', async () => {
    await renderForm();
    await press('Change neighborhood');
    expect(await screen.findByRole('button', { name: 'Show Vračar' })).toBeTruthy();
    expect(screen.queryByText(/^All of/)).toBeNull();
  });

  it('AC4 shows the field messages and sends nothing when required fields are empty or only spaces', async () => {
    me = clientMe({ homeArea: null });
    await renderForm();
    await type('Street', '   ');
    await submit();
    expect(await screen.findByText('Pick a trade')).toBeTruthy();
    expect(screen.getByText('Pick your neighborhood')).toBeTruthy();
    expect(screen.getByText('Enter the street')).toBeTruthy();
    expect(screen.getByText('Enter the house number')).toBeTruthy();
    expect(screen.getByText('Enter a title (3 to 100 characters)')).toBeTruthy();
    expect(screen.getByText('Describe the problem (at least 10 characters)')).toBeTruthy();
    expect(posts).toHaveLength(0);
  });

  it('AC5 keeps what was typed when the checks fail', async () => {
    await renderForm();
    await type('Title', 'ab');
    await type('Street', 'Njegoševa');
    await submit();
    expect(await screen.findByText('Enter a title (3 to 100 characters)')).toBeTruthy();
    expect(screen.getByLabelText('Title').props.value).toBe('ab');
    expect(screen.getByLabelText('Street').props.value).toBe('Njegoševa');
  });

  it('AC5 shows the API field errors on their fields and keeps every value', async () => {
    postAnswer = () => problem(400, 'validation_failed', { street: ['bad'], houseNumber: ['bad'] });
    await renderForm();
    await fillRequired();
    await submit();
    expect(await screen.findByText('Enter the street')).toBeTruthy();
    expect(screen.getByText('Enter the house number')).toBeTruthy();
    expect(screen.getByLabelText('Street').props.value).toBe('Maksima Gorkog');
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('AC5 an area the API refuses is shown on the neighborhood', async () => {
    postAnswer = () => problem(400, 'validation_failed', { areaId: ['not a neighborhood'] });
    await renderForm();
    await fillRequired();
    await submit();
    expect(await screen.findByText('Pick your neighborhood')).toBeTruthy();
  });

  it('AC6 sends one request on a double tap and shows a busy button meanwhile', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    postAnswer = async () => {
      await gate;
      return json(201, job({ id: 'new-job' }));
    };
    await renderForm();
    await fillRequired();
    const button = await screen.findByRole('button', { name: 'Post request' });
    await fireEvent.press(button);
    await fireEvent.press(button);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Post request' })).toBeBusy());
    expect(posts).toHaveLength(1);
    await act(async () => release());
    await waitFor(() => postedWith(0));
    expect(posts).toHaveLength(1);
  });

  it('AC6 a server error shows "Something went wrong", keeps the form, and posting again works', async () => {
    postAnswer = () => json(500, {});
    await renderForm();
    await fillRequired();
    await submit();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByLabelText('Title').props.value).toBe('Leaking pipe');
    postAnswer = null;
    await submit();
    await waitFor(() => postedWith(0));
    expect(posts).toHaveLength(2);
  });

  it('AC6 a network error is the same message', async () => {
    postAnswer = async () => {
      throw new TypeError('Network request failed');
    };
    await renderForm();
    await fillRequired();
    await submit();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
  });

  it('US-0060 AC1 a rating_pending answer shows the rating message and keeps the form', async () => {
    postAnswer = () => problem(409, 'rating_pending');
    await renderForm();
    await fillRequired();
    await submit();
    expect(await screen.findByText('Rate your finished job before posting a new request.')).toBeTruthy();
    expect(screen.getByLabelText('Street').props.value).toBe('Maksima Gorkog');
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('US-0059 AC2 a not_allowed answer is a clear message', async () => {
    postAnswer = () => problem(403, 'not_allowed');
    await renderForm();
    await fillRequired();
    await submit();
    expect(await screen.findByText('Only clients can post requests.')).toBeTruthy();
  });

  it('US-0059 AC1 a profile_missing answer reloads the profile so the app can send the person to onboarding', async () => {
    postAnswer = () => problem(404, 'profile_missing');
    await renderForm();
    await fillRequired();
    await submit();
    expect(await screen.findByText('Create your profile first.')).toBeTruthy();
    await waitFor(() => expect(meCalls).toBe(2));
  });

  it('US-0059 AC2 sends a worker who opens the form back to home, without an error page', async () => {
    me = workerMe();
    await renderWithProviders(<PostRequestScreen />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
    expect(screen.queryByText('Something went wrong. Try again.')).toBeNull();
  });

  it('Cancel goes back home without sending anything', async () => {
    await renderForm();
    await press('Cancel');
    expect(mockReplace).toHaveBeenCalledWith('/home');
    expect(posts).toHaveLength(0);
  });

  it('shows an error with Try again when the profile cannot load', async () => {
    const original = global.fetch;
    installFetch(async (_req, url) => (url.pathname === '/api/me' ? json(500, {}) : (referenceAnswer(url) ?? json(404))));
    await renderWithProviders(<PostRequestScreen />);
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    global.fetch = original;
  });
});

describe('US-0063 photos on the form', () => {
  it('AC1 shows picked photos as thumbnails with a counter and Remove photo', async () => {
    pick.mockResolvedValueOnce({ photos: [photo(1), photo(2)], denied: false });
    await renderForm();
    await press('Add photos');
    expect(await screen.findByText('2 of 5')).toBeTruthy();
    expect(screen.getByLabelText('Photo 1 of 2')).toBeTruthy();
    expect(screen.getByLabelText('Photo 2 of 2')).toBeTruthy();
    await press('Remove photo 1 of 2');
    expect(await screen.findByText('1 of 5')).toBeTruthy();
    expect(screen.getByLabelText('Photo 1 of 1')).toBeTruthy();
  });

  it('AC1 does not post while a picked photo is still being prepared, and then posts it with the request', async () => {
    let finish!: () => void;
    pick.mockReturnValueOnce(new Promise((r) => { finish = () => r({ photos: [photo(1)], denied: false }); }));
    await renderForm();
    await fillRequired();
    await press('Add photos');
    fireEvent.press(await screen.findByRole('button', { name: 'Post request' }));
    expect(posts).toHaveLength(0);
    await act(async () => finish());
    expect(await screen.findByText('1 of 5')).toBeTruthy();
    await submit();
    await waitFor(() => postedWith(0));
    expect(posts).toHaveLength(1);
    expect(uploadCalls.confirms).toHaveLength(1);
  });

  it('AC1 offers Take photo on phones', async () => {
    await renderForm();
    expect(screen.getByRole('button', { name: 'Take photo' })).toBeTruthy();
    pick.mockResolvedValueOnce({ photos: [photo(1)], denied: false });
    await press('Take photo');
    expect(pick).toHaveBeenCalledWith('camera', 5);
    expect(await screen.findByText('1 of 5')).toBeTruthy();
  });

  it('AC1 keeps the first 5 of 7 picked photos, says so, and hides Add photos at 5', async () => {
    pick.mockResolvedValueOnce({ photos: [1, 2, 3, 4, 5, 6, 7].map(photo), denied: false });
    await renderForm();
    await press('Add photos');
    expect(await screen.findByText('5 of 5')).toBeTruthy();
    expect(screen.getByText('You can add up to 5 photos.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add photos' })).toBeNull();
    expect(screen.queryByLabelText('Photo 1 of 6')).toBeNull();
    expect(screen.getByLabelText('Photo 5 of 5')).toBeTruthy();
  });

  it('AC1 a refused camera permission shows how to allow it and the form still works', async () => {
    pick.mockResolvedValueOnce({ photos: [], denied: true });
    await renderForm();
    await press('Take photo');
    expect(await screen.findByText('Allow access to your photos in Settings to add them.')).toBeTruthy();
    await fillRequired();
    await submit();
    await waitFor(() => postedWith(0));
  });

  it('AC2 creates the job, then uploads every photo through a signed URL and confirms each one', async () => {
    pick.mockResolvedValueOnce({ photos: [photo(1), photo(2)], denied: false });
    await renderForm();
    await press('Add photos');
    await screen.findByText('2 of 5');
    await fillRequired();
    await submit();
    await waitFor(() => postedWith(0));
    expect(posts).toHaveLength(1);
    expect(uploadCalls.uploadUrls).toHaveLength(2);
    expect(uploadCalls.puts).toEqual(['PUT /upload/1 image/jpeg', 'PUT /upload/2 image/jpeg']);
    expect(uploadCalls.confirms).toEqual(['u1/new-job/1.jpg', 'u1/new-job/2.jpg']);
  });

  it('AC2 shows the upload progress on the button and blocks a second send meanwhile', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    pick.mockResolvedValueOnce({ photos: [photo(1), photo(2)], denied: false });
    const inner = global.fetch as jest.Mock;
    await renderForm();
    await press('Add photos');
    await screen.findByText('2 of 5');
    await fillRequired();
    installFetch(async (req, url) => {
      if (url.host === 'storage.test') await gate;
      return inner(req.clone());
    });
    const button = await screen.findByRole('button', { name: 'Post request' });
    await fireEvent.press(button);
    expect(await screen.findByRole('button', { name: 'Uploading photo 1 of 2' })).toBeBusy();
    await fireEvent.press(screen.getByRole('button', { name: 'Uploading photo 1 of 2' }));
    await act(async () => release());
    await waitFor(() => postedWith(0));
    expect(posts).toHaveLength(1);
  });

  it('AC3 a photo that fails to upload keeps the request and is reported on home', async () => {
    putFails = ['/upload/2'];
    pick.mockResolvedValueOnce({ photos: [photo(1), photo(2)], denied: false });
    await renderForm();
    await press('Add photos');
    await screen.findByText('2 of 5');
    await fillRequired();
    await submit();
    await waitFor(() => postedWith(1));
    expect(posts).toHaveLength(1);
    expect(uploadCalls.confirms).toEqual(['u1/new-job/1.jpg']);
  });
});
