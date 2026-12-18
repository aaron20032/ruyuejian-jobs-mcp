import { vi } from 'vitest';
import { JobsGateway, UpstreamExamNotice, UpstreamExamNoticeDetail, UpstreamJob } from '../src/api.js';

export const NOW = new Date('2026-11-20T04:00:00.000Z');
export const now = () => new Date(NOW);

export const EXAM_NOTICE_UUID = '22222222-2222-4222-8222-222222222222';

export function makeExamNotice(overrides: Partial<UpstreamExamNotice> = {}): UpstreamExamNotice {
  return {
    id: EXAM_NOTICE_UUID,
    title: '广东省2026年考试录用公务员公告',
    examType: 'civil_provincial',
    examTypeLabel: '省考',
    province: '广东',
    city: null,
    organizer: '广东省人力资源和社会保障厅',
    recruitCount: 1740,
    sourcePostedAt: '2026-11-18T01:00:00.000Z',
    applyStartAt: '2026-11-20T01:00:00.000Z',
    applyEndAt: '2026-11-24T15:59:59.000Z',
    writtenExamAt: '2026-12-13T01:00:00.000Z',
    stage: 'apply_open',
    daysLeft: 4,
    summaryShort: '招 1740 人 · 报名至 11.24 · 笔试 12.13',
    sourceName: '广东省人事考试局',
    sourceUrl: 'https://rsks.gd.gov.cn/wsbs/gwyks/content/post_1.html',
    applyUrl: 'https://ggfw.hrss.gd.gov.cn/',
    sourceCount: 2,
    qualityFlags: [],
    timePrecision: { apply_end_at: 'minute', written_exam_at: 'date' },
    positionsCount: 83,
    ...overrides,
  };
}

export function makeExamNoticeDetail(overrides: Partial<UpstreamExamNoticeDetail> = {}): UpstreamExamNoticeDetail {
  return {
    ...makeExamNotice(),
    status: 'published',
    bodyPolicy: 'full',
    bodyText: '根据公务员法和公务员录用有关规定，现就广东省2026年考试录用公务员有关事项公告如下。',
    bodyExcerpt: null,
    timeline: [
      { key: 'source_posted_at', label: '公告发布', at: '2026-11-18T01:00:00.000Z', precision: 'date' },
      { key: 'apply_end_at', label: '报名截止', at: '2026-11-24T15:59:59.000Z', precision: 'minute' },
      { key: 'written_exam_at', label: '笔试', at: '2026-12-13T01:00:00.000Z', precision: 'date' },
    ],
    attachments: [{ url: 'https://rsks.gd.gov.cn/attachment/1.xlsx', name: '职位表.xlsx', kind: 'position_table' }],
    eligibility: { education_min: '大专', majors: ['不限'], political_status: ['不限'], grassroots_years: '不限', household: '不限', age_range: '18-35' },
    otherSources: [{ id: '33333333-3333-4333-8333-333333333333', sourceName: '国家公务员局', sourceUrl: 'https://www.scs.gov.cn/docs/1.html' }],
    consultPhones: ['020-12345678'],
    ...overrides,
  };
}

export function makeJob(overrides: Partial<UpstreamJob> = {}): UpstreamJob {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'AI 产品经理',
    company: '示例科技',
    company_slug: 'example-tech',
    location: '北京',
    category: '产品经理',
    subcategory: null,
    recruitment_type: 'social',
    skills: ['AI', '产品规划'],
    experience_required: '3-5年',
    education_required: '本科',
    source_url: 'https://careers.example.com/jobs/123',
    source_name: '示例科技招聘官网',
    posted_at: '2026-11-19T04:00:00.000Z',
    source_posted_at: '2026-11-19T02:00:00.000Z',
    ...overrides,
  };
}

export function makeGateway(overrides: Partial<JobsGateway> = {}): JobsGateway {
  return {
    listJobs: vi.fn(async () => ({ jobs: [], total: 0 })),
    getJobDetail: vi.fn(async () => null),
    listCompanies: vi.fn(async () => []),
    getCampusTimeline: vi.fn(async () => ({ asOf: '2026-11-20', year: 2027, totals: { timelineCompanies: 0, campusJobsActive: 0, campusJobsNew7d: 0 }, timeline: [] })),
    searchExamNotices: vi.fn(async () => ({ items: [], total: 0, hasMore: false, stale: false })),
    getExamNotice: vi.fn(async () => null),
    ...overrides,
  };
}
