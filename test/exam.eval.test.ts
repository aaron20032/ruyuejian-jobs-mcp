import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api.js';
import { CONTRACT_VERSION, REGISTRATION_URL, EXAM_DATA_SOURCE, EXAM_DATA_REFRESH } from '../src/contract.js';
import { executeTool, getExamNotice, matchExamPositions, searchExamNotices } from '../src/tools.js';
import { EXAM_NOTICE_UUID, makeExamNotice, makeExamNoticeDetail, makeGateway, makeMatchResult, now } from './fixtures.js';

const SITE_URL = `https://www.ruyuejian.com/exams/${EXAM_NOTICE_UUID}?utm_source=mcp_stdio`;

describe('search_exam_notices', () => {
  it('defaults to apply_open, passes Chinese filters through and reports the applied query', async () => {
    const searchExamNoticesFn = vi.fn(async () => ({ items: [makeExamNotice()], total: 1, hasMore: false, stale: false }));
    const result = await searchExamNotices({ examType: 'civil_provincial', province: '广东', stage: 'apply_open', q: '计算机', limit: 20, offset: 0 }, makeGateway({ searchExamNotices: searchExamNoticesFn }), now);

    expect(searchExamNoticesFn).toHaveBeenCalledWith({
      examType: 'civil_provincial', province: '广东', city: undefined, stage: 'apply_open', q: '计算机', sort: 'relevance', limit: 20, offset: 0,
    });
    expect(result).toMatchObject({
      contractVersion: CONTRACT_VERSION,
      status: 'ok',
      meta: { dataSource: EXAM_DATA_SOURCE, refresh: EXAM_DATA_REFRESH, brand: { name: '如约见', examsUrl: 'https://www.ruyuejian.com/exams?utm_source=mcp_stdio', matchUrl: 'https://www.ruyuejian.com/exams/match?utm_source=mcp_stdio' } },
      data: {
        query: { examTypeApplied: 'civil_provincial', province: '广东', city: null, stageApplied: 'apply_open', sortApplied: 'relevance', q: '计算机' },
        total: 1,
        returned: 1,
        nextOffset: null,
        stale: false,
        notices: [{
          id: EXAM_NOTICE_UUID,
          title: '广东省2026年考试录用公务员公告',
          examType: 'civil_provincial',
          recruitCount: 1740,
          applyEndAt: '2026-11-24T15:59:59.000Z',
          admitCardAt: null,
          writtenExamAt: '2026-12-13T01:00:00.000Z',
          interviewAt: null,
          timePrecision: { written_exam_at: 'date' },
          stage: 'apply_open',
          daysLeft: 4,
          source: { officialUrl: 'https://rsks.gd.gov.cn/wsbs/gwyks/content/post_1.html', sourceName: '广东省人事考试局' },
          sourceCount: 2,
          siteUrl: SITE_URL,
          applyUrl: 'https://ggfw.hrss.gd.gov.cn/',
          positionsCount: 83,
          noticeKind: 'announcement',
          campaignId: null,
          campaignStage: null,
          applicantCount: null,
          applicantCountLabel: null,
          competitionRatio: null,
        }],
      },
    });
    // Dates are quoted as returned; the instructions forbid converting them or advising.
    expect(result.agentInstructions.join('\n')).toContain('never convert, round or infer dates');
    expect(result.agentInstructions.join('\n')).toContain('meta.brand.examsUrl');
    expect(result.agentInstructions.join('\n')).toContain('meta.brand.matchUrl');
    expect(result.reason).toBeUndefined();
  });

  it('uses deadline order without q, passes city, and carries the newer notice fields', async () => {
    const item = makeExamNotice({
      city: '广州', admitCardAt: '2026-12-01T00:00:00.000Z', interviewAt: '2027-01-10T00:00:00.000Z',
      campaignId: '55555555-5555-4555-8555-555555555555', campaignStage: 'written', applicantCount: 3480,
      applicantCountLabel: '报名人数 3480 人', competitionRatio: 2,
    });
    const searchExamNoticesFn = vi.fn(async () => ({ items: [item], total: 1, hasMore: false }));
    const result = await searchExamNotices({ province: '广东', city: '广州', stage: 'apply_open', limit: 20, offset: 0 }, makeGateway({ searchExamNotices: searchExamNoticesFn }), now);

    expect(searchExamNoticesFn.mock.calls[0][0]).toMatchObject({ city: '广州', sort: 'deadline' });
    expect(result.data?.query).toMatchObject({ city: '广州', sortApplied: 'deadline', q: null });
    expect(result.data?.notices[0]).toMatchObject({
      city: '广州', admitCardAt: '2026-12-01T00:00:00.000Z', interviewAt: '2027-01-10T00:00:00.000Z',
      campaignId: '55555555-5555-4555-8555-555555555555', campaignStage: 'written',
      applicantCount: 3480, applicantCountLabel: '报名人数 3480 人', competitionRatio: 2,
    });
    // Competition figures are only passed through when the notice publishes applicants.
    expect(result.agentInstructions.join('\n')).toContain('never estimate applicants or competition');
  });

  it('forces publication order for closed / finished stages and keeps the applied value visible', async () => {
    const searchExamNoticesFn = vi.fn(async () => ({ items: [], total: 0, hasMore: false }));
    const result = await searchExamNotices({ stage: 'apply_closed', limit: 20, offset: 0 }, makeGateway({ searchExamNotices: searchExamNoticesFn }), now);

    expect(searchExamNoticesFn.mock.calls[0][0]).toMatchObject({ stage: 'apply_closed', sort: 'latest' });
    expect(result.data?.query.sortApplied).toBe('latest');
  });

  it('falls back to an upstream-safe stage and never invents URLs', async () => {
    const item = makeExamNotice({ examType: 'unknown_kind', stage: 'weird', applyUrl: 'javascript:alert(1)', sourceCount: undefined, positionsCount: undefined, qualityFlags: undefined, timePrecision: undefined });
    const searchExamNoticesFn = vi.fn(async () => ({ items: [item], total: 1, hasMore: true }));
    // @ts-expect-error: an out-of-enum stage must not reach the upstream unchecked
    const result = await searchExamNotices({ stage: 'nonsense', limit: 50, offset: 500 }, makeGateway({ searchExamNotices: searchExamNoticesFn }), now);

    expect(searchExamNoticesFn.mock.calls[0][0]).toMatchObject({ stage: 'apply_open' });
    const notice = result.data!.notices[0];
    expect(notice).toMatchObject({ examType: 'other', examTypeLabel: '省考', stage: 'published', applyUrl: null, sourceCount: 1, positionsCount: 0, qualityFlags: [], timePrecision: {} });
    // at the upstream offset cap (500) no further page is advertised even if upstream says hasMore
    expect(result.data?.nextOffset).toBeNull();

    const paged = await searchExamNotices({ stage: 'apply_open', limit: 20, offset: 40 }, makeGateway({ searchExamNotices: vi.fn(async () => ({ items: [makeExamNotice()], total: 80, hasMore: true })) }), now);
    expect(paged.data?.nextOffset).toBe(41);
  });

  it('no_results is an authoritative success state and stale sources are called out', async () => {
    const empty = await searchExamNotices({ stage: 'apply_open', limit: 20, offset: 0 }, makeGateway({ searchExamNotices: vi.fn(async () => ({ items: [], total: 0, hasMore: false, stale: true })) }), now);

    expect(empty.status).toBe('no_results');
    expect(empty.data).toMatchObject({ notices: [], total: 0, stale: true });
    expect(empty.reason).toEqual({ code: 'NO_EXAM_NOTICES', message: expect.any(String) });
    expect(empty.agentInstructions.join('\n')).toContain('stale is true');
    expect(empty.agentInstructions.join('\n')).toContain('do not widen the user');
  });

  it('surfaces an exhausted exam allowance as REGISTRATION_REQUIRED with the exam data source', async () => {
    const envelope = await executeTool(
      async () => { throw new ApiError('REGISTRATION_REQUIRED', '今日招考查询额度已用完', false, REGISTRATION_URL); },
      now,
      'exam',
    );

    expect(envelope).toMatchObject({
      status: 'error',
      data: null,
      meta: { dataSource: EXAM_DATA_SOURCE, brand: { examsUrl: expect.any(String) } },
      error: { code: 'REGISTRATION_REQUIRED', retryable: false, registerUrl: REGISTRATION_URL },
    });
    expect(envelope.agentInstructions.join('\n')).toContain('error.registerUrl');
  });
});

