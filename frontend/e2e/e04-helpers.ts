import { execSync } from 'node:child_process';
import path from 'node:path';
import { type Page, type Route } from '@playwright/test';
import { API, CORS, apiPutMe, areaIdByName, cleanCities, deleteProfile, expect, signIn, sql } from './e03-helpers';

/** Shared helpers for the E04 specs (post a request, My requests, request page, photos). Not a spec file. */

export { expect };
const ROOT = path.resolve(__dirname, '..', '..');
export const PETAR = '+381600000204';
export const MILAN = '+381600000202';
export const IVANA = '+381600000203';

// ---------------------------------------------------------------- calling the real API as the signed-in page

export async function token(page: Page): Promise<string> {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))!;
    return JSON.parse(localStorage.getItem(key)!).access_token as string;
  });
}

export type ApiResult = { status: number; body: any; text: string };
export async function api(page: Page, method: string, path: string, body?: unknown): Promise<ApiResult> {
  const t = await token(page);
  return page.evaluate(
    async ({ API, method, path, body, t }) => {
      const res = await fetch(`${API}${path}`, {
        method,
        headers: { authorization: `Bearer ${t}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        // not json
      }
      return { status: res.status, body: json, text };
    },
    { API, method, path, body, t },
  );
}

// ---------------------------------------------------------------- clients

/** Makes `phone` a brand-new client with a profile (and no home neighborhood), signed in on /home. */
export async function newClient(page: Page, phone: string, name = 'QA Klijent') {
  deleteClientData(phone);
  deleteProfile(phone);
  await signIn(page, phone, /\/onboarding$/);
  expect(await apiPutMe(page, { role: 'client', name })).toBe(200);
  await page.goto('/home');
  await expect(page.getByText(`Hi ${name}`).filter({ visible: true })).toBeVisible();
}

export const home = (page: Page, phone: string) => signIn(page, phone, /\/home$/);

// ---------------------------------------------------------------- database fixtures

const uid = (phone: string) => `(select id from app.users where phone = '${phone}')`;

let mayHaveStored = false;

/** Removes everything the clients own (jobs titled like titleLike): photos, bids, ratings, jobs and Storage objects. One CLI call when no photo was added. */
export function deleteClientData(phones: string | string[], titleLike = '%') {
  const list = (Array.isArray(phones) ? phones : [phones]).map((p) => `'${p}'`).join(',');
  const jobs = `select id from app.jobs where client_id in (select id from app.users where phone in (${list})) and title like '${titleLike}'`;
  if (mayHaveStored) {
    mayHaveStored = false;
    // SQL may not delete from storage tables: use the Storage API through the CLI (names start with jobs/<job id>/).
    const withObjects =
      `select id from (${jobs}) j where exists (select 1 from storage.objects o where o.bucket_id = 'job-photos' and split_part(o.name, '/', 2) = j.id::text)`;
    for (const row of sql(withObjects)) {
      if (!/^[0-9a-f-]{36}$/.test(String(row.id))) continue;
      try {
        execSync(`npx supabase storage rm -r ss:///job-photos/jobs/${row.id} --experimental --yes`, { cwd: ROOT, stdio: 'ignore' });
      } catch {
        // nothing stored for this job
      }
    }
  }
  sql(
    `with j as (${jobs}), ` +
      `r as (delete from app.ratings where job_id in (select id from j)), ` +
      `p as (delete from app.job_photos where job_id in (select id from j)), ` +
      `u as (update app.jobs set accepted_bid_id = null where id in (select id from j)), ` +
      `b as (delete from app.bids where job_id in (select id from j)) ` +
      `delete from app.jobs where id in (select id from j)`,
  );
}

export type JobFixture = {
  title: string;
  status?: 'Open' | 'Assigned' | 'Done' | 'Closed' | 'Cancelled';
  areaId?: number;
  createdAt?: string;
  entrance?: string | null;
  floor?: string | null;
  apartment?: string | null;
  note?: string | null;
};

export function insertJob(phone: string, j: JobFixture): string {
  const q = (v: string | null | undefined) => (v == null ? 'null' : `'${v.replace(/'/g, "''")}'`);
  const rows = sql(
    `insert into app.jobs (id, client_id, trade_id, title, description, area_id, street, house_number, entrance, floor, apartment, address_note, status, created_at) ` +
      `select gen_random_uuid(), ${uid(phone)}, (select id from app.trades where name = 'Appliance repair'), ${q(j.title)}, 'Water stays in the drum after every wash cycle.', ` +
      `${j.areaId ?? areaIdByName('Čubura')}, 'Njegoševa', '24', ${q(j.entrance)}, ${q(j.floor)}, ${q(j.apartment)}, ${q(j.note)}, '${j.status ?? 'Open'}', ${j.createdAt ? q(j.createdAt) : 'now()'} returning id`,
  );
  return rows[0].id as string;
}

export function insertBid(jobId: string, workerPhone: string, o: { status?: 'Active' | 'Accepted' | 'Rejected' | 'Withdrawn'; note?: string | null; fee?: number; rate?: number; hoursAgo?: number } = {}) {
  const note = o.note === undefined ? 'I can come with a spare pump.' : o.note;
  sql(
    `insert into app.bids (id, job_id, worker_id, arrival_window_start, arrival_window_end, diagnostic_fee, hourly_rate, note, status, created_at) ` +
      `select gen_random_uuid(), '${jobId}', ${uid(workerPhone)}, (date_trunc('day', now() at time zone 'utc') + interval '1 day 10 hours') at time zone 'utc', (date_trunc('day', now() at time zone 'utc') + interval '1 day 13 hours') at time zone 'utc', ${o.fee ?? 1500}, ${o.rate ?? 2500}, ` +
      `${note === null ? 'null' : `'${note.replace(/'/g, "''")}'`}, '${o.status ?? 'Active'}', now() - interval '${o.hoursAgo ?? 3} hours'`,
  );
}

