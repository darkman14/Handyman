import { ApiError } from '@/api/client';
import { installFetch, json, problem, signIn } from './testSupport';
import { uploadPhotos } from './uploadPhotos';

const photo = (n: number) => ({ uri: `file:///p${n}.jpg`, contentType: 'image/jpeg', sizeBytes: 100 + n });
let calls: string[];
let failPut: string[];
let urlAnswer: (() => Response) | null;

beforeEach(() => {
  calls = [];
  failPut = [];
  urlAnswer = null;
  signIn();
  installFetch(async (req, url) => {
    calls.push(`${req.method} ${url.host}${url.pathname}`);
    if (url.protocol === 'file:') return new Response('bytes');
    if (url.pathname.endsWith('/upload-url')) {
      if (urlAnswer) return urlAnswer();
      const body = (await req.clone().json()) as { contentType: string; sizeBytes: number };
      return json(200, { path: `u/j/${body.sizeBytes}.jpg`, uploadUrl: `https://storage.test/up/${body.sizeBytes}`, expiresAt: '2030-01-01T00:00:00Z' });
    }
    if (url.host === 'storage.test') return new Response(null, { status: failPut.includes(url.pathname) ? 500 : 200 });
    return json(201, { id: 'p', url: 'https://x', expiresAt: '2030-01-01T00:00:00Z' });
  });
});

describe('uploadPhotos (US-0063)', () => {
  it('asks the API for a signed URL, PUTs the file there, then confirms the path, for each photo in order', async () => {
    const progress: string[] = [];
    const out = await uploadPhotos('j', [photo(1), photo(2)], (n, t) => progress.push(`${n}/${t}`));
    expect(out).toMatchObject({ uploaded: 2, failed: 0 });
    expect(progress).toEqual(['1/2', '2/2']);
    expect(calls.filter((c) => !c.startsWith('GET /p'))).toEqual([
      'POST api.test/api/jobs/j/photos/upload-url', 'PUT storage.test/up/101', 'POST api.test/api/jobs/j/photos',
      'POST api.test/api/jobs/j/photos/upload-url', 'PUT storage.test/up/102', 'POST api.test/api/jobs/j/photos',
    ]);
  });

  it('counts a failed file and still uploads the others', async () => {
    failPut = ['/up/101'];
    const out = await uploadPhotos('j', [photo(1), photo(2)]);
    expect(out).toMatchObject({ uploaded: 1, failed: 1 });
  });

  it('stops asking after a 409 (limit reached or job not open) and counts the rest as failed', async () => {
    urlAnswer = () => problem(409, 'photo_limit_reached');
    const out = await uploadPhotos('j', [photo(1), photo(2), photo(3)]);
    expect(out).toMatchObject({ uploaded: 0, failed: 3 });
    expect(out.error).toBeInstanceOf(ApiError);
    expect(calls.filter((c) => c.endsWith('/upload-url'))).toHaveLength(1);
  });
});
