import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { myBid, workerJob } from '@/features/bids/testSupport';
import { formatDate } from '@/features/requests/requestUtils';
import { RequestDetailScreen } from '@/features/requests/RequestDetailScreen';
import { WorkerJobScreen } from '@/features/jobs/WorkerJobScreen';
import { bid, clientMe, installFetch, job, json, problem, renderWithProviders, signIn, workerMe } from '@/features/requests/testSupport';

let screenKind: 'client' | 'worker' = 'client';
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({ id: 'j1' }),
}));
jest.mock('@/lib/pickPhotos', () => ({ canTakePhoto: false, pickPhotos: jest.fn() }));
jest.mock('@/lib/dial', () => ({ dial: jest.fn().mockResolvedValue(true) }));

const JELENA = bid({ id: 'b1', workerName: 'Jelena Ilić', workerId: 'w1' });
const NIKOLA = bid({ id: 'b2', workerName: 'Nikola Đorđević', workerId: 'w2' });
const mine = { stars: 4, comment: 'Quick and tidy', isAutomatic: false };
const theirs = { stars: 5, comment: null, isAutomatic: false };

const clientJob = (status: string, extra: object = {}) =>
  job({ status, bidCount: 2, bids: [{ ...JELENA, status: 'accepted', workerPhone: '+381600000102' }, { ...NIKOLA, status: 'rejected' }], ...extra } as never);
const workerView = (status: string, extra: object = {}) =>
  workerJob({ status, myBid: myBid({ jobId: 'j1', status: 'accepted', jobStatus: status as never }), clientFirstName: 'Ivana', ...extra } as never);

let detail: () => Response;
let rateAnswer: () => Response;
let bodies: unknown[];

beforeEach(() => {
  jest.clearAllMocks();
  bodies = [];
  signIn();
  installFetch(async (req, url) => {
    if (url.pathname === '/api/me') return json(200, screenKind === 'client' ? clientMe() : workerMe());
    if (url.pathname === '/api/jobs/j1/rating' && req.method === 'POST') {
      bodies.push(await req.json());
      return rateAnswer();
    }
    if (url.pathname === '/api/jobs/j1') return detail();
    if (url.pathname === '/api/jobs/mine') return json(200, { items: [], nextCursor: null });
    return json(404);
  });
});

const sides = [
  {
    name: 'client',
    render: () => renderWithProviders(<RequestDetailScreen />),
    make: (status: string, extra: object = {}) => clientJob(status, extra),
    other: 'Jelena',
  },
  {
    name: 'worker',
    render: () => renderWithProviders(<WorkerJobScreen />),
    make: (status: string, extra: object = {}) => workerView(status, extra),
    other: 'Ivana',
  },
];

