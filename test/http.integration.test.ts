import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { JobsGateway } from '../src/api.js';
import { createJobsHttpServer, type HttpServerOptions } from '../src/http.js';
import { makeExamNotice, makeExamNoticeDetail, makeGateway, makeJob } from './fixtures.js';

const cleanups: Array<() => Promise<void>> = [];

async function startServer(options: HttpServerOptions = {}) {
  const server = createJobsHttpServer({ host: '127.0.0.1', port: 0, ...options });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const base = `http://127.0.0.1:${port}`;
  cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return { server, base };
}

function initializeBody(id = 1) {
  return JSON.stringify({
    jsonrpc: '2.0', id, method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'raw-test', version: '1.0.0' } },
  });
}

const postHeaders = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };

afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

describe('Streamable HTTP transport', () => {
  it('serves the same tool surface as stdio over a real MCP client', async () => {
    const gateway = makeGateway({ listJobs: vi.fn(async () => ({ jobs: [makeJob()], total: 1 })) });
    const { base } = await startServer({ gateway });
    const client = new Client({ name: 'http-eval', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`));
    cleanups.push(async () => { await client.close(); });
    await client.connect(transport);

    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name)).toEqual(['search_jobs', 'get_job_detail', 'list_companies', 'get_campus_timeline', 'search_exam_notices', 'get_exam_notice', 'match_exam_positions']);

    const result = await client.callTool({ name: 'search_jobs', arguments: { query: 'AI 产品经理', city: '北京', limit: 20, offset: 0 } });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      contractVersion: '2.5.0', status: 'ok',
      data: { jobs: [{
        id: '11111111-1111-4111-8111-111111111111',
        source: { officialUrl: 'https://careers.example.com/jobs/123' },
        siteUrl: 'https://www.ruyuejian.com/job/11111111-1111-4111-8111-111111111111?utm_source=mcp_hosted',
      }] },
    });
  });

  it('serves exam-notice tools over HTTP with hosted attribution on the exam link', async () => {
    const gateway = makeGateway({
      searchExamNotices: vi.fn(async () => ({ items: [makeExamNotice()], total: 1, hasMore: false })),
      getExamNotice: vi.fn(async () => makeExamNoticeDetail()),
    });
    const { base } = await startServer({ gateway });
    const client = new Client({ name: 'http-eval', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`));
    cleanups.push(async () => { await client.close(); });
    await client.connect(transport);

    const search = await client.callTool({ name: 'search_exam_notices', arguments: { examType: 'civil_provincial', limit: 3 } });
    expect(search.isError).not.toBe(true);
    expect(search.structuredContent).toMatchObject({
      contractVersion: '2.5.0', status: 'ok',
      meta: { dataSource: 'official_government_notices', brand: { examsUrl: 'https://www.ruyuejian.com/exams?utm_source=mcp_hosted' } },
      data: { notices: [{ siteUrl: 'https://www.ruyuejian.com/exams/22222222-2222-4222-8222-222222222222?utm_source=mcp_hosted' }] },
    });
    expect((gateway.searchExamNotices as unknown as { mock: { calls: unknown[][] } }).mock.calls[0][0]).toMatchObject({ examType: 'civil_provincial', stage: 'apply_open', sort: 'deadline', limit: 3 });
  });

  it('answers healthz and rejects unknown paths', async () => {
    const { base } = await startServer({ gateway: makeGateway() });
    const health = await fetch(`${base}/healthz`);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ status: 'ok', transport: 'streamable-http' });
    const missing = await fetch(`${base}/nope`);
    expect(missing.status).toBe(404);
  });

  it('requires a bearer token when one is configured', async () => {
    const { base } = await startServer({ gateway: makeGateway(), token: 'secret-token' });
    const anonymous = await fetch(`${base}/mcp`, { method: 'POST', headers: postHeaders, body: initializeBody() });
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get('www-authenticate')).toBe('Bearer');

    const wrong = await fetch(`${base}/mcp`, { method: 'POST', headers: { ...postHeaders, Authorization: 'Bearer nope' }, body: initializeBody() });
    expect(wrong.status).toBe(401);

    const authorized = await fetch(`${base}/mcp`, { method: 'POST', headers: { ...postHeaders, Authorization: 'Bearer secret-token' }, body: initializeBody() });
    expect(authorized.status).not.toBe(401);
  });

  it('enforces a per-IP rate limit with Retry-After', async () => {
    const { base } = await startServer({ gateway: makeGateway(), rateLimitPerMinute: 2 });
    const first = await fetch(`${base}/mcp`, { method: 'POST', headers: postHeaders, body: initializeBody(1) });
    const second = await fetch(`${base}/mcp`, { method: 'POST', headers: postHeaders, body: initializeBody(2) });
    const third = await fetch(`${base}/mcp`, { method: 'POST', headers: postHeaders, body: initializeBody(3) });
    expect(first.status).not.toBe(429);
    expect(second.status).not.toBe(429);
    expect(third.status).toBe(429);
    expect(Number(third.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await third.json()).toMatchObject({ error: 'rate_limited' });
  });

  it('keys the limiter on proxy-written X-Real-IP and ignores the spoofable XFF left side', async () => {
    const { base } = await startServer({ gateway: makeGateway(), rateLimitPerMinute: 2, trustProxy: true });
    const spoofed = (left: string) => ({
      ...postHeaders, 'X-Forwarded-For': `${left}, 10.0.0.1`, 'X-Real-IP': '203.0.113.9',
    });
    const first = await fetch(`${base}/mcp`, { method: 'POST', headers: spoofed('198.51.100.1'), body: initializeBody(1) });
    const second = await fetch(`${base}/mcp`, { method: 'POST', headers: spoofed('198.51.100.2'), body: initializeBody(2) });
    const third = await fetch(`${base}/mcp`, { method: 'POST', headers: spoofed('198.51.100.3'), body: initializeBody(3) });
    expect(first.status).not.toBe(429);
    expect(second.status).not.toBe(429);
    expect(third.status).toBe(429);

    const otherClient = await fetch(`${base}/mcp`, {
      method: 'POST', headers: { ...postHeaders, 'X-Real-IP': '203.0.113.10' }, body: initializeBody(4),
    });
    expect(otherClient.status).not.toBe(429);
  });

  it('falls back to the right-most X-Forwarded-For entry, never the client-controlled left', async () => {
    const { base } = await startServer({ gateway: makeGateway(), rateLimitPerMinute: 2, trustProxy: true });
    const viaProxy = (left: string) => ({ ...postHeaders, 'X-Forwarded-For': `${left}, 203.0.113.9` });
    const first = await fetch(`${base}/mcp`, { method: 'POST', headers: viaProxy('198.51.100.1'), body: initializeBody(1) });
    const second = await fetch(`${base}/mcp`, { method: 'POST', headers: viaProxy('198.51.100.2'), body: initializeBody(2) });
    const third = await fetch(`${base}/mcp`, { method: 'POST', headers: viaProxy('198.51.100.3'), body: initializeBody(3) });
    expect(first.status).not.toBe(429);
    expect(second.status).not.toBe(429);
    expect(third.status).toBe(429);
  });

  it('relays the proxy-verified client IP upstream, never the client-supplied XFF chain', async () => {
    const listJobs = vi.fn<JobsGateway['listJobs']>(async () => ({ jobs: [makeJob()], total: 1 }));
    const searchFrom = async (trustProxy: boolean, headers: Record<string, string>) => {
      const { base } = await startServer({ gateway: makeGateway({ listJobs }), trustProxy });
      const client = new Client({ name: 'http-eval', version: '1.0.0' });
      const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers } });
      cleanups.push(async () => { await client.close(); });
      await client.connect(transport);
      await client.callTool({ name: 'search_jobs', arguments: { query: 'AI 产品经理', limit: 20, offset: 0 } });
    };
    const relayed = (call: number) => listJobs.mock.calls[call]?.[1];

    await searchFrom(true, { 'X-Real-IP': '203.0.113.9', 'X-Forwarded-For': '6.6.6.6, 10.0.0.1' });
    expect(relayed(0)).toEqual({ clientIp: '203.0.113.9' });

    await searchFrom(true, { 'X-Forwarded-For': '6.6.6.6, 203.0.113.10' });
    expect(relayed(1)).toEqual({ clientIp: '203.0.113.10' });

    await searchFrom(true, { 'X-Real-IP': 'not-an-ip', 'X-Forwarded-For': '6.6.6.6, 10.0.0.1' });
    expect(relayed(2)).toBeUndefined();

    await searchFrom(false, { 'X-Real-IP': '203.0.113.9', 'X-Forwarded-For': '6.6.6.6, 10.0.0.1' });
    expect(relayed(3)).toBeUndefined();
  });

  it('blocks obvious scraper User-Agents', async () => {
    const { base } = await startServer({ gateway: makeGateway() });
    const bot = await fetch(`${base}/mcp`, { method: 'POST', headers: { ...postHeaders, 'User-Agent': 'Scrapy/2.11 (+https://scrapy.org)' }, body: initializeBody() });
    expect(bot.status).toBe(403);
  });
});
describe('authorized channels', () => {
  const SECRET = 'c'.repeat(40);
  const channelMap = new Map([['baidu', SECRET]]);
  const channelHeaders = { 'X-Ruyuejian-Channel': 'baidu', 'X-Ruyuejian-Channel-Key': SECRET };

  it('gives a signed channel its own edge budget instead of the per-IP one', async () => {
    const { base } = await startServer({
      gateway: makeGateway(), rateLimitPerMinute: 1, channelRateLimitPerMinute: 2, channels: channelMap,
    });
    const first = await fetch(`${base}/mcp`, { method: 'POST', headers: { ...postHeaders, ...channelHeaders }, body: initializeBody(1) });
    const second = await fetch(`${base}/mcp`, { method: 'POST', headers: { ...postHeaders, ...channelHeaders }, body: initializeBody(2) });
    const third = await fetch(`${base}/mcp`, { method: 'POST', headers: { ...postHeaders, ...channelHeaders }, body: initializeBody(3) });
    expect(first.status).not.toBe(429);
    expect(second.status).not.toBe(429);
    expect(third.status).toBe(429);
    expect(await third.json()).toMatchObject({ error: 'rate_limited', message: expect.stringContaining('Channel') });
  });

  it('a signed channel is not blocked by the scraper UA rule; a forged one still is', async () => {
    const { base } = await startServer({ gateway: makeGateway(), channels: channelMap });
    const signed = await fetch(`${base}/mcp`, {
      method: 'POST', headers: { ...postHeaders, ...channelHeaders, 'User-Agent': 'BaiduSpider/1.0' }, body: initializeBody(1),
    });
    expect(signed.status).not.toBe(403);
    const forged = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { ...postHeaders, 'X-Ruyuejian-Channel': 'baidu', 'X-Ruyuejian-Channel-Key': 'x'.repeat(40), 'User-Agent': 'BaiduSpider/1.0' },
      body: initializeBody(2),
    });
    expect(forged.status).toBe(403);
  });

  it('tags siteUrl with mcp_baidu and forwards the credential upstream (query single-pair form)', async () => {
    const listJobs = vi.fn<JobsGateway['listJobs']>(async () => ({ jobs: [makeJob()], total: 1 }));
    const { base } = await startServer({ gateway: makeGateway({ listJobs }), channels: channelMap, trustProxy: true });
    const client = new Client({ name: 'channel-eval', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(
      new URL(`${base}/mcp?ch=baidu.${SECRET}`),
      { requestInit: { headers: { 'X-Real-IP': '203.0.113.9' } } },
    );
    cleanups.push(async () => { await client.close(); });
    await client.connect(transport);
    const result = await client.callTool({ name: 'search_jobs', arguments: { query: 'AI 产品经理', limit: 20, offset: 0 } });
    const job = (result.structuredContent as any).data.jobs[0];
    expect(job.siteUrl).toContain('utm_source=mcp_baidu');
    expect(listJobs.mock.calls[0]?.[1]).toMatchObject({
      clientIp: '203.0.113.9',
      channel: { name: 'baidu', secret: SECRET },
    });
  });

  it('ordinary hosted callers keep utm_source=mcp_hosted', async () => {
    const { base } = await startServer({
      gateway: makeGateway({ listJobs: vi.fn(async () => ({ jobs: [makeJob()], total: 1 })) }),
      channels: channelMap,
    });
    const client = new Client({ name: 'http-eval', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`));
    cleanups.push(async () => { await client.close(); });
    await client.connect(transport);
    const result = await client.callTool({ name: 'search_jobs', arguments: { query: 'AI 产品经理', limit: 20, offset: 0 } });
    const job = (result.structuredContent as any).data.jobs[0];
    expect(job.siteUrl).toContain('utm_source=mcp_hosted');
  });
});
