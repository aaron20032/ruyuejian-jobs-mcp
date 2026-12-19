import { vi } from 'vitest';
import { JobsGateway, UpstreamExamNotice, UpstreamExamNoticeDetail, UpstreamJob, UpstreamMatchResult } from '../src/api.js';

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
    admitCardAt: null,
    writtenExamAt: '2026-12-13T01:00:00.000Z',
    interviewAt: null,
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
    noticeKind: 'announcement',
    campaignId: null,
    campaignStage: null,
    applicantCount: null,
    applicantCountLabel: null,
    competitionRatio: null,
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
    interviewList: [],
    interviewSummary: null,
    relatedNotice: null,
    referencedNotices: [],
    campaign: null,
    contentUpdatedAt: null,
    lastSeenAt: null,
    ...overrides,
  };
}

export function makeMatchResult(overrides: Partial<UpstreamMatchResult> = {}): UpstreamMatchResult {
  const noticeId = EXAM_NOTICE_UUID;
  return {
    summary: {
      okPositions: 1,
      reviewPositions: 1,
      noticesWithOk: 1,
      noticesScanned: 1,
      positionsScanned: 2,
      truncated: false,
      scope: 'open',
      major: {
        code: '080901', name: '计算机科学与技术', catalog: 'undergraduate', year: 2026, level: 'major',
        discipline: { code: '0809', name: '计算机类' }, category: { code: '08', name: '工学' },
      },
      majorInput: '计算机科学与技术',
      majorSuggestions: [],
      disclaimer: '按职位表字面条件初筛，不构成报考建议；「需核对」与「可报」均以公告原文和招录机关答复为准。',
    },
    groups: [{
      notice: {
        id: noticeId,
        title: '广东省2026年考试录用公务员公告',
        examTypeLabel: '省考',
        province: '广东',
        city: '广州',
        stage: 'apply_open',
        applyStartAt: '2026-11-20T01:00:00.000Z',
        applyEndAt: '2026-11-24T15:59:59.000Z',
        writtenExamAt: '2026-12-13T01:00:00.000Z',
        daysLeft: 4,
        sourceName: '广东省人事考试局',
        sourceUrl: 'https://rsks.gd.gov.cn/wsbs/gwyks/content/post_1.html',
        sitePath: `/exams/${noticeId}`,
        consultPhones: ['020-12345678'],
        organizer: '广东省人力资源和社会保障厅',
      },
      counts: { total: 2, ok: 1, review: 1, no: 0 },
      positions: [{
        id: '44444444-4444-4444-8444-444444444444',
        positionCode: '108001',
        department: '省税务局',
        positionName: '一级行政执法员',
        region: '广州',
        headcount: 2,
        education: '本科',
        major: '计算机类',
        politicalStatus: '不限',
        grassrootsYears: '不限',
        otherRequirements: null,
        consultPhone: '020-12345678',
        ocrLowConfidence: false,
        verdict: 'ok',
        verdictLabel: '可报',
        dims: [{ dim: 'major', label: '专业', verdict: 'ok', requirement: '计算机类', note: '专业要求包含「计算机科学与技术」' }],
      }],
      positionsTotal: 2,
      positionsHasMore: false,
    }],
    total: 1,
    hasMore: false,
    generatedAt: '2026-11-20T04:00:00.000Z',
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
    matchExamPositions: vi.fn(async () => makeMatchResult()),
    ...overrides,
  };
}
