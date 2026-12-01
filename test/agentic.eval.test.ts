import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api.js';
import { BASE_AGENT_INSTRUCTIONS, CONTRACT_VERSION } from '../src/contract.js';
import { executeTool, getCampusTimeline, getJobDetail, listCompanies, searchJobs } from '../src/tools.js';
import { makeGateway, makeJob, NOW, now } from './fixtures.js';

const baseInput = { limit: 20, offset: 0 };
const JOB_ID = '11111111-1111-4111-8111-111111111111';
const jobSite = (id: string) => `https://www.ruyuejian.com/job/${id}`;

describe('agentic job-data eval', () => {
  it('returns only recent jobs with official timestamps and a citable URL', async () => {
    const recent = makeJob();
    const old = makeJob({
      id: '22222222-2222-4222-8222-222222222222',
      title: '旧岗位',
      source_url: 'https://careers.example.com/jobs/old',
      posted_at: '2026-11-01T04:00:00.000Z',
      source_posted_at: '2026-11-01T04:00:00.000Z',
    });
    const gateway = makeGateway({ listJobs: vi.fn(async () => ({ jobs: [recent, old], total: 2 })) });

    const result = await searchJobs({ ...baseInput, query: 'AI 产品经理', city: '北京', postedWithinDays: 3 }, gateway, now);

    expect(result.contractVersion).toBe(CONTRACT_VERSION);
    expect(result.contractVersion).toBe('1.1.0');
    expect(result.status).toBe('ok');
    expect(result.data?.jobs).toHaveLength(1);
    expect(result.data?.jobs[0].source.officialUrl).toBe('https://careers.example.com/jobs/123');
    expect(result.data?.jobs[0].source.publishedAt).toBe('2026-11-19T02:00:00.000Z');
    expect(result.data?.dateFilter?.coverage).toBe('complete');
    expect(gateway.listJobs).toHaveBeenCalledWith(expect.objectContaining({
      jobTitle: 'AI 产品经理', location: '北京', limit: 100, offset: 0,
    }));
  });

  it('exposes contract 1.1.0 with a siteUrl on every job whose id is a canonical UUID', async () => {
    const ids = [JOB_ID, '22222222-2222-4222-8222-222222222222'];
    const gateway = makeGateway({ listJobs: vi.fn(async () => ({ jobs: ids.map((id) => makeJob({ id })), total: ids.length })) });

    const result = await searchJobs(baseInput, gateway, now);

    expect(result.contractVersion).toBe('1.1.0');
    expect(result.status).toBe('ok');
    expect(result.data?.jobs.map((job) => job.siteUrl)).toEqual(ids.map(jobSite));
    expect(result.data?.jobs[0]).toMatchObject({ id: JOB_ID, siteUrl: jobSite(JOB_ID) });
  });

  it('never invents a siteUrl: a missing or non-canonical id omits the field instead of guessing a path', async () => {
    const badIds = [
      `${JOB_ID}?ref=1`, // query injection
      `${JOB_ID}/../../admin`, // path traversal
      '../admin',
      'not a uuid',
      'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', // upper-case hex is not the canonical form
      '',
    ];
    const jobs = badIds.map((id, index) => makeJob({ id, title: `岗位${index}` }));
    jobs.push(makeJob({ id: undefined as unknown as string, title: '无 id' }));
    const gateway = makeGateway({ listJobs: vi.fn(async () => ({ jobs, total: jobs.length })) });

    const result = await searchJobs(baseInput, gateway, now);

    expect(result.status).toBe('ok');
    expect(result.data?.jobs).toHaveLength(badIds.length + 1);
    for (const job of result.data?.jobs ?? []) {
      expect(job).not.toHaveProperty('siteUrl');
      expect(JSON.stringify(job)).not.toContain('ruyuejian.com/job');
    }
    // The rest of the record is untouched: only siteUrl is withheld.
    expect(result.data?.jobs[0].id).toBe(`${JOB_ID}?ref=1`);
    expect(result.data?.jobs[0].source.officialUrl).toBe('https://careers.example.com/jobs/123');
  });

  it('carries the same siteUrl on job detail next to the official source', async () => {
    const gateway = makeGateway({ getJobDetail: vi.fn(async () => makeJob({ description: '岗位描述', salaryMin: 20, salaryMax: 40 })) });

    const result = await getJobDetail({ id: JOB_ID }, gateway, now);

    expect(result.contractVersion).toBe('1.1.0');
    expect(result.status).toBe('ok');
    expect(result.data?.job).toMatchObject({
      id: JOB_ID,
      siteUrl: jobSite(JOB_ID),
      source: { officialUrl: 'https://careers.example.com/jobs/123' },
    });
    expect(result.agentInstructions.join(' ')).toContain('siteUrl');
  });

  it('does not attach a siteUrl to a delisted job (data.job is null)', async () => {
    const result = await getJobDetail({ id: '33333333-3333-4333-8333-333333333333' }, makeGateway(), now);
    expect(result.status).toBe('no_results');
    expect(result.data).toEqual({ job: null });
    expect(JSON.stringify(result.data)).not.toContain('siteUrl');
  });

  it('marks a truncated recent-jobs scan as partial instead of claiming exhaustive coverage', async () => {
    const jobs = Array.from({ length: 100 }, (_, index) => makeJob({
      id: `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`,
    }));
    const gateway = makeGateway({ listJobs: vi.fn(async () => ({ jobs, total: 150 })) });

    const result = await searchJobs({ ...baseInput, postedWithinDays: 3 }, gateway, now);

    expect(result.data?.dateFilter?.coverage).toBe('partial');
    expect(result.data?.upstreamTotal).toBe(150);
    expect(result.data?.matchedInScannedSet).toBe(100);
    expect(result.agentInstructions.join(' ')).toContain('never describe these results as exhaustive');
  });

  it('returns structured NO_RESULTS and forbids fabricated alternatives', async () => {
    const result = await searchJobs({ ...baseInput, query: '不存在的产品岗位', city: '北京' }, makeGateway(), now);

    expect(result.status).toBe('no_results');
    expect(result.reason?.code).toBe('NO_MATCHING_JOBS');
    expect(result.data?.jobs).toEqual([]);
    expect(result.agentInstructions.join(' ')).toContain('Do not fabricate alternatives');
  });

  it('never turns a missing or unsafe source into an invented citation', async () => {
    const gateway = makeGateway({
      listJobs: vi.fn(async () => ({ jobs: [makeJob({ source_url: 'javascript:alert(1)' })], total: 1 })),
    });

    const result = await searchJobs(baseInput, gateway, now);

    expect(result.data?.jobs[0].source.officialUrl).toBeNull();
    expect(result.agentInstructions.join(' ')).toContain('official URL is unavailable');
  });

  it('distinguishes a delisted job from an upstream failure', async () => {
    const missing = await getJobDetail({ id: '33333333-3333-4333-8333-333333333333' }, makeGateway(), now);
    expect(missing.status).toBe('no_results');
    expect(missing.reason?.code).toBe('JOB_NOT_FOUND_OR_DELISTED');

    const failed = await executeTool(
      () => { throw new ApiError('UPSTREAM_UNAVAILABLE', 'Jobs API returned HTTP 503.', true); },
      now,
    );
    expect(failed.status).toBe('error');
    expect(failed.error).toEqual({ code: 'UPSTREAM_UNAVAILABLE', message: 'Jobs API returned HTTP 503.', retryable: true });
    expect(failed.data).toBeNull();
    expect(failed.agentInstructions.join(' ')).toContain('Do not substitute remembered or fabricated job data');
  });

  it('keeps company counts separate from actual job postings', async () => {
    const gateway = makeGateway({
      listCompanies: vi.fn(async () => [{ company: '示例科技', slug: 'example-tech', company_type: '民营', job_count: 8, locations: ['北京'] }]),
    });

    const result = await listCompanies({ limit: 50 }, gateway, now);

    expect(result.data?.companies[0].activeJobCount).toBe(8);
    expect(result.data).not.toHaveProperty('jobs');
    expect(result.agentInstructions.join(' ')).toContain('never infer postings from activeJobCount');
  });

  it('adds a company siteUrl only for a well-formed slug and omits it otherwise', async () => {
    const gateway = makeGateway({
      listCompanies: vi.fn(async () => [
        { company: '示例科技', slug: 'example-tech', company_type: '民营', job_count: 8, locations: ['北京'] },
        { company: '数字开头', slug: '123-company', company_type: null, job_count: 1, locations: ['深圳'] },
        { company: '单个字符', slug: 'a', company_type: null, job_count: 1, locations: ['杭州'] },
        { company: '无 slug', slug: null, company_type: null, job_count: 1, locations: ['上海'] },
        { company: '空 slug', slug: '', company_type: null, job_count: 1, locations: ['上海'] },
        { company: '大写 slug', slug: 'Example-Tech', company_type: null, job_count: 1, locations: ['上海'] },
        { company: '连字符开头', slug: '-example', company_type: null, job_count: 1, locations: ['上海'] },
        { company: '带路径的 slug', slug: 'example/tech', company_type: null, job_count: 1, locations: ['上海'] },
        { company: '带后缀的 slug', slug: 'example-tech?x=1', company_type: null, job_count: 1, locations: ['上海'] },
        { company: '下划线 slug', slug: 'example_tech', company_type: null, job_count: 1, locations: ['上海'] },
      ]),
    });

    const result = await listCompanies({ limit: 50 }, gateway, now);

    expect(result.contractVersion).toBe('1.1.0');
    expect(result.status).toBe('ok');
    const companies = result.data?.companies ?? [];
    expect(companies).toHaveLength(10);
    expect(companies[0].siteUrl).toBe('https://www.ruyuejian.com/company/example-tech');
    expect(companies[1].siteUrl).toBe('https://www.ruyuejian.com/company/123-company');
    expect(companies[2].siteUrl).toBe('https://www.ruyuejian.com/company/a');
    for (const company of companies.slice(3)) {
      expect(company).not.toHaveProperty('siteUrl');
      expect(JSON.stringify(company)).not.toContain('ruyuejian.com/company');
    }
    // The raw slug is passed through unchanged; only the derived link is gated.
    expect(companies[7].slug).toBe('example/tech');
    expect(companies[3].slug).toBeNull();
  });

  it('places the siteUrl instruction right after the officialUrl citation rule in every envelope', async () => {
    const base = [...BASE_AGENT_INSTRUCTIONS];
    const citeIndex = base.findIndex((line) => line.startsWith('Cite source.officialUrl'));
    const siteIndex = base.findIndex((line) => line.includes('siteUrl'));
    expect(citeIndex).toBe(1);
    expect(siteIndex).toBe(citeIndex + 1);
    expect(base[siteIndex]).toContain('next to the official URL');
    expect(base[siteIndex]).toContain('officialUrl remains the primary source');

    // Every tool envelope (success, empty, and error) starts with the same base instructions.
    const gateway = makeGateway({ listJobs: vi.fn(async () => ({ jobs: [makeJob()], total: 1 })) });
    const envelopes = [
      await searchJobs(baseInput, gateway, now),
      await searchJobs(baseInput, makeGateway(), now),
      await getJobDetail({ id: JOB_ID }, gateway, now),
      await listCompanies({ limit: 50 }, gateway, now),
      await getCampusTimeline(gateway, now),
      await executeTool(() => { throw new ApiError('UPSTREAM_UNAVAILABLE', 'Jobs API returned HTTP 503.', true); }, now),
    ];
    for (const envelope of envelopes) {
      expect(envelope.contractVersion).toBe('1.1.0');
      expect(envelope.agentInstructions.slice(0, base.length)).toEqual(base);
      expect(envelope.agentInstructions.join(' ')).toContain('Show the Ruyuejian page link (siteUrl)');
    }
  });

  it('preserves campus-date confidence and rejects non-HTTP source links', async () => {
    const gateway = makeGateway({
      getCampusTimeline: vi.fn(async () => ({
        asOf: '2026-11-20', year: 2027,
        totals: { timelineCompanies: 1, campusJobsActive: 4, campusJobsNew7d: 2 },
        timeline: [{
          company: '示例科技', slug: 'example-tech', industry: '互联网', campusActive: 4, campusNew7d: 2,
          phases: [{ season: '秋招', phase: '网申', startDate: null, endDate: '2026-12-01', sourceUrl: 'javascript:alert(1)', confidence: 'low' as const, note: null }],
        }],
      })),
    });

    const result = await getCampusTimeline(gateway, now);

    expect(result.data?.timeline[0].phases[0].startDate).toBeNull();
    expect(result.data?.timeline[0].phases[0].confidence).toBe('low');
    expect(result.data?.timeline[0].phases[0].officialUrl).toBeNull();
    expect(result.meta.retrievedAt).toBe(NOW.toISOString());
  });
});