describe.each(sides)('US-0088 $name rates after the work', ({ name, render, make, other }) => {
  beforeEach(() => {
    screenKind = name as 'client' | 'worker';
    detail = () => json(200, make('done'));
    rateAnswer = () => json(200, make('done', { myRating: mine }));
  });

  it('AC1 shows the form with no star picked', async () => {
    await render();
    expect(await screen.findByText(`Rate ${other}`)).toBeTruthy();
    expect(screen.getByLabelText('Rating 0 of 5')).toBeTruthy();
    expect(screen.getByLabelText('Comment (optional)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit rating' })).toBeTruthy();
  });

  it('AC1 no form for a job that is not done', async () => {
    detail = () => json(200, make('assigned'));
    await render();
    await screen.findByText('Problem');
    expect(screen.queryByText(`Rate ${other}`)).toBeNull();
  });

  it('AC2/AC3 sends once, then shows my rating and the waiting text', async () => {
    await render();
    await fireEvent.press(await screen.findByLabelText('4 stars'));
    await fireEvent.changeText(screen.getByLabelText('Comment (optional)'), '  Quick and tidy ');
    const submit = screen.getByRole('button', { name: 'Submit rating' });
    await fireEvent.press(submit);
    await fireEvent.press(submit);
    expect(await screen.findByText("You'll see " + other + "'s rating once they have rated you too.")).toBeTruthy();
    expect(bodies).toEqual([{ stars: 4, comment: 'Quick and tidy' }]);
    expect(screen.getByText('Rating sent')).toBeTruthy();
    expect(screen.getByLabelText('Rating 4 of 5')).toBeTruthy();
    expect(screen.getByText('Quick and tidy')).toBeTruthy();
    expect(screen.getByText('Finished')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Submit rating' })).toBeNull();
  });

  it('AC3 whitespace-only comment is sent as null', async () => {
    rateAnswer = () => json(200, make('done', { myRating: { stars: 3, comment: null, isAutomatic: false } }));
    await render();
    await fireEvent.press(await screen.findByLabelText('3 stars'));
    await fireEvent.changeText(screen.getByLabelText('Comment (optional)'), '   ');
    await fireEvent.press(screen.getByRole('button', { name: 'Submit rating' }));
    await screen.findByText('Rating sent');
    expect(bodies).toEqual([{ stars: 3, comment: null }]);
  });

  it('AC4 no star: message by the stars, nothing sent', async () => {
    await render();
    await fireEvent.press(await screen.findByRole('button', { name: 'Submit rating' }));
    expect(await screen.findByText('Pick 1 to 5 stars')).toBeTruthy();
    expect(bodies).toHaveLength(0);
  });

  it('AC4 comment over 500 characters (trimmed): message, nothing sent', async () => {
    await render();
    await fireEvent.press(await screen.findByLabelText('2 stars'));
    await fireEvent.changeText(screen.getByLabelText('Comment (optional)'), 'a'.repeat(501));
    await fireEvent.press(screen.getByRole('button', { name: 'Submit rating' }));
    expect(await screen.findByText('Keep the comment under 500 characters')).toBeTruthy();
    expect(bodies).toHaveLength(0);
  });

  it('AC4 500 characters plus padding is accepted', async () => {
    await render();
    await fireEvent.press(await screen.findByLabelText('2 stars'));
    await fireEvent.changeText(screen.getByLabelText('Comment (optional)'), ` ${'a'.repeat(500)} `);
    await fireEvent.press(screen.getByRole('button', { name: 'Submit rating' }));
    await screen.findByText('Rating sent');
    expect(bodies).toHaveLength(1);
  });

  it('BUG-0105 counts characters, not UTF-16 units: 300 emoji are accepted, 501 refused', async () => {
    await render();
    await fireEvent.press(await screen.findByLabelText('2 stars'));
    await fireEvent.changeText(screen.getByLabelText('Comment (optional)'), '😀'.repeat(501));
    await fireEvent.press(screen.getByRole('button', { name: 'Submit rating' }));
    expect(await screen.findByText('Keep the comment under 500 characters')).toBeTruthy();
    expect(bodies).toHaveLength(0);
    await fireEvent.changeText(screen.getByLabelText('Comment (optional)'), '😀'.repeat(300));
    await fireEvent.press(screen.getByRole('button', { name: 'Submit rating' }));
    await screen.findByText('Rating sent');
    expect(bodies).toHaveLength(1);
  });

  it('AC5 already_rated reloads and shows my first rating', async () => {
    rateAnswer = () => problem(409, 'already_rated');
    await render();
    await fireEvent.press(await screen.findByLabelText('5 stars'));
    detail = () => json(200, make('done', { myRating: mine }));
    await fireEvent.press(screen.getByRole('button', { name: 'Submit rating' }));
    expect(await screen.findByText('Quick and tidy')).toBeTruthy();
    expect(screen.getByLabelText('Rating 4 of 5')).toBeTruthy();
    expect(screen.queryByText('Rating sent')).toBeNull();
  });

  it('AC5 a server error keeps the stars and the comment', async () => {
    rateAnswer = () => problem(500, 'server_error');
    await render();
    await fireEvent.press(await screen.findByLabelText('4 stars'));
    await fireEvent.changeText(screen.getByLabelText('Comment (optional)'), 'Nice');
    await fireEvent.press(screen.getByRole('button', { name: 'Submit rating' }));
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByLabelText('Rating 4 of 5')).toBeTruthy();
    expect(screen.getByDisplayValue('Nice')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit rating' })).toBeTruthy();
  });

  it('US-0090 a Closed job shows both ratings read-only, with Automatic and no empty comment', async () => {
    detail = () => json(200, make('closed', { myRating: mine, otherRating: { stars: 1, comment: 'No answer', isAutomatic: true } }));
    await render();
    expect(await screen.findByText('Closed')).toBeTruthy();
    expect(screen.getByText('Ratings')).toBeTruthy();
    expect(screen.getByText('Your rating')).toBeTruthy();
    expect(screen.getByText(`${other}'s rating`)).toBeTruthy();
    expect(screen.getByLabelText('Rating 4 of 5')).toBeTruthy();
    expect(screen.getByLabelText('Rating 1 of 5')).toBeTruthy();
    expect(screen.getByText('Automatic')).toBeTruthy();
    expect(screen.getByText('No answer')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Submit rating' })).toBeNull();
  });

  it('US-0095 AC3 shows the auto-rating date while I owe a rating', async () => {
    detail = () => json(200, make('done', { ratingDueAt: '2026-12-22T10:00:00Z' }));
    await render();
    expect(await screen.findByText(`If you don't rate by ${formatDate('2026-12-22T10:00:00Z')}, we'll give 5 stars for you.`)).toBeTruthy();
  });

  it('US-0095 AC3 without a due date the notice is absent', async () => {
    await render();
    await screen.findByText(`Rate ${other}`);
    expect(screen.queryByText(/we'll give 5 stars/)).toBeNull();
  });

  it('US-0095 AC3 waiting text names the date after I rated', async () => {
    detail = () => json(200, make('done', { myRating: mine, ratingDueAt: '2026-12-22T10:00:00Z' }));
    await render();
    expect(
      await screen.findByText(`You'll see ${other}'s rating once they have rated you too, or by ${formatDate('2026-12-22T10:00:00Z')} at the latest.`),
    ).toBeTruthy();
  });

  it('US-0095 AC5 labels an automatic rating by the flag, even with another comment, for both ratings', async () => {
    detail = () =>
      json(200, make('closed', {
        myRating: { stars: 5, comment: 'Thanks a lot', isAutomatic: true },
        otherRating: { stars: 5, comment: 'Thanks a lot', isAutomatic: true },
      }));
    await render();
    expect(await screen.findAllByText('Automatic')).toHaveLength(2);
    expect(screen.getAllByText('Thanks a lot')).toHaveLength(2);
  });

  it('US-0095 AC5 a comment equal to the automatic text without the flag is not labelled', async () => {
    detail = () =>
      json(200, make('closed', {
        myRating: { stars: 5, comment: 'Automatic rating', isAutomatic: false },
        otherRating: theirs,
      }));
    await render();
    expect(await screen.findByText('Automatic rating')).toBeTruthy();
    expect(screen.queryByText('Automatic')).toBeNull();
  });

  it('US-0090 the second rating closes the job: Closed, both ratings, banner', async () => {
    rateAnswer = () => json(200, make('closed', { myRating: mine, otherRating: theirs }));
    await render();
    await fireEvent.press(await screen.findByLabelText('4 stars'));
    await fireEvent.press(screen.getByRole('button', { name: 'Submit rating' }));
    expect(await screen.findByText('Closed')).toBeTruthy();
    expect(screen.getByText('Rating sent')).toBeTruthy();
    expect(screen.getByLabelText('Rating 5 of 5')).toBeTruthy();
  });
});

describe('worker specifics', () => {
  beforeEach(() => {
    screenKind = 'worker';
  });

  it('a Closed job shows the street only, no Call button, first name only', async () => {
    detail = () =>
      json(200, workerView('closed', { myRating: mine, otherRating: theirs, houseNumber: undefined, client: undefined }));
    await renderWithProviders(<WorkerJobScreen />);
    expect(await screen.findByText("Ivana's rating")).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Call/ })).toBeNull();
    expect(screen.getByText('Jurija Gagarina')).toBeTruthy();
    expect(screen.queryByText(/Ana Marković/)).toBeNull();
  });

  it('a rejected bidder sees no form and no ratings', async () => {
    detail = () => json(200, workerJob({ status: 'done', myBid: myBid({ jobId: 'j1', status: 'rejected', jobStatus: 'done' }) } as never));
    await renderWithProviders(<WorkerJobScreen />);
    await screen.findByText('Finished');
    expect(screen.queryByText(/^Rate /)).toBeNull();
    expect(screen.queryByText('Ratings')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Submit rating' })).toBeNull();
  });
});

describe('client after Mark work as finished', () => {
  it('the form appears without leaving the page', async () => {
    screenKind = 'client';
    let finished = false;
    detail = () => json(200, clientJob('assigned'));
    rateAnswer = () => json(200, clientJob('done'));
    installFetch(async (req, url) => {
      if (url.pathname === '/api/me') return json(200, clientMe());
      if (url.pathname === '/api/jobs/j1/finish') {
        finished = true;
        return json(200, clientJob('done'));
      }
      if (url.pathname === '/api/jobs/j1') return detail();
      return json(200, { items: [], nextCursor: null });
    });
    await renderWithProviders(<RequestDetailScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Mark work as finished' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Mark as finished' }));
    expect(await screen.findByText('Rate Jelena')).toBeTruthy();
    await waitFor(() => expect(finished).toBe(true));
  });
});