describe('get_exam_notice', () => {
  it('returns the full notice with timeline, attachments, eligibility and consult phones', async () => {
    const getExamNoticeFn = vi.fn(async () => makeExamNoticeDetail());
    const result = await getExamNotice({ id: EXAM_NOTICE_UUID }, makeGateway({ getExamNotice: getExamNoticeFn }), now);

    expect(getExamNoticeFn).toHaveBeenCalledWith(EXAM_NOTICE_UUID);
    expect(result.status).toBe('ok');
    expect(result.data?.notice).toMatchObject({
      id: EXAM_NOTICE_UUID,
      siteUrl: SITE_URL,
      status: 'published',
      bodyPolicy: 'full',
      bodyText: expect.stringContaining('根据公务员法'),
      timeline: [
        { key: 'source_posted_at', at: '2026-11-18T01:00:00.000Z', precision: 'date' },
        { key: 'apply_end_at', at: '2026-11-24T15:59:59.000Z', precision: 'minute' },
        { key: 'written_exam_at', at: '2026-12-13T01:00:00.000Z', precision: 'date' },
      ],
      attachments: [{ url: 'https://rsks.gd.gov.cn/attachment/1.xlsx', name: '职位表.xlsx', kind: 'position_table' }],
      eligibility: { education_min: '大专', political_status: ['不限'] },
      otherSources: [{ id: '33333333-3333-4333-8333-333333333333', siteUrl: 'https://www.ruyuejian.com/exams/33333333-3333-4333-8333-333333333333?utm_source=mcp_stdio' }],
      consultPhones: ['020-12345678'],
    });
    expect(result.meta.dataSource).toBe(EXAM_DATA_SOURCE);
    expect(result.agentInstructions.join('\n')).toContain('not an official eligibility statement');
  });

  it('a missing notice is no_results with an explicit reason, never a reconstruction', async () => {
    const result = await getExamNotice({ id: EXAM_NOTICE_UUID }, makeGateway({ getExamNotice: vi.fn(async () => null) }), now);

    expect(result.status).toBe('no_results');
    expect(result.data).toEqual({ notice: null });
    expect(result.reason?.code).toBe('EXAM_NOTICE_NOT_FOUND');
    expect(result.agentInstructions.join('\n')).toContain('never reconstruct');
  });

  it('delisted and link_only notices tell the model what it may not say', async () => {
    const delisted = await getExamNotice({ id: EXAM_NOTICE_UUID }, makeGateway({ getExamNotice: vi.fn(async () => makeExamNoticeDetail({ status: 'delisted', bodyPolicy: 'link_only', bodyText: null, qualityFlags: ['needs_review'] })) }), now);

    const text = delisted.agentInstructions.join('\n');
    expect(text).toContain('delisted');
    expect(text).toContain('bodyPolicy link_only');
    expect(text).toContain('needs_review');
    expect(delisted.data?.notice).toMatchObject({ bodyPolicy: 'link_only', bodyText: null, qualityFlags: ['needs_review'] });
  });
});

