import { execSync } from 'node:child_process';
import path from 'node:path';
import { expect as baseExpect, type APIRequestContext, type Locator, type Page, type Route } from '@playwright/test';

/** Shared helpers for the E03 specs (profiles, onboarding, pickers). Not a spec file. */

export const expect = baseExpect.configure({ timeout: 20_000 });

export const API = 'http://127.0.0.1:5080';
export const CORS = { 'access-control-allow-origin': '*' };
export const ERROR = 'Something went wrong. Try again.';
export const PENDING = "Your profile is waiting for approval. You'll see jobs once an admin approves it.";

/** Local test numbers without a profile (US-0021). Each spec file that creates a profile owns one number. */
export const N_CLIENT = '+381600000301';
export const N_WORKER = '+381600000302';
export const N_WORKER2 = '+381600000303';

export const ANA = '+381600000201';
export const MARKO = '+381600000101';
export const NIKOLA = '+381600000103';
export const STEFAN = '+381600000104';
export const ADMIN = '+381600000999';

export async function signIn(page: Page, phone: string, landing: RegExp | null = null) {
  await page.goto(`/code?phone=${encodeURIComponent(phone)}`);
  await page.getByRole('textbox', { name: 'Code' }).fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  if (landing) await expect(page).toHaveURL(landing);
}

// ---------------------------------------------------------------- local database (npx supabase db query)

const ROOT = path.resolve(__dirname, '..', '..');

