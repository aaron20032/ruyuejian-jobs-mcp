import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api.js';
import { CONTRACT_VERSION, REGISTRATION_URL, EXAM_DATA_SOURCE, EXAM_DATA_REFRESH } from '../src/contract.js';
import { executeTool, getExamNotice, searchExamNotices } from '../src/tools.js';
import { EXAM_NOTICE_UUID, makeExamNotice, makeExamNoticeDetail, makeGateway, now } from './fixtures.js';

const SITE_URL = `https://www.ruyuejian.com/exams/${EXAM_NOTICE_UUID}?utm_source=mcp_stdio`;

describe('search_exam_notices', () => {
  it('defaults to apply_open, passes Chinese filters through and reports the applied query', async () => {
    const searchExamNoticesFn = vi.fn(async () => ({ items: [makeExamNotice()], total: 1, hasMore: false, stale: false }));
    const result = await searchExamNotices({ examType: 'civil_provincial', province: '广东', q: '计算机', limit: 20, offset: 0 }, makeGateway({ searchExamNotices: searchExamNoticesFn }), now);

    expect(searchExamNoticesFn).toHaveBeenCalledWith({
      examType: 'civil_provincial', province: '广东', stage: 'apply_open', q: '计算机', sort: 'deadline', limit: 20, offset: 0,
    });
    expect(result).toMatchObject({
      contractVersion: CONTRACT_VERSION,
      status: 'ok',
      meta: { dataSource: EXAM_DATA_SOURCE, refresh: EXAM_DATA_REFRESH, brand: { name: '如约见', examsUrl: 'https://www.ruyuejian.com/exams?utm_source=mcp_stdio' } },
      data: {
        query: { examTypeApplied: 'civil_provincial', province: '广东', stageApplied: 'apply_open', sortApplied: 'deadline', q: '计算机' },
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
          writtenExamAt: '2026-12-13T01:00:00.000Z',
          timePrecision: { written_exam_at: 'date' },
          stage: 'apply_open',
          daysLeft: 4,
          source: { officialUrl: 'https://rsks.gd.gov.cn/wsbs/gwyks/content/post_1.html', sourceName: '广东省人事考试局' },
          sourceCount: 2,
          siteUrl: SITE_URL,
          applyUrl: 'https://ggfw.hrss.gd.gov.cn/',
          positionsCount: 83,
        }],
      },
    });
    // Dates are quoted as returned; the instructions forbid converting them or advising.
    expect(result.agentInstructions.join('\n')).toContain('never convert, round or infer dates');
    expect(result.agentInstructions.join('\n')).toContain('meta.brand.examsUrl');
    expect(result.reason).toBeUndefined();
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