describe('get_exam_notice newer fields', () => {
  it('maps interview list, related notices, campaign and timestamps without inventing URLs', async () => {
    const detail = makeExamNoticeDetail({
      interviewList: [{ department: '省税务局', positionName: '一级行政执法员', headcount: 2, interviewCount: 6, interviewTime: '2027-01-10' }],
      interviewSummary: { positions: 1, headcount: 2, candidates: 6 },
      relatedNotice: { id: '66666666-6666-4666-8666-666666666666', title: '广东省2026年度考试录用公务员公告', sourceUrl: 'https://rsks.gd.gov.cn/wsbs/gwyks/content/post_0.html', recruitCount: 1740, applyEndAt: '2026-11-24T15:59:59.000Z', writtenExamAt: '2026-12-13T01:00:00.000Z' },
      referencedNotices: [
        { id: '77777777-7777-4777-8777-777777777777', title: '专项招录公告', sourceUrl: 'javascript:alert(1)', sitePath: '/exams/x', province: '广东', examTypeLabel: '省考', sourceName: '广东省人事考试局', sourcePostedAt: '2026-11-17T01:00:00.000Z' },
        { id: 'not-a-uuid', title: '非规范编号公告', sourceUrl: 'https://rsks.gd.gov.cn/a.html', province: null, examTypeLabel: null, sourceName: '某官网', sourcePostedAt: null },
      ],
      campaign: {
        id: '88888888-8888-4888-8888-888888888888', title: '2026广东省考', status: 'confirmed', examType: 'civil_provincial', province: '广东',
        entries: [{ id: EXAM_NOTICE_UUID, title: '笔试公告', stage: 'written', stageLabel: '笔试', noticeKind: 'announcement', sourceName: '广东省人事考试局', sourceUrl: 'https://rsks.gd.gov.cn/wsbs/gwyks/content/post_1.html', sitePath: '/exams/x', postedAt: '2026-11-20T01:00:00.000Z', isSelf: true }],
        missingStages: [{ stage: 'interview', stageLabel: '面试' }],
      },
      contentUpdatedAt: '2026-11-19T03:00:00.000Z',
      lastSeenAt: '2026-11-20T03:00:00.000Z',
    });
    const result = await getExamNotice({ id: EXAM_NOTICE_UUID }, makeGateway({ getExamNotice: vi.fn(async () => detail) }), now);

    expect(result.data?.notice).toMatchObject({
      interviewList: [{ department: '省税务局', positionName: '一级行政执法员', headcount: 2, interviewCount: 6, interviewTime: '2027-01-10' }],
      interviewSummary: { positions: 1, headcount: 2, candidates: 6 },
      relatedNotice: {
        id: '66666666-6666-4666-8666-666666666666',
        sourceUrl: 'https://rsks.gd.gov.cn/wsbs/gwyks/content/post_0.html',
        recruitCount: 1740,
      },
      referencedNotices: [
        {
          id: '77777777-7777-4777-8777-777777777777',
          sourceUrl: null,
          siteUrl: `https://www.ruyuejian.com/exams/77777777-7777-4777-8777-777777777777?utm_source=mcp_stdio`,
        },
        { id: 'not-a-uuid', sourceUrl: 'https://rsks.gd.gov.cn/a.html' },
      ],
      campaign: {
        id: '88888888-8888-4888-8888-888888888888',
        entries: [{ id: EXAM_NOTICE_UUID, stage: 'written', isSelf: true, siteUrl: SITE_URL }],
        missingStages: [{ stage: 'interview', stageLabel: '面试' }],
      },
      contentUpdatedAt: '2026-11-19T03:00:00.000Z',
      lastSeenAt: '2026-11-20T03:00:00.000Z',
    });
    expect((result.data?.notice?.referencedNotices[1] as any).siteUrl).toBeUndefined();
  });
});

