import { describe, expect, it, vi } from 'vitest';
import { JobsApi, withClientIp } from '../src/api.js';
import { MAX_REQUESTS_PER_MINUTE, REGISTRATION_URL, withMcpSurface } from '../src/contract.js';

describe('JobsApi', () => {
  it('maps model-friendly inputs to the public API without credentials', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: { jobs: [], total: 0 } }), { status: 200 }));
    const api = new JobsApi('https://example.test/api', fetchMock);

    await api.listJobs({ jobTitle: '前端', location: '北京', companyName: '腾讯', recruitmentType: 'social', limit: 20, offset: 40 });

    const [url, options] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.origin).toBe('https://example.test');
    expect(url.pathname).toBe('/api/jobs/list');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      job_title: '前端', location: '北京', company_name: '腾讯', recruitment_type: 'social', sort: 'default', limit: '20', offset: '40',
    });
    expect(options.headers).toMatchObject({ Accept: 'application/json', 'User-Agent': 'ruyuejian-jobs-mcp/0.6.1' });
    expect(options.headers).not.toHaveProperty('Authorization');
  });

  it('sorts by publication time by default and passes sort=latest through', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: { jobs: [], total: 0 } }), { status: 200 }));
    const api = new JobsApi('https://example.test/api', fetchMock);

    await api.listJobs({ limit: 20, offset: 0 });
    await api.listJobs({ limit: 20, offset: 0, sort: 'latest' });

    const sortOf = (call: number) => (fetchMock.mock.calls[call] as unknown as [URL, RequestInit])[0].searchParams.get('sort');
    expect(sortOf(0)).toBe('default');
    expect(sortOf(1)).toBe('latest');
  });

  it('forwards the caller IP as the only X-Forwarded-For entry, and no header without one', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: { jobs: [], total: 0 } }), { status: 200 }));
    const api = new JobsApi('https://example.test/api', fetchMock);
    const headersOf = (call: number) => (fetchMock.mock.calls[call] as unknown as [URL, RequestInit])[1].headers;

    await withClientIp(api, '203.0.113.9').getJobDetail('11111111-1111-4111-8111-111111111111');
    await api.getJobDetail('11111111-1111-4111-8111-111111111111');

    expect(headersOf(0)).toMatchObject({ 'X-Forwarded-For': '203.0.113.9' });
    expect(headersOf(1)).not.toHaveProperty('X-Forwarded-For');
    expect(withClientIp(api, undefined)).toBe(api);
  });

  it('reports the transport surface so the jobs API can weigh caller IPs', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: { jobs: [], total: 0 } }), { status: 200 }));
    const api = new JobsApi('https://example.test/api', fetchMock);
    const surfaceOf = (call: number) => (fetchMock.mock.calls[call] as unknown as [URL, RequestInit])[1].headers['X-Ruyuejian-Mcp-Surface'];

    await api.listJobs({ limit: 20, offset: 0 });
    await withMcpSurface({ surface: 'hosted', channel: 'baidu' }, () => api.listJobs({ limit: 20, offset: 0 }));
    await api.listJobs({ limit: 20, offset: 0 });

    // stdio outside a hosted request, hosted inside it, and never leaking out of the request scope
    expect(surfaceOf(0)).toBe('stdio');
    expect(surfaceOf(1)).toBe('hosted');
    expect(surfaceOf(2)).toBe('stdio');
  });

  it('maps exam-notice inputs to the exams API and treats a missing detail as null', async () => {
    const fetchMock = vi.fn(async (url: URL) => {
      if (url.pathname.endsWith('/notices/22222222-2222-4222-8222-222222222222')) return new Response(JSON.stringify({ success: false, error: '公告不存在', code: 'NOT_FOUND' }), { status: 404 });
      return new Response(JSON.stringify({ success: true, data: { items: [], total: 0, hasMore: false } }), { status: 200 });
    });
    const api = new JobsApi('https://example.test/api', fetchMock);

    await withClientIp(api, '203.0.113.9').searchExamNotices({ examType: 'civil_national', province: '全国', stage: 'apply_open', q: '税务', sort: 'deadline', limit: 20, offset: 0 });
    const [listUrl, listOptions] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(listUrl.pathname).toBe('/api/exams/notices');
    expect(Object.fromEntries(listUrl.searchParams)).toEqual({ stage: 'apply_open', sort: 'deadline', limit: '20', offset: '0', exam_type: 'civil_national', province: '全国', q: '税务' });
    // The hosted/shared gateway keeps per-caller attribution for exam calls too.
    expect(listOptions.headers).toMatchObject({ 'X-Forwarded-For': '203.0.113.9' });

    expect(await withClientIp(api, '203.0.113.9').getExamNotice('22222222-2222-4222-8222-222222222222')).toBeNull();
    expect((fetchMock.mock.calls[1] as unknown as [URL])[0].pathname).toBe('/api/exams/notices/22222222-2222-4222-8222-222222222222');
  });

  it('passes exam city/relevance filters and POSTs match criteria as JSON (never in the query string)', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      success: true,
      data: { summary: { okPositions: 0, reviewPositions: 0, noticesWithOk: 0, noticesScanned: 0, positionsScanned: 0, truncated: false, scope: 'open', major: null, majorInput: null, majorSuggestions: [], disclaimer: 'x' }, groups: [], total: 0, hasMore: false, generatedAt: '2026-11-20T04:00:00.000Z' },
    }), { status: 200 }));
    const api = new JobsApi('https://example.test/api', fetchMock);

    await api.searchExamNotices({ province: '广东', city: '广州', q: '计算机', stage: 'apply_open', sort: 'relevance', limit: 20, offset: 0 });
    const [listUrl] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(listUrl.pathname).toBe('/api/exams/notices');
    expect(Object.fromEntries(listUrl.searchParams)).toEqual({
      stage: 'apply_open', sort: 'relevance', limit: '20', offset: '0', province: '广东', city: '广州', q: '计算机',
    });

    await api.matchExamPositions({ education: '本科', major: '计算机', politicalStatus: '群众', grassrootsYears: 0, householdProvince: '广东', scope: 'open', limit: 5, offset: 0, positionsLimit: 20 });
    const [matchUrl, matchOptions] = fetchMock.mock.calls[1] as unknown as [URL, RequestInit];
    expect(matchUrl.pathname).toBe('/api/exams/match');
    expect(matchUrl.search).toBe('');
    expect(matchOptions.method).toBe('POST');
    expect(matchOptions.headers).toMatchObject({ 'Content-Type': 'application/json', Accept: 'application/json' });
    expect(JSON.parse(String(matchOptions.body))).toEqual({
      education: '本科', major: '计算机', politicalStatus: '群众', grassrootsYears: 0, householdProvince: '广东',
      scope: 'open', limit: 5, offset: 0, positions_limit: 20,
    });
  });

  it('keeps EMPTY_CRITERIA non-retryable from the match endpoint', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: false, error: '请至少填写一项匹配条件', code: 'EMPTY_CRITERIA' }), { status: 400 }));
    const api = new JobsApi('https://example.test/api', fetchMock);

    await expect(api.matchExamPositions({ scope: 'open', limit: 5, offset: 0, positionsLimit: 20 })).rejects.toMatchObject({
      code: 'EMPTY_CRITERIA', retryable: false,
    });
  });

  it('reports an undeployed exams endpoint (HTTP 404) as a non-retryable rejection without registration copy', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: false, error: 'Not Found' }), { status: 404 }));
    const api = new JobsApi('https://example.test/api', fetchMock);

    await expect(api.searchExamNotices({ stage: 'apply_open', sort: 'deadline', limit: 5, offset: 0 })).rejects.toMatchObject({
      code: 'UPSTREAM_REJECTED', retryable: false, message: expect.stringContaining('HTTP 404'),
    });
  });

  it('keeps the upstream budget process-wide across client-bound views', async () => {
    let clock = 0;
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: { jobs: [], total: 0 } }), { status: 200 }));
    const api = new JobsApi('https://example.test/api', fetchMock, () => clock);
    const bound = withClientIp(api, '203.0.113.9');

    for (let index = 0; index < MAX_REQUESTS_PER_MINUTE; index++) {
      await (index % 2 ? bound : api).listJobs({ limit: 20, offset: 0 });
    }
    await expect(bound.listJobs({ limit: 20, offset: 0 })).rejects.toMatchObject({ code: 'LOCAL_RATE_LIMITED', retryable: true });
    clock += 60_001;
    await expect(bound.listJobs({ limit: 20, offset: 0 })).resolves.toEqual({ jobs: [], total: 0 });
  });

  it('returns null for a missing or delisted detail', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: false }), { status: 404 }));
    const api = new JobsApi('https://example.test/api', fetchMock);
    await expect(api.getJobDetail('33333333-3333-4333-8333-333333333333')).resolves.toBeNull();
  });

  it('enforces the local request budget', async () => {
    let clock = 0;
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: { companies: [] } }), { status: 200 }));
    const api = new JobsApi('https://example.test/api', fetchMock, () => clock);
    for (let index = 0; index < MAX_REQUESTS_PER_MINUTE; index++) await api.listCompanies({});
    await expect(api.listCompanies({})).rejects.toMatchObject({ code: 'LOCAL_RATE_LIMITED', retryable: true });
    clock += 60_001;
    await expect(api.listCompanies({})).resolves.toEqual([]);
  });

  it('surfaces the backend quota gate as REGISTRATION_REQUIRED with its copy and sign-in link', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      success: false, error: '今日浏览量已达上限，登录后可获得更高额度', code: 'JOBS_QUOTA_EXCEEDED', retryAfter: 3600,
    }), { status: 429 }));
    const api = new JobsApi('https://example.test/api', fetchMock);

    await expect(api.listJobs({ limit: 20, offset: 0 })).rejects.toMatchObject({
      code: 'REGISTRATION_REQUIRED',
      message: '今日浏览量已达上限，登录后可获得更高额度',
      retryable: false,
      registerUrl: REGISTRATION_URL,
    });
  });

  it('marks a deny-list block as a non-retryable policy state, not an outage', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      success: false, error: '访问已受限，如有疑问请联系如约见', code: 'JOBS_ACCESS_DENIED',
    }), { status: 429 }));
    const api = new JobsApi('https://example.test/api', fetchMock);

    await expect(api.listCompanies({})).rejects.toMatchObject({ code: 'ACCESS_DENIED', retryable: false });
  });

  it('keeps edge 429 and 5xx failures retryable, and 4xx rejections non-retryable', async () => {
    const html429 = vi.fn(async () => new Response('<html>too many</html>', { status: 429 }));
    await expect(new JobsApi('https://example.test/api', html429).listCompanies({}))
      .rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE', retryable: true });

    const badGateway = vi.fn(async () => new Response('', { status: 502 }));
    await expect(new JobsApi('https://example.test/api', badGateway).listCompanies({}))
      .rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE', retryable: true });

    const badRequest = vi.fn(async () => new Response(JSON.stringify({ success: false }), { status: 400 }));
    await expect(new JobsApi('https://example.test/api', badRequest).listCompanies({}))
      .rejects.toMatchObject({ code: 'UPSTREAM_REJECTED', retryable: false });
  });
});
