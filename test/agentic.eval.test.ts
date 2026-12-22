import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api.js';
import { BASE_AGENT_INSTRUCTIONS, CONTRACT_VERSION } from '../src/contract.js';
import { executeTool, getCampusTimeline, getJobDetail, listCompanies, searchJobs } from '../src/tools.js';
import { makeGateway, makeJob, NOW, now } from './fixtures.js';

const baseInput = { limit: 20, offset: 0 };
const JOB_ID = '11111111-1111-4111-8111-111111111111';
const jobSite = (id: string) => `https://www.ruyuejian.com/job/${id}?utm_source=mcp_stdio`;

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
    expect(result.contractVersion).toBe('2.7.0');
    expect(result.status).toBe('ok');
    expect(result.data?.jobs).toHaveLength(1);
    expect(result.data?.jobs[0].source.officialUrl).toBe('https://careers.example.com/jobs/123');
    expect(result.data?.jobs[0].source.publishedAt).toBe('2026-11-19T02:00:00.000Z');
    expect(result.data?.dateFilter?.coverage).toBe('complete');
    expect(gateway.listJobs).toHaveBeenCalledWith(expect.objectContaining({
      jobTitle: 'AI 产品经理', location: '北京', limit: 100, offset: 0,
    }));
  });

  it('exposes contract 2.7.0 with a siteUrl on every job whose id is a canonical UUID', async () => {
    const ids = [JOB_ID, '22222222-2222-4222-8222-222222222222'];
    const gateway = makeGateway({ listJobs: vi.fn(async () => ({ jobs: ids.map((id) => makeJob({ id })), total: ids.length })) });

    const result = await searchJobs(baseInput, gateway, now);

    expect(result.contractVersion).toBe('2.7.0');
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

    expect(result.contractVersion).toBe('2.7.0');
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
    expect(result.reason?.code).toBe('NO_UPSTREAM_DATA');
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

    expect(result.contractVersion).toBe('2.7.0');
    expect(result.status).toBe('ok');
    const companies = result.data?.companies ?? [];
    expect(companies).toHaveLength(10);
    expect(companies[0].siteUrl).toBe('https://www.ruyuejian.com/company/example-tech?utm_source=mcp_stdio');
    expect(companies[1].siteUrl).toBe('https://www.ruyuejian.com/company/123-company?utm_source=mcp_stdio');
    expect(companies[2].siteUrl).toBe('https://www.ruyuejian.com/company/a?utm_source=mcp_stdio');
    for (const company of companies.slice(3)) {
      expect(company).not.toHaveProperty('siteUrl');
      expect(JSON.stringify(company)).not.toContain('ruyuejian.com/company');
    }
    // The raw slug is passed through unchanged; only the derived link is gated.
    expect(companies[7].slug).toBe('example/tech');
    expect(companies[3].slug).toBeNull();
  });

  it('keeps one per-result instruction line carrying citation, exact brand, site link and anti-fabrication', async () => {
    const base = [...BASE_AGENT_INSTRUCTIONS];
    expect(base).toHaveLength(1);
    expect(base[0]).toContain('source.officialUrl');
    expect(base[0]).toContain('siteUrl');
    expect(base[0]).toContain('never invent jobs');
    expect(base[0]).toContain('如约见');
    expect(base[0]).toContain('https://www.ruyuejian.com');
    expect(base[0]).toContain('summaries');
    expect(base[0]).toContain('锐跃见 is wrong');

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
      expect(envelope.contractVersion).toBe('2.7.0');
      expect(envelope.agentInstructions.slice(0, base.length)).toEqual(base);
      expect(envelope.agentInstructions.join(' ')).toContain('show the Ruyuejian siteUrl');
      // Brand lives in data, not only in prose: every envelope (success, empty, error) carries it.
      expect(envelope.meta.brand).toMatchObject({ name: '如约见', nameEn: 'Ruyuejian' });
      expect(envelope.meta.brand.attribution).toContain('如约见');
      expect(envelope.meta.brand.siteUrl).toContain('ruyuejian.com');
      expect(envelope.meta.brand.jobsUrl).toContain('ruyuejian.com/job-radar');
    }
  });

  it('surfaces the quota gate with a sign-in link and a do-not-retry instruction', async () => {
    const registerUrl = 'https://www.ruyuejian.com/mcp?utm_source=mcp_register';
    const envelope = await executeTool(
      () => { throw new ApiError('REGISTRATION_REQUIRED', '今日浏览量已达上限，登录后可获得更高额度', false, registerUrl); },
      now,
    );

    expect(envelope.status).toBe('error');
    expect(envelope.error).toMatchObject({ code: 'REGISTRATION_REQUIRED', retryable: false, registerUrl });
    expect(envelope.agentInstructions.join(' ')).toContain('error.registerUrl');
    expect(envelope.agentInstructions.join(' ')).toContain('do not retry this call today');
  });

  it('tells the model a deny-list block is policy, not an outage', async () => {
    const envelope = await executeTool(
      () => { throw new ApiError('ACCESS_DENIED', '访问已受限，如有疑问请联系如约见', false); },
      now,
    );

    expect(envelope.error).toMatchObject({ code: 'ACCESS_DENIED', retryable: false });
    expect(envelope.error).not.toHaveProperty('registerUrl');
    expect(envelope.agentInstructions.join(' ')).toContain('not a temporary outage');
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

  it('applies recruitmentType intern as campus in both discovery tools', async () => {
    const listJobs = vi.fn(async () => ({ jobs: [makeJob({ recruitment_type: 'campus' })], total: 1 }));
    const listCompaniesCall = vi.fn(async () => [
      { company: '示例科技', slug: 'example-tech', company_type: null, job_count: 1, locations: ['北京'] },
    ]);
    const gateway = makeGateway({ listJobs, listCompanies: listCompaniesCall });

    const search = await searchJobs({ ...baseInput, recruitmentType: 'intern' }, gateway, now);
    expect(listJobs).toHaveBeenCalledWith(expect.objectContaining({ recruitmentType: 'campus' }));
    expect(search.data?.query).toMatchObject({ recruitmentTypeRequested: 'intern', recruitmentTypeApplied: 'campus' });

    const companies = await listCompanies({ limit: 15, recruitmentType: 'intern' }, gateway, now);
    expect(listCompaniesCall).toHaveBeenCalledWith(expect.objectContaining({ recruitmentType: 'campus' }));
    expect(companies.data).toMatchObject({ recruitmentTypeRequested: 'intern', recruitmentTypeApplied: 'campus' });
    expect(companies.agentInstructions.join(' ')).toContain('does not guarantee only internship roles');
  });

  it('ignores offset with a date filter instead of failing protocol validation', async () => {
    const listJobs = vi.fn(async () => ({ jobs: [makeJob()], total: 1 }));
    const gateway = makeGateway({ listJobs });

    const result = await searchJobs({ ...baseInput, offset: 40, postedWithinDays: 3 }, gateway, now);

    expect(listJobs).toHaveBeenCalledWith(expect.objectContaining({ offset: 0, limit: 100 }));
    expect(result.data?.offsetIgnored).toBe(true);
    expect(result.data?.nextOffset).toBeNull();
    expect(result.agentInstructions.join(' ')).toContain('offset was ignored');
  });

  it('separates an empty upstream set from an empty date window', async () => {
    const empty = await searchJobs({ ...baseInput, query: '不存在的岗位' }, makeGateway(), now);
    expect(empty.reason?.code).toBe('NO_UPSTREAM_DATA');

    const gateway = makeGateway({ listJobs: vi.fn(async () => ({ jobs: [makeJob()], total: 1 })) });
    const outsideWindow = await searchJobs({ ...baseInput, postedWithinDays: 1 }, gateway, now);
    expect(outsideWindow.reason?.code).toBe('NO_JOBS_IN_DATE_RANGE');
    expect(outsideWindow.data?.scanned).toBe(1);
    expect(outsideWindow.data?.matchedInScannedSet).toBe(0);
  });

  it('never claims complete date coverage unless every upstream record was scanned', async () => {
    const jobs = Array.from({ length: 100 }, (_, index) => makeJob({
      id: `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`,
      posted_at: '2026-10-01T00:00:00.000Z',
      source_posted_at: '2026-10-01T00:00:00.000Z',
    }));
    const gateway = makeGateway({ listJobs: vi.fn(async () => ({ jobs, total: 150 })) });

    const result = await searchJobs({ ...baseInput, postedWithinDays: 3 }, gateway, now);

    // Older scanned dates cannot prove coverage when 50 newer-created records were not scanned.
    expect(result.data?.dateFilter?.coverage).toBe('partial');
    expect(result.data?.dateFilter?.coverageBasis).toBe('bounded_created_at_scan');
    expect(result.data?.dateFilter?.scannedOldestAt).toBe('2026-10-01T00:00:00.000Z');
  });

  it('flags whether a returned job literally matches the query title', async () => {
    const gateway = makeGateway({
      listJobs: vi.fn(async () => ({
        jobs: [
          makeJob({ title: 'AI 产品经理' }),
          makeJob({ id: '22222222-2222-4222-8222-222222222222', title: '品牌营销' }),
        ],
        total: 2,
      })),
    });

    const result = await searchJobs({ ...baseInput, query: 'AI' }, gateway, now);

    expect(result.data?.jobs.map((job) => job.titleMatchedQuery)).toEqual([true, false]);
    expect(result.agentInstructions.join(' ')).toContain('matched outside the title');
    expect(result.data?.upstreamTotalScope).toBe('all_dates');
  });

  it('caps company locations and unfiltered listings without hiding counts', async () => {
    const locations = Array.from({ length: 20_000 }, (_, index) => `三亚${index}号店`);
    const gateway = makeGateway({
      listCompanies: vi.fn(async () => Array.from({ length: 30 }, (_, index) => ({
        company: `公司${index}`, slug: `company-${index}`, company_type: null, job_count: 1, locations,
      }))),
    });

    const unfiltered = await listCompanies({ limit: 50 }, gateway, now);
    expect(unfiltered.data?.limitApplied).toBe(15);
    expect(unfiltered.data?.unfilteredLimitCapped).toBe(true);
    expect(unfiltered.data?.returned).toBe(15);
    const company = unfiltered.data?.companies[0];
    expect(company?.locations).toHaveLength(8);
    expect(company?.locationsCount).toBe(20_000);
    expect(company?.locationsTruncated).toBe(true);
    expect(JSON.stringify(unfiltered.data).length).toBeLessThan(20_000);

    const filtered = await listCompanies({ limit: 50, city: '杭州' }, gateway, now);
    expect(filtered.data?.limitApplied).toBe(50);
    expect(filtered.data?.unfilteredLimitCapped).toBe(false);
    expect(filtered.data?.returned).toBe(30);
  });

  it('falls back to recent campus postings when no schedule exists', async () => {
    const gateway = makeGateway({
      getCampusTimeline: vi.fn(async () => ({
        asOf: '2026-12-05', year: 2027,
        totals: { timelineCompanies: 0, campusCompaniesActive: 854, campusJobsActive: 96_886, campusJobsNew7d: 12_227 },
        timeline: [],
        recentCampusJobs: [{ id: JOB_ID, title: '校招岗位', company: '示例科技', location: '北京', postedAt: '2026-12-04T00:00:00.000Z' }],
      })),
    });

    const result = await getCampusTimeline(gateway, now);

    expect(result.status).toBe('ok');
    expect(result.data?.timelineAvailable).toBe(false);
    expect(result.reason?.code).toBe('NO_CAMPUS_TIMELINE_DATA');
    expect(result.data?.totals).toMatchObject({ campusCompaniesActive: 854, campusJobsActive: 96_886 });
    expect(result.data?.recentCampusJobs[0]).toMatchObject({ id: JOB_ID, siteUrl: jobSite(JOB_ID) });
    expect(result.agentInstructions.join(' ')).toContain('without application dates');
  });

  it('maps legacy campus totals as companies and leaves the job count null', async () => {
    const result = await getCampusTimeline(makeGateway(), now);

    expect(result.status).toBe('no_results');
    expect(result.data?.totals).toMatchObject({ campusCompaniesActive: 0, campusJobsActive: null });
  });

  it('keeps detail metadata honest when the upstream detail omits fields', async () => {
    const gateway = makeGateway({
      getJobDetail: vi.fn(async () => makeJob({
        description: '岗位描述',
        recruitment_type: undefined,
        source_posted_at: null,
      })),
    });

    const result = await getJobDetail({ id: JOB_ID }, gateway, now);

    expect(result.data?.job?.recruitmentType).toBeNull();
    expect(result.data?.job?.source.publishedAt).toBeNull();
    expect(result.agentInstructions.join(' ')).toContain('Null is not evidence');
    expect(result.agentInstructions.join(' ')).toContain('merge metadata');
  });

  it('accepts camelCase detail aliases once the upstream detail ships them', async () => {
    const gateway = makeGateway({
      getJobDetail: vi.fn(async () => ({
        ...makeJob({ description: '岗位描述', recruitment_type: undefined, source_posted_at: null }),
        recruitmentType: 'campus',
        sourcePostedAt: '2026-11-19T02:00:00.000Z',
      })),
    });

    const result = await getJobDetail({ id: JOB_ID }, gateway, now);

    expect(result.data?.job?.recruitmentType).toBe('campus');
    expect(result.data?.job?.source.publishedAt).toBe('2026-11-19T02:00:00.000Z');
    expect(result.agentInstructions.join(' ')).not.toContain('Null is not evidence');
  });
});

describe('get_job_detail official-page sections', () => {
  it('maps responsibilities, requirements and majorRequirements and keeps missing sections null', async () => {
    const gateway = makeGateway({
      getJobDetail: vi.fn(async () => ({
        ...makeJob({ description: '岗位描述' }),
        responsibilities: '负责核心业务开发',
        requirements: '本科及以上，3 年以上经验',
        major_requirements: '计算机科学与技术、软件工程',
      })),
    });

    const result = await getJobDetail({ id: JOB_ID }, gateway, now);

    expect(result.data?.job).toMatchObject({
      responsibilities: '负责核心业务开发',
      requirements: '本科及以上，3 年以上经验',
      majorRequirements: '计算机科学与技术、软件工程',
    });
    expect(result.agentInstructions.join(' ')).toContain('majorRequirements');
    expect(result.agentInstructions.join(' ')).toContain('null means the page does not publish that section');

    const missing = await getJobDetail({ id: JOB_ID }, makeGateway({ getJobDetail: vi.fn(async () => makeJob({ description: '岗位描述' })) }), now);
    expect(missing.data?.job).toMatchObject({ responsibilities: null, requirements: null, majorRequirements: null });
  });
});