export function setHome(phone: string, areaId: number | null) {
  sql(`update app.users set home_area_id = ${areaId ?? 'null'} where phone = '${phone}'`);
}
export const homeArea = (phone: string) => sql(`select home_area_id from app.users where phone = '${phone}'`)[0]?.home_area_id as number | null;
export const jobCount = (phone: string) => Number(sql(`select count(*) c from app.jobs where client_id = ${uid(phone)}`)[0].c);
export const photoCount = (phone: string) =>
  Number(sql(`select count(*) c from app.job_photos where job_id in (select id from app.jobs where client_id = ${uid(phone)})`)[0].c);
export const storageCount = (phone: string) =>
  Number(
    sql(
      `select count(*) c from storage.objects where bucket_id = 'job-photos' and split_part(name, '/', 2) in ` +
        `(select id::text from app.jobs where client_id = ${uid(phone)})`,
    )[0].c,
  );
export const jobsOf = (phone: string) =>
  sql(
    `select number, title, description, street, house_number, entrance, floor, apartment, address_note, area_id, status, store_id, trade_id ` +
      `from app.jobs where client_id = ${uid(phone)} order by number`,
  );
export const globalSnapshot = () =>
  sql(
    `select (select count(*) from app.jobs) jobs, (select count(*) from app.job_photos) photos, ` +
      `(select count(*) from storage.objects where bucket_id = 'job-photos') objects, (select count(*) from app.bids) bids, ` +
      `(select string_agg(phone || ':' || coalesce(home_area_id::text, '-') || ':' || coalesce(blocked_at::text, '-'), ',' order by phone) from app.users where phone like '+3816000001%' or phone like '+3816000002%' or phone = '+381600000999') users`,
  )[0];

// ---------------------------------------------------------------- form helpers

export const submitButton = (page: Page) => page.getByRole('button', { name: 'Post request', exact: true }).filter({ visible: true });
export const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true }).filter({ visible: true });

export async function openForm(page: Page) {
  await page.getByRole('button', { name: 'Post request', exact: true }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/requests\/new$/);
  await expect(page.getByRole('heading', { name: 'New request' })).toBeVisible();
}

export async function pickTrade(page: Page, trade: string) {
  await page.getByRole('radio', { name: trade, exact: true }).filter({ visible: true }).click();
}

/** Picks a neighborhood through the picker: opens "Change/Choose neighborhood", opens the municipality, taps the neighborhood. */
export async function pickArea(page: Page, muni: string, hood: string) {
  await cleanCities(page); // the shared dev database has stray top-level neighborhoods
  await page.getByRole('button', { name: /^(Change|Choose) neighborhood$/ }).click();
  const show = page.getByRole('button', { name: `Show ${muni}`, exact: true });
  const hide = page.getByRole('button', { name: `Hide ${muni}`, exact: true });
  await show.or(hide).waitFor();
  if (await show.count()) await show.click();
  await page.getByRole('radio', { name: hood, exact: true }).click();
}