describe('match_exam_positions', () => {
  it('forwards criteria once and returns grouped three-state matches with disclaimer and privacy guidance', async () => {
    const matchFn = vi.fn(async () => makeMatchResult());
    const result = await matchExamPositions({
      education: '本科', major: '计算机科学与技术', politicalStatus: '群众', grassrootsYears: 0, householdProvince: '广东',
      scope: 'open', limit: 5, offset: 0, positionsLimit: 20,
    }, makeGateway({ matchExamPositions: matchFn }), now);

    expect(matchFn).toHaveBeenCalledWith({
      education: '本科', major: '计算机科学与技术', politicalStatus: '群众', grassrootsYears: 0, householdProvince: '广东',
      scope: 'open', limit: 5, offset: 0, positionsLimit: 20,
    });
    expect(result).toMatchObject({
      contractVersion: CONTRACT_VERSION,
      status: 'ok',
      meta: {
        dataSource: EXAM_DATA_SOURCE, refresh: EXAM_DATA_REFRESH,
        brand: { matchUrl: 'https://www.ruyuejian.com/exams/match?utm_source=mcp_stdio' },
      },
      data: {
        summary: {
          okPositions: 1, reviewPositions: 1, noticesScanned: 1, positionsScanned: 2, truncated: false, scope: 'open',
          major: { code: '080901', name: '计算机科学与技术', level: 'major' },
        },
        total: 1,
        hasMore: false,
        groups: [{
          notice: {
            id: EXAM_NOTICE_UUID,
            siteUrl: SITE_URL,
            source: { officialUrl: 'https://rsks.gd.gov.cn/wsbs/gwyks/content/post_1.html' },
          },
          counts: { total: 2, ok: 1, review: 1, no: 0 },
          positions: [{ id: '44444444-4444-4444-8444-444444444444', verdict: 'ok', verdictLabel: '可报' }],
        }],
      },
    });
    const text = result.agentInstructions.join('\n');
    expect(text).toContain('not eligibility decisions or application advice');
    expect(text).toContain('does not store them');
    expect(text).toContain('meta.brand.matchUrl');
    // Criteria are never echoed back in the response payload.
    expect(JSON.stringify(result.data)).not.toContain('政治面貌');
    expect(JSON.stringify(result.data).includes('群众')).toBe(false);
  });

  it('requires at least one criterion and maps an upstream EMPTY_CRITERIA rejection', async () => {
    await expect(matchExamPositions({ scope: 'open', limit: 5, offset: 0, positionsLimit: 20 }, makeGateway(), now))
      .rejects.toMatchObject({ code: 'EMPTY_CRITERIA', retryable: false });

    const wrapped = await executeTool(
      () => matchExamPositions({ scope: 'open', limit: 5, offset: 0, positionsLimit: 20 }, makeGateway(), now),
      now,
      'exam',
    );
    expect(wrapped).toMatchObject({ status: 'error', error: { code: 'EMPTY_CRITERIA' }, meta: { dataSource: EXAM_DATA_SOURCE } });
    expect(wrapped.agentInstructions.join('\n')).toContain('must be supplied');
  });

  it('reports no_results explicitly, surfaces major suggestions and flags truncated scans', async () => {
    const suggestions = makeMatchResult({
      summary: { ...makeMatchResult().summary, okPositions: 0, reviewPositions: 0, major: null, majorInput: '计算鸡', majorSuggestions: ['计算机科学与技术', '软件工程'], truncated: true },
      groups: [], total: 0, hasMore: false,
    });
    const empty = await matchExamPositions({ education: '本科', major: '计算鸡', scope: 'open', limit: 5, offset: 0, positionsLimit: 20 }, makeGateway({ matchExamPositions: vi.fn(async () => suggestions) }), now);

    expect(empty.status).toBe('no_results');
    expect(empty.reason?.code).toBe('NO_MATCHING_EXAM_POSITIONS');
    expect(empty.data?.summary).toMatchObject({ major: null, majorSuggestions: ['计算机科学与技术', '软件工程'], truncated: true });
    const text = empty.agentInstructions.join('\n');
    expect(text).toContain('did not resolve to an official catalog entry');
    expect(text).toContain('truncated is true');
    expect(text).toContain('No positions matched these criteria');
  });
});