/** Runs SQL against the local dev database through the Supabase CLI and returns the rows. */
export function sql(query: string): Record<string, unknown>[] {
  const out = execSync(`npx supabase db query "${query.replace(/"/g, '')}"`, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const start = out.indexOf('{');
  if (start < 0) return [];
  const parsed = JSON.parse(out.slice(start, out.lastIndexOf('}') + 1)) as { rows?: Record<string, unknown>[] };
  return parsed.rows ?? [];
}

let refIds: { trades: Map<string, number>; areas: Map<string, number> } | undefined;
/** Ids are not stable across dev databases: look a trade or a neighborhood up by name (one query, cached). */
function refLookup() {
  if (!refIds) {
    refIds = {
      trades: new Map(sql('select id, name from app.trades').map((r) => [String(r.name), Number(r.id)])),
      areas: new Map(sql('select id, name from app.areas where parent_id is not null').map((r) => [String(r.name), Number(r.id)])),
    };
  }
  return refIds;
}
export function tradeIdByName(name: string): number {
  const id = refLookup().trades.get(name);
  if (id === undefined) throw new Error(`No trade named ${name}`);
  return id;
}
/** Neighborhood (child area) id by name, e.g. 'Čubura'. */
export function areaIdByName(name: string): number {
  const id = refLookup().areas.get(name);
  if (id === undefined) throw new Error(`No neighborhood named ${name}`);
  return id;
}

/** Deletes the profile (app.users row and its worker rows) of a test number so it is a "new user" again. */
export function deleteProfile(phone: string) {
  // One statement (the CLI rejects several): data-modifying CTEs run on the same snapshot, so the user row goes last by FK order.
  sql(
    `with u as (select id from app.users where phone = '${phone}'), ` +
      `a as (delete from app.worker_areas where worker_id in (select id from u)), ` +
      `t as (delete from app.worker_trades where worker_id in (select id from u)), ` +
      `w as (delete from app.worker_profiles where user_id in (select id from u)) ` +
      `delete from app.users where id in (select id from u)`,
  );
}

export function profileRow(phone: string) {
  return sql(
    `select u.name, u.role, w.bio, (w.approved_at is not null) as approved, ` +
      `(select string_agg(t.name, ',' order by t.id) from app.worker_trades wt join app.trades t on t.id = wt.trade_id where wt.worker_id = u.id) as trades, ` +
      `(select string_agg(wa.area_id::text, ',' order by wa.area_id) from app.worker_areas wa where wa.worker_id = u.id) as areas ` +
      `from app.users u left join app.worker_profiles w on w.user_id = u.id where u.phone = '${phone}'`,
  )[0];
}

export const setApproved = (phone: string, approved: boolean) =>
  sql(`update app.worker_profiles set approved_at = ${approved ? 'now()' : 'null'} where user_id in (select id from app.users where phone = '${phone}')`);

// ---------------------------------------------------------------- reference data

export type Trade = { id: number; name: string };
export type AreaRef = { id: number; name: string; kind: string; parentId?: number };

export async function referenceData(request: APIRequestContext) {
  const trades = (await (await request.get(`${API}/api/trades`)).json()) as Trade[];
  const cities = ((await (await request.get(`${API}/api/areas`)).json()) as AreaRef[]).filter((a) => a.kind.toLowerCase() === 'city');
  const city = cities[0];
  const munis = (await (await request.get(`${API}/api/areas?parentId=${city.id}`)).json()) as AreaRef[];
  const hoods: Record<string, AreaRef[]> = {};
  for (const m of munis) {
    hoods[m.name] = ((await (await request.get(`${API}/api/areas?parentId=${m.id}`)).json()) as AreaRef[]).map((a) => ({ ...a, parentId: m.id }));
  }
  const trade = (name: string) => trades.find((t) => t.name === name)!;
  const hood = (muni: string, name: string) => hoods[muni].find((a) => a.name === name)!;
  return { trades, city, munis, hoods, trade, hood };
}
export type Ref = Awaited<ReturnType<typeof referenceData>>;

/**
 * The shared dev database holds about 120 stray top-level "neighborhood" rows left by backend tests, so
 * GET /api/areas (no parent) is not a clean city list. Keep only real cities so the picker opens as it does in production.
 */
export async function cleanCities(page: Page) {
  await page.route('**/api/areas*', async (route) => {
    if (route.request().method() === 'OPTIONS' || new URL(route.request().url()).searchParams.has('parentId')) return route.fallback();
    try {
      const res = await route.fetch();
      const list = (await res.json()) as AreaRef[];
      await route.fulfill({ response: res, json: list.filter((a) => a.kind.toLowerCase() === 'city') });
    } catch {
      // the page or test ended while the call was in flight
    }
  });
}

// ---------------------------------------------------------------- API mocking

export type MeJson = {
  id: string;
  phone: string;
  role: 'client' | 'worker' | 'admin';
  name: string;
  worker: null | {
    bio: string | null;
    approved: boolean;
    trades: Trade[];
    areas: { id: number; name: string; parentId: number; parentName: string }[];
  };
};

export const problem = (route: Route, status: number, code?: string, errors?: Record<string, string[]>) =>
  route.fulfill({
    status,
    headers: CORS,
    contentType: 'application/problem+json',
    body: JSON.stringify({ status, ...(code ? { code } : {}), ...(errors ? { errors } : {}) }),
  });

const savedMe = new WeakMap<Page, MeJson>();

/**
 * Records every PUT /api/me body; `respond` decides the answer (default: fall through to the real API).
 * After a mocked answer made with fulfillMe, GET /api/me answers the same profile: the app refetches the
 * profile after a save (invalidated, not stale), and the real API does not know the mocked profile.
 */
export async function watchPut(page: Page, respond?: (route: Route, body: Record<string, unknown>, n: number) => Promise<void> | void) {
  const bodies: Record<string, unknown>[] = [];
  await page.route('**/api/me', async (route) => {
    const req = route.request();
    if (req.method() === 'GET' && savedMe.has(page)) return route.fulfill({ status: 200, headers: CORS, json: savedMe.get(page) });
    if (req.method() !== 'PUT') return route.fallback();
    const body = JSON.parse(req.postData() ?? '{}') as Record<string, unknown>;
    bodies.push(body);
    if (respond) return respond(route, body, bodies.length);
    return route.fallback();
  });
  return bodies;
}

export const fulfillMe = (route: Route, me: MeJson) => {
  savedMe.set(route.request().frame().page(), me);
  return route.fulfill({ status: 200, headers: CORS, json: me });
};

/** Real GET /api/me of a signed-in page's user (reads the session token from local storage). */
export async function apiMe(page: Page): Promise<MeJson & { status?: number }> {
  return page.evaluate(async (api) => {
    const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))!;
    const token = JSON.parse(localStorage.getItem(key)!).access_token as string;
    const res = await fetch(`${api}/api/me`, { headers: { authorization: `Bearer ${token}` } });
    return { ...(await res.json()), status: res.status };
  }, API);
}

/** Primes a profile through the real API with the page's session token (faster than clicking through onboarding). */
export async function apiPutMe(page: Page, body: Record<string, unknown>): Promise<number> {
  return page.evaluate(
    async ({ api, body }) => {
      const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))!;
      const token = JSON.parse(localStorage.getItem(key)!).access_token as string;
      const res = await fetch(`${api}/api/me`, {
        method: 'PUT',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      return res.status;
    },
    { api: API, body },
  );
}

/** The greeting on the visible home screen (earlier screens stay mounted but hidden in the navigation stack). */
export const greeting = (page: Page, name?: string) => page.getByText(name ? `Hi ${name}` : /^Hi( |$)/, { exact: !!name }).filter({ visible: true });

/**
 * Checkbox state as a user sees it: the glyph in the box (a tick, a dash for "partly", nothing).
 * aria-checked is not rendered on web (BUG-0050), so tests cannot rely on it.
 */
export type Tick = 'on' | 'mixed' | 'off';
export async function expectTick(box: Locator, want: Tick) {
  await expect
    .poll(async () => {
      const t = ((await box.textContent()) ?? '').trim();
      return t.startsWith('✓') ? 'on' : t.startsWith('–') ? 'mixed' : 'off';
    })
    .toBe(want);
}