export async function fillForm(
  page: Page,
  v: { trade?: string; title?: string; description?: string; street?: string; house?: string; entrance?: string; floor?: string; apartment?: string; note?: string },
) {
  if (v.trade) await pickTrade(page, v.trade);
  if (v.title !== undefined) await field(page, 'Title').fill(v.title);
  if (v.description !== undefined) await field(page, 'Describe the problem').fill(v.description);
  if (v.street !== undefined) await field(page, 'Street').fill(v.street);
  if (v.house !== undefined) await field(page, 'House number').fill(v.house);
  if (v.entrance !== undefined) await field(page, 'Entrance (optional)').fill(v.entrance);
  if (v.floor !== undefined) await field(page, 'Floor (optional)').fill(v.floor);
  if (v.apartment !== undefined) await field(page, 'Apartment (optional)').fill(v.apartment);
  if (v.note !== undefined) await field(page, 'Note for the worker (optional)').fill(v.note);
}

/** Records every POST /api/jobs (the create call) and lets `respond` answer it; default falls through to the real API. */
export async function watchPost(page: Page, respond?: (route: Route, body: Record<string, unknown>, n: number) => Promise<void> | void) {
  const bodies: Record<string, unknown>[] = [];
  await page.route('**/api/jobs', async (route) => {
    const req = route.request();
    if (req.method() !== 'POST') return route.fallback();
    const body = JSON.parse(req.postData() ?? '{}') as Record<string, unknown>;
    bodies.push(body);
    if (respond) return respond(route, body, bodies.length);
    return route.fallback();
  });
  return bodies;
}

export const fail = (route: Route, status = 500, code?: string) =>
  route.fulfill({ status, headers: CORS, contentType: 'application/problem+json', body: JSON.stringify({ status, ...(code ? { code } : {}) }) });

// ---------------------------------------------------------------- images

/** Draws a w x h picture in the browser and returns it as a file buffer. */
export async function makeImage(page: Page, type: 'image/jpeg' | 'image/png' | 'image/webp', w = 64, h = 48, name = 'photo'): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const b64 = await page.evaluate(
    async ({ type, w, h }) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d')!;
      const grad = g.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#d33');
      grad.addColorStop(1, '#36c');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
      const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), type, 0.8));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(s);
    },
    { type, w, h },
  );
  const ext = type === 'image/jpeg' ? 'jpg' : type === 'image/png' ? 'png' : 'webp';
  return { name: `${name}.${ext}`, mimeType: type, buffer: Buffer.from(b64, 'base64') };
}

/** Clicks "Add photos" and answers the browser's file chooser with these files. */
export async function addPhotos(page: Page, files: { name: string; mimeType: string; buffer: Buffer }[]) {
  mayHaveStored = true;
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add photos', exact: true }).filter({ visible: true }).click();
  await (await chooser).setFiles(files);
}

/** Adds one photo to a job through the real API flow (upload-url, PUT, confirm), as the signed-in page. Returns the confirm status. */
export async function uploadViaApi(page: Page, jobId: string, file: { mimeType: string; buffer: Buffer }): Promise<number> {
  mayHaveStored = true;
  const t = await token(page);
  return page.evaluate(
    async ({ API, jobId, t, type, b64 }) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const h = { authorization: `Bearer ${t}`, 'content-type': 'application/json' };
      const u = await fetch(`${API}/api/jobs/${jobId}/photos/upload-url`, { method: 'POST', headers: h, body: JSON.stringify({ contentType: type, sizeBytes: bytes.length }) });
      if (!u.ok) return u.status;
      const target = (await u.json()) as { path: string; uploadUrl: string };
      const put = await fetch(target.uploadUrl, { method: 'PUT', headers: { 'Content-Type': type }, body: new Blob([bytes], { type }) });
      if (!put.ok) return 1000 + put.status;
      const c = await fetch(`${API}/api/jobs/${jobId}/photos`, { method: 'POST', headers: h, body: JSON.stringify({ path: target.path }) });
      return c.status;
    },
    { API, jobId, t, type: file.mimeType, b64: file.buffer.toString('base64') },
  );
}
