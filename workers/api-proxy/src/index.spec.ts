import { describe, expect, it, vi } from 'vitest';
import { handleRequest, type Env, type Upstream } from './index';

const ENV: Env = { CTA_BUS_KEY: 'bus-key', CTA_TRAIN_KEY: 'train-key' };
const BUS_V3 = 'https://www.ctabustracker.com/bustime/api/v3/';
const TRAIN = 'https://lapi.transitchicago.com/api/1.0/';

function get(path: string, method = 'GET'): Request {
  return new Request(`https://cta-api-proxy.example${path}`, { method });
}

function upstreamAnswering(body: unknown, status = 200) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return vi.fn<Upstream>(async () => new Response(text, { status }));
}

function calledUrl(upstream: ReturnType<typeof upstreamAnswering>): URL {
  return new URL(upstream.mock.calls[0][0]);
}

describe('bus calls go to Bus Tracker v3', () => {
  it.each([
    ['/busroutes', 'getroutes', {}],
    ['/busroutedirections?route=22', 'getdirections', { rt: '22' }],
    ['/busroutestops?route=22&direction=Northbound', 'getstops', { rt: '22', dir: 'Northbound' }],
    ['/busstoparrivals?stopId=8388', 'getpredictions', { stpid: '8388' }],
    ['/busfollow?vehicleId=4374', 'getpredictions', { vid: '4374', tmres: 's' }]
  ])('%s asks v3 %s', async (path, call, params) => {
    const upstream = upstreamAnswering({ 'bustime-response': { prd: [] } });
    await handleRequest(get(path), ENV, upstream);

    const url = calledUrl(upstream);
    expect(url.href.startsWith(`${BUS_V3}${call}?`)).toBe(true);
    expect(url.searchParams.get('key')).toBe('bus-key');
    expect(url.searchParams.get('format')).toBe('json');
    for (const [name, value] of Object.entries(params)) {
      expect(url.searchParams.get(name)).toBe(value);
    }
  });

  it('answers without the bustime-response wrapper, as node/ did', async () => {
    const directions = [{ id: 'Northbound', name: 'Northbound' }, { id: 'Southbound', name: 'Southbound' }];
    const upstream = upstreamAnswering({ 'bustime-response': { directions } });
    const response = await handleRequest(get('/busroutedirections?route=22'), ENV, upstream);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ directions });
  });

  it("passes Bus Tracker's own errors through", async () => {
    const error = [{ stpid: '8388', msg: 'No arrival times' }];
    const upstream = upstreamAnswering({ 'bustime-response': { error } });
    const response = await handleRequest(get('/busstoparrivals?stopId=8388'), ENV, upstream);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ error });
  });
});

describe('train calls go to Train Tracker 1.0', () => {
  it('asks ttarrivals for up to four stations and returns the body unchanged', async () => {
    const body = '{"ctatt":{"tmst":"2026-12-06T06:30:00","errCd":"0","eta":[]}}';
    const upstream = upstreamAnswering(body);
    const response = await handleRequest(get('/trainstoparrivals?stopId=40570,40790'), ENV, upstream);

    const url = calledUrl(upstream);
    expect(url.href.startsWith(`${TRAIN}ttarrivals.aspx?`)).toBe(true);
    expect(url.searchParams.get('key')).toBe('train-key');
    expect(url.searchParams.get('mapid')).toBe('40570,40790');
    expect(url.searchParams.get('outputType')).toBe('JSON');
    expect(await response.text()).toBe(body);
  });

  it('asks ttfollow for the run', async () => {
    const upstream = upstreamAnswering('{"ctatt":{}}');
    await handleRequest(get('/trainfollow?vehicleId=1225'), ENV, upstream);

    const url = calledUrl(upstream);
    expect(url.href.startsWith(`${TRAIN}ttfollow.aspx?`)).toBe(true);
    expect(url.searchParams.get('runnumber')).toBe('1225');
  });

  it('passes the station data through', async () => {
    const upstream = upstreamAnswering('{"lines":[]}');
    const response = await handleRequest(get('/traindata'), ENV, upstream);

    expect(upstream.mock.calls[0][0]).toBe('https://getcomprehensivectadata-nzqfu6lp7a-uc.a.run.app/');
    expect(await response.text()).toBe('{"lines":[]}');
  });
});

describe('no caching anywhere', () => {
  it('asks CTA with cache: no-store and answers Cache-Control: no-store', async () => {
    const upstream = upstreamAnswering({ 'bustime-response': { prd: [] } });
    const response = await handleRequest(get('/busstoparrivals?stopId=8388'), ENV, upstream);

    expect(upstream.mock.calls[0][1]).toEqual({ cache: 'no-store' });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('marks errors no-store too', async () => {
    const response = await handleRequest(get('/busstoparrivals?stopId=abc'), ENV, upstreamAnswering({}));
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('failures', () => {
  it('answers 503 like node/ when CTA cannot be reached', async () => {
    const upstream = vi.fn<Upstream>(async () => { throw new Error('network'); });
    const response = await handleRequest(get('/busroutes'), ENV, upstream);

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'Unable to reach CTA services.' });
  });

  it('answers 503 when CTA answers with an HTTP error', async () => {
    const response = await handleRequest(get('/trainfollow?vehicleId=1225'), ENV, upstreamAnswering('oops', 500));
    expect(response.status).toBe(503);
  });

  it.each([
    '/busroutedirections',
    '/busroutestops?route=22',
    '/busroutestops?route=22&direction=North%26bound',
    '/busstoparrivals?stopId=12a',
    '/busfollow?vehicleId=',
    '/trainstoparrivals?stopId=1,2,3,4,5',
    '/trainfollow?vehicleId=12%2034'
  ])('rejects %s without calling CTA', async (path) => {
    const upstream = upstreamAnswering({});
    const response = await handleRequest(get(path), ENV, upstream);

    expect(response.status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('returns 404 for other paths and 405 for other methods', async () => {
    const upstream = upstreamAnswering({});
    expect((await handleRequest(get('/savefavorites'), ENV, upstream)).status).toBe(404);
    expect((await handleRequest(get('/busroutes', 'POST'), ENV, upstream)).status).toBe(405);
    expect((await handleRequest(get('/busroutes', 'OPTIONS'), ENV, upstream)).status).toBe(204);
    expect(upstream).not.toHaveBeenCalled();
  });
});
