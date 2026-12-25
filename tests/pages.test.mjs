import { expect, it } from 'vitest';
import { COOKIE_NAME, signGateValue } from '../functions/_lib/gate';
import { onRequest } from '../functions/_middleware';

const origin = 'https://www.nuonuoya.cn';
const env = { TURNSTILE_SECRET_KEY: 'fixture', GATE_COOKIE_SECRET: 'test-only' };
const invoke = (path, settings = env, cookie = '') =>
  onRequest({
    request: new Request(new URL(path, origin), { headers: { cookie } }),
    env: settings,
    next: () => new Response('pass'),
  });
it.each([
  ['/article/post/?x=1', '/project/post/?x=1'],
  ['/info/', '/tool/'],
  ['/game/cosmic-roam/?from=notice', '/game/?from=notice'],
  ['/tags/page/3/', '/tags/'],
])('redirects %s before gate', async (from, to) => {
  const res = await invoke(from);
  expect(res.status).toBe(301);
  expect(res.headers.get('location')).toBe(origin + to);
});
it.each(['/gate/', '/__deploy_probe.txt', '/_astro/site.css'])('allows %s', async (path) => {
  expect((await invoke(path)).status).toBe(200);
});
it('keeps the destination and honors configured sessions', async () => {
  const path = '/project/?p=1';
  expect((await invoke(path, {})).status).toBe(200);
  const res = await invoke(path);
  expect(res.status).toBe(302);
  const redirect = new URL(res.headers.get('location'));
  expect(redirect.pathname).toBe('/gate/');
  expect(redirect.searchParams.get('next')).toBe(path);
  const token = await signGateValue(env.GATE_COOKIE_SECRET, Date.now() + 600_000);
  expect((await invoke(path, env, `${COOKIE_NAME}=${token}`)).status).toBe(200);
});
