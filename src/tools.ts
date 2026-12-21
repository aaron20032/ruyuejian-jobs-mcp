import { ApiError, JobsGateway, UpstreamExamNotice, UpstreamExamNoticeDetail, UpstreamJob, UpstreamJobDetail, UpstreamMatchedPosition } from './api.js';
import {
  BASE_AGENT_INSTRUCTIONS,
  BRAND_ATTRIBUTION,
  BRAND_NAME,
  BRAND_NAME_EN,
  CONTRACT_VERSION,
  DATA_REFRESH,
  DATA_SOURCE,
  DATE_SCAN_LIMIT,
  EXAM_DATA_REFRESH,
  EXAM_DATA_SOURCE,
  SITE_BASE_URL,
  ToolEnvelope,
  brandExamsUrl,
  brandJobsUrl,
  brandMatchUrl,
  brandSiteUrl,
  mcpUtmSource,
} from './contract.js';
import {
  ExamNoticeIdInput,
  JobIdInput,
  ListCompaniesInput,
  MatchExamPositionsInput,
  SearchExamNoticesInput,
  SearchJobsInput,
} from './schemas.js';

interface Source {
  officialUrl: string | null;
  sourceName: string;
  publishedAt: string | null;
  firstSeenAt: string | null;
  urlDowngradedToListing: boolean;
}

interface Job {
  id: string;
  title: string;
  company: string;
  companySlug: string | null;
  location: string;
  category: string | null;
  subcategory: string | null;
  recruitmentType: string | null;
  skills: string[];
  experienceRequired: string | null;
  educationRequired: string | null;
  source: Source;
  /** Page on Ruyuejian; omitted (never invented) when the upstream id is not a canonical UUID. */
  siteUrl?: string;
  /** Present only when the call supplied a query; literal substring match on the title. */
  titleMatchedQuery?: boolean;
}

interface JobDetail extends Job {
  description: string;
  salaryMin: number | null;
  salaryMax: number | null;
  responsibilities: string | null;
  requirements: string | null;
  majorRequirements: string | null;
}

interface CompaniesData {
  companies: Array<{
    name: string;
    slug: string | null;
    /** Page on Ruyuejian; omitted (never invented) when the upstream slug is not well-formed. */
    siteUrl?: string;
    companyType: string | null;
    activeJobCount: number;
    locations: string[];
    locationsCount: number;
    locationsTruncated: boolean;
  }>;
  total: number;
  returned: number;
  limitApplied: number;
  unfilteredLimitCapped: boolean;
  recruitmentTypeRequested?: 'social' | 'campus' | 'intern';
  recruitmentTypeApplied?: 'social' | 'campus';
}

interface RecentCampusJob {
  id: string;
  title: string;
  company: string;
  location: string;
  postedAt: string | null;
  siteUrl?: string;
}

interface CampusTimelineData {
  asOf: string;
  year: number;
  timelineAvailable: boolean;
  totals: {
    timelineCompanies: number;
    campusCompaniesActive: number;
    /** Null until the upstream API exposes the true job count. */
    campusJobsActive: number | null;
    campusJobsNew7d: number;
  };
  timeline: Array<{
    company: string;
    slug: string | null;
    industry: string | null;
    phases: Array<{
      season: string;
      phase: string;
      startDate: string | null;
      endDate: string | null;
      officialUrl: string | null;
      confidence: 'high' | 'medium' | 'low';
      note: string | null;
    }>;
    campusActive: number;
    campusNew7d: number;
  }>;
  recentCampusJobs: RecentCampusJob[];
}

interface SearchData {
  query: Record<string, unknown>;
  jobs: Job[];
  upstreamTotal: number;
  upstreamTotalScope: 'all_dates';
  scanned: number;
  matchedInScannedSet: number;
  returned: number;
  nextOffset: number | null;
  offsetIgnored: boolean;
  dateFilter: {
    requestedDays: number;
    windowStart: string;
    coverage: 'complete' | 'partial';
    coverageBasis: 'all_upstream_scanned' | 'bounded_created_at_scan';
    scannedOldestAt: string | null;
    excludedUnknownDate: number;
  } | null;
}

const LOCATION_CAP = 8;
const UNFILTERED_COMPANY_LIMIT = 15;

/** Internship postings are stored under campus; the upstream database never contains "intern". */
function applyRecruitmentType(value: 'social' | 'campus' | 'intern' | undefined): 'social' | 'campus' | undefined {
  if (value === 'intern') return 'campus';
  return value;
}

function isoOrNull(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function officialUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

// siteUrl is derived, never invented: the upstream id/slug is interpolated into a URL, so only a
// canonical shape qualifies (hex-and-dashes UUID; lowercase slug). Anything else omits the field
// rather than guessing a path or letting path/query fragments leak into the link.
const JOB_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const COMPANY_SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

function jobSiteUrl(id: unknown): string | undefined {
  return typeof id === 'string' && JOB_UUID_RE.test(id)
    ? `${SITE_BASE_URL}/job/${id}?utm_source=${mcpUtmSource()}`
    : undefined;
}

function companySiteUrl(slug: unknown): string | undefined {
  return typeof slug === 'string' && COMPANY_SLUG_RE.test(slug)
    ? `${SITE_BASE_URL}/company/${slug}?utm_source=${mcpUtmSource()}`
    : undefined;
}

function mapSource(job: UpstreamJob | UpstreamJobDetail): Source {
  const detail = job as UpstreamJobDetail;
  return {
    officialUrl: officialUrl(job.source_url ?? detail.sourceUrl),
    sourceName: job.source_name ?? detail.sourceName ?? '公司招聘官网',
    // Detail responses historically omitted source_posted_at; accept the camelCase alias once
    // the upstream detail ships it.
    publishedAt: isoOrNull(job.source_posted_at ?? detail.sourcePostedAt),
    firstSeenAt: isoOrNull(job.posted_at ?? detail.postedAt),
    urlDowngradedToListing: Boolean(job.source_url_downgraded_at),
  };
}

function mapJob(job: UpstreamJob): Job {
  const siteUrl = jobSiteUrl(job.id);
  return {
    id: job.id,
    title: job.title,
    company: job.company,
    companySlug: job.company_slug ?? null,
    location: job.location || '',
    category: job.category ?? null,
    subcategory: job.subcategory ?? null,
    recruitmentType: job.recruitment_type ?? null,
    skills: Array.isArray(job.skills) ? job.skills : [],
    experienceRequired: job.experience_required ?? null,
    educationRequired: job.education_required ?? null,
    source: mapSource(job),
    ...(siteUrl ? { siteUrl } : {}),
  };
}

function meta(now: Date, kind: 'jobs' | 'exam' = 'jobs') {
  const exam = kind === 'exam';
  return {
    retrievedAt: now.toISOString(),
    dataSource: exam ? EXAM_DATA_SOURCE : DATA_SOURCE,
    refresh: exam ? EXAM_DATA_REFRESH : DATA_REFRESH,
    brand: {
      name: BRAND_NAME,
      nameEn: BRAND_NAME_EN,
      siteUrl: brandSiteUrl(),
      jobsUrl: brandJobsUrl(),
      ...(exam ? { examsUrl: brandExamsUrl(), matchUrl: brandMatchUrl() } : {}),
      attribution: BRAND_ATTRIBUTION,
    },
  };
}

function instructions(...extra: string[]): string[] {
  return [...BASE_AGENT_INSTRUCTIONS, ...extra];
}

export async function searchJobs(
  input: SearchJobsInput,
  gateway: JobsGateway,
  now: () => Date = () => new Date(),
): Promise<ToolEnvelope<SearchData>> {
  const current = now();
  const appliedRecruitmentType = applyRecruitmentType(input.recruitmentType);
  // postedWithinDays 的有界扫描（最多 100 条 newest-created）依赖上游"最新爬取"排序，
  // 因此该模式强制 latest；其余情况默认 default（发布时间优先，与站内一致）。
  const appliedSort = input.postedWithinDays ? 'latest' : (input.sort ?? 'default');
  const sortForcedByDateFilter = input.postedWithinDays !== undefined && input.sort !== 'latest';
  const offsetIgnored = input.postedWithinDays !== undefined && input.offset !== 0;
  const result = await gateway.listJobs({
    jobTitle: input.query,
    location: input.city,
    companyName: input.company,
    recruitmentType: appliedRecruitmentType,
    limit: input.postedWithinDays ? DATE_SCAN_LIMIT : input.limit,
    offset: offsetIgnored ? 0 : input.offset,
    sort: appliedSort,
  });
  const queryLower = input.query?.toLowerCase();
  const mapped = result.jobs.map((job) => {
    const base = mapJob(job);
    return queryLower === undefined
      ? base
      : { ...base, titleMatchedQuery: base.title.toLowerCase().includes(queryLower) };
  });
  let candidates = mapped;
  let dateFilter: SearchData['dateFilter'] = null;
  let excludedUnknownDate = 0;

  if (input.postedWithinDays) {
    const cutoffTime = current.getTime() - input.postedWithinDays * 86_400_000;
    candidates = mapped.filter((job) => {
      const date = job.source.publishedAt ?? job.source.firstSeenAt;
      if (!date) {
        excludedUnknownDate++;
        return false;
      }
      return Date.parse(date) >= cutoffTime;
    });
    const scannedDates = mapped
      .map((job) => job.source.publishedAt ?? job.source.firstSeenAt)
      .filter((date): date is string => date !== null)
      .map((date) => Date.parse(date))
      .filter((time) => Number.isFinite(time));
    const scannedOldestAt = scannedDates.length
      ? new Date(Math.min(...scannedDates)).toISOString()
      : null;
    // Upstream latest ordering is by created_at while the date window reads publication/first-seen
    // time. "The last scanned record is old" therefore cannot prove full coverage; only a scan of
    // every upstream record can.
    const scannedAll = result.jobs.length >= result.total;
    dateFilter = {
      requestedDays: input.postedWithinDays,
      windowStart: new Date(cutoffTime).toISOString(),
      coverage: scannedAll ? 'complete' : 'partial',
      coverageBasis: scannedAll ? 'all_upstream_scanned' : 'bounded_created_at_scan',
      scannedOldestAt,
      excludedUnknownDate,
    };
  }

  const jobs = candidates.slice(0, input.limit);
  const nextOffset = input.postedWithinDays === undefined && input.offset + result.jobs.length < result.total
    ? input.offset + result.jobs.length
    : null;
  const data: SearchData = {
    query: {
      ...(input.query ? { title: input.query } : {}),
      ...(input.city ? { city: input.city } : {}),
      ...(input.company ? { company: input.company } : {}),
      ...(input.recruitmentType ? { recruitmentTypeRequested: input.recruitmentType } : {}),
      ...(appliedRecruitmentType ? { recruitmentTypeApplied: appliedRecruitmentType } : {}),
      sortApplied: appliedSort,
    },
    jobs,
    upstreamTotal: result.total,
    upstreamTotalScope: 'all_dates',
    scanned: result.jobs.length,
    matchedInScannedSet: candidates.length,
    returned: jobs.length,
    nextOffset,
    offsetIgnored,
    dateFilter,
  };
  const partial = dateFilter?.coverage === 'partial';
  const titleMismatch = queryLower !== undefined && jobs.some((job) => job.titleMatchedQuery === false);
  // Without server-side scan metadata, "no upstream rows" and "filters too narrow" collapse into the
  // same empty response; only the date-filter case can separate being out of the window from absent
  // data, so the other cases state the ambiguity instead of guessing.
  let emptyCode: 'NO_UPSTREAM_DATA' | 'NO_MATCHING_JOBS' | 'NO_JOBS_IN_DATE_RANGE' = 'NO_MATCHING_JOBS';
  if (jobs.length === 0) {
    if (input.postedWithinDays && result.jobs.length > 0) emptyCode = 'NO_JOBS_IN_DATE_RANGE';
    else if (result.total > 0) emptyCode = 'NO_MATCHING_JOBS';
    else emptyCode = 'NO_UPSTREAM_DATA';
  }
  const emptyMessage = {
    NO_UPSTREAM_DATA: 'The upstream dataset returned no records for these filters.',
    NO_MATCHING_JOBS: 'No active jobs matched the supplied filters; they may be too narrow or the offset may be beyond the result set.',
    NO_JOBS_IN_DATE_RANGE: 'No matching jobs were found in the requested date window within the scanned set.',
  }[emptyCode];
  const extra = [
    'upstreamTotal counts every upstream match before postedWithinDays; never present it as the number of jobs inside the date window.',
    ...(offsetIgnored ? ['offset was ignored because date-filtered results do not support pagination.'] : []),
    ...(sortForcedByDateFilter ? ['sort was forced to "latest" (crawl time) because postedWithinDays scans the newest-created upstream records; ordering by official publication time is unavailable in this mode.'] : []),
    ...(partial ? ['Date-filtered coverage is partial; never describe these results as exhaustive.'] : []),
    ...(titleMismatch ? ['Some returned jobs matched outside the title; do not present upstreamTotal as the exact count of the requested role.'] : []),
    ...(jobs.length === 0 ? [emptyMessage, 'Do not fabricate alternatives. Suggest broadening the title keyword, removing filters, or checking list_companies.'] : []),
  ];
  return {
    contractVersion: CONTRACT_VERSION,
    status: jobs.length ? 'ok' : 'no_results',
    data,
    meta: meta(current),
    ...(jobs.length === 0 ? { reason: { code: emptyCode, message: emptyMessage } } : {}),
    agentInstructions: instructions(...extra),
  };
}

export async function getJobDetail(
  input: JobIdInput,
  gateway: JobsGateway,
  now: () => Date = () => new Date(),
): Promise<ToolEnvelope<{ job: JobDetail | null }>> {
  const job = await gateway.getJobDetail(input.id);
  const current = now();
  if (!job) {
    return {
      contractVersion: CONTRACT_VERSION,
      status: 'no_results' as const,
      data: { job: null },
      meta: meta(current),
      reason: { code: 'JOB_NOT_FOUND_OR_DELISTED', message: 'The job does not exist or is no longer active. Do not reconstruct it from memory.' },
      agentInstructions: instructions('Tell the user the posting is unavailable and suggest a fresh search_jobs call.'),
    };
  }
  const base = mapJob(job);
  const data = {
    job: {
      ...base,
      companySlug: job.companySlug ?? base.companySlug,
      // Recruitment type and official publication time are not returned by older detail builds;
      // accept the camelCase aliases and let search_jobs metadata fill the gap.
      recruitmentType: job.recruitment_type ?? job.recruitmentType ?? base.recruitmentType,
      experienceRequired: job.experienceRequired ?? base.experienceRequired,
      educationRequired: job.educationRequired ?? base.educationRequired,
      description: job.description ?? '',
      salaryMin: job.salaryMin ?? null,
      salaryMax: job.salaryMax ?? null,
      responsibilities: typeof job.responsibilities === 'string' && job.responsibilities ? job.responsibilities : null,
      requirements: typeof job.requirements === 'string' && job.requirements ? job.requirements : null,
      majorRequirements: typeof job.major_requirements === 'string' && job.major_requirements ? job.major_requirements : null,
      source: mapSource(job),
    },
  };
  const missing = [
    data.job.source.publishedAt === null ? 'official publication time' : null,
    data.job.recruitmentType === null ? 'recruitment type' : null,
  ].filter((value): value is string => value !== null);
  const extra = [
    ...(missing.length
      ? [`This detail response does not carry ${missing.join(' and ')} (null or absent). Null is not evidence of a missing value; preserve and merge metadata from the search_jobs record with the same id.`]
      : []),
    'responsibilities, requirements and majorRequirements are verbatim official-page sections; null means the page does not publish that section, not that no requirement applies. Never infer requirements the page does not state.',
  ];
  return {
    contractVersion: CONTRACT_VERSION,
    status: 'ok' as const,
    data,
    meta: meta(current),
    agentInstructions: instructions(...extra),
  };
}

export async function listCompanies(
  input: ListCompaniesInput,
  gateway: JobsGateway,
  now: () => Date = () => new Date(),
): Promise<ToolEnvelope<CompaniesData>> {
  const appliedRecruitmentType = applyRecruitmentType(input.recruitmentType);
  const companies = await gateway.listCompanies({
    jobTitle: input.query,
    location: input.city,
    recruitmentType: appliedRecruitmentType,
  });
  const mapped = companies.map((company) => {
    const siteUrl = companySiteUrl(company.slug);
    const rawLocations = Array.isArray(company.locations) ? company.locations : [];
    // Bounded work: sorting tens of thousands of store-name "locations" is unnecessary when only
    // the first few are returned. Upstream order is preserved; the slice is then sorted for stable output.
    const sortedLocations = rawLocations.slice(0, LOCATION_CAP).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
    return {
      name: company.company,
      slug: company.slug,
      companyType: company.company_type,
      activeJobCount: company.job_count,
      locations: sortedLocations,
      locationsCount: rawLocations.length,
      locationsTruncated: rawLocations.length > LOCATION_CAP,
      ...(siteUrl ? { siteUrl } : {}),
    };
  });
  const hasFilter = Boolean(input.query || input.city || input.recruitmentType);
  const limitApplied = hasFilter ? input.limit : Math.min(input.limit, UNFILTERED_COMPANY_LIMIT);
  const unfilteredLimitCapped = !hasFilter && input.limit > limitApplied;
  const current = now();
  const extra = [
    'Use search_jobs with the company field to retrieve actual postings; never infer postings from activeJobCount.',
    `Each company lists at most ${LOCATION_CAP} locations plus locationsCount; locations reflect only the current filter set and are not a city dictionary.`,
    ...(unfilteredLimitCapped ? [`An unfiltered company listing was capped at ${limitApplied} companies; add city, query or recruitmentType for deeper coverage.`] : []),
    ...(input.recruitmentType === 'intern' ? ['Internship postings are stored under campus; recruitmentType=intern was applied as campus and does not guarantee only internship roles.'] : []),
  ];
  return {
    contractVersion: CONTRACT_VERSION,
    status: mapped.length ? 'ok' as const : 'no_results' as const,
    data: {
      companies: mapped.slice(0, limitApplied),
      total: mapped.length,
      returned: Math.min(mapped.length, limitApplied),
      limitApplied,
      unfilteredLimitCapped,
      ...(input.recruitmentType ? { recruitmentTypeRequested: input.recruitmentType } : {}),
      ...(appliedRecruitmentType ? { recruitmentTypeApplied: appliedRecruitmentType } : {}),
    },
    meta: meta(current),
    ...(mapped.length === 0 ? { reason: { code: 'NO_MATCHING_COMPANIES', message: 'No companies matched the supplied filters.' } } : {}),
    agentInstructions: instructions(...extra),
  };
}

export async function getCampusTimeline(
  gateway: JobsGateway,
  now: () => Date = () => new Date(),
): Promise<ToolEnvelope<CampusTimelineData>> {
  const timeline = await gateway.getCampusTimeline();
  const current = now();
  const rawTotals = timeline.totals;
  const hasCompanyCount = typeof rawTotals.campusCompaniesActive === 'number';
  const campusCompaniesActive = typeof rawTotals.campusCompaniesActive === 'number'
    ? rawTotals.campusCompaniesActive
    : rawTotals.campusJobsActive;
  const recentCampusJobs = (timeline.recentCampusJobs ?? []).map((job) => {
    const siteUrl = jobSiteUrl(job.id);
    return {
      id: job.id,
      title: job.title,
      company: job.company,
      location: job.location || '',
      postedAt: isoOrNull(job.postedAt),
      ...(siteUrl ? { siteUrl } : {}),
    };
  });
  const data: CampusTimelineData = {
    asOf: timeline.asOf,
    year: timeline.year,
    timelineAvailable: timeline.timeline.length > 0,
    totals: {
      timelineCompanies: timeline.totals.timelineCompanies,
      campusCompaniesActive,
      campusJobsActive: hasCompanyCount ? (rawTotals.campusJobsActive ?? null) : null,
      campusJobsNew7d: timeline.totals.campusJobsNew7d,
    },
    timeline: timeline.timeline.map((company) => ({
      ...company,
      phases: company.phases.map((phase) => ({
        season: phase.season,
        ...(phase.batch ? { batch: phase.batch } : {}),
        phase: phase.phase,
        startDate: phase.startDate,
        endDate: phase.endDate,
        officialUrl: officialUrl(phase.sourceUrl),
        confidence: phase.confidence,
        note: phase.note,
      })),
    })),
    recentCampusJobs,
  };
  const timelineAvailable = data.timelineAvailable;
  const status = timelineAvailable || recentCampusJobs.length ? 'ok' as const : 'no_results' as const;
  const extra = [
    'Respect each phase confidence value and do not infer missing application dates.',
    "Phases with confidence 'low' are aggregated from job-level deadlines, not an official application window; present them as estimates and never as the company's announced schedule.",
    "Phases with confidence 'medium' are copied by a language model from the posting text, not read from an official announcement field; present them as text-derived and tell the user to confirm on the official page.",
    ...(timelineAvailable ? [] : [
      'No campus schedule records exist. The recentCampusJobs list contains active postings only, without application dates; call get_job_detail to obtain an officialUrl.',
    ]),
  ];
  return {
    contractVersion: CONTRACT_VERSION,
    status,
    data,
    meta: meta(current),
    ...(timelineAvailable ? {} : {
      reason: {
        code: 'NO_CAMPUS_TIMELINE_DATA',
        message: recentCampusJobs.length
          ? 'No campus timeline records are available; recentCampusJobs are active postings without dates.'
          : 'No campus timeline records are currently available.',
      },
    }),
    agentInstructions: instructions(...extra),
  };
}

export async function executeTool<T>(
  operation: () => Promise<ToolEnvelope<T>>,
  now: () => Date = () => new Date(),
  kind: 'jobs' | 'exam' = 'jobs',
): Promise<ToolEnvelope<T>> {
  try {
    return await operation();
  } catch (error) {
    const apiError = error instanceof ApiError
      ? error
      : new ApiError('INTERNAL_ERROR', 'The MCP tool could not complete the request.', false);
    const extra = apiError.code === 'REGISTRATION_REQUIRED'
      ? ['The anonymous daily allowance is exhausted. Tell the user in their language, share the link in error.registerUrl to sign in for a higher allowance, and do not retry this call today.']
      : apiError.code === 'ACCESS_DENIED'
        ? ['This caller is blocked for policy reasons. Say it is not a temporary outage and do not retry.']
        : apiError.code === 'EMPTY_CRITERIA'
          ? ['At least one matching criterion (education, major, politicalStatus, grassrootsYears or householdProvince) must be supplied. Ask the user for one; do not guess criteria.']
          : [kind === 'exam'
            ? 'Report the tool failure honestly. Do not substitute remembered or fabricated notice data.'
            : 'Report the tool failure honestly. Do not substitute remembered or fabricated job data.'];
    return {
      contractVersion: CONTRACT_VERSION,
      status: 'error',
      data: null,
      meta: meta(now(), kind),
      error: {
        code: apiError.code,
        message: apiError.message,
        retryable: apiError.retryable,
        ...(apiError.registerUrl ? { registerUrl: apiError.registerUrl } : {}),
      },
      agentInstructions: instructions(...extra),
    };
  }
}

// ---- 招考公告（exam notices，契约 2.5.0）----

const EXAM_TYPES = new Set(['civil_national', 'civil_provincial', 'public_institution', 'teacher', 'medical', 'sanzhi', 'xuandiao', 'linxuan', 'military_civilian', 'other']);
const EXAM_STAGES = new Set(['published', 'upcoming', 'apply_open', 'apply_closed', 'exam_done', 'archived', 'delisted']);
const EXAM_FILTER_STAGES = new Set(['published', 'upcoming', 'apply_open', 'apply_closed', 'exam_done']);

interface ExamNotice {
  id: string;
  title: string;
  examType: string;
  examTypeLabel: string;
  province: string | null;
  city: string | null;
  organizer: string | null;
  recruitCount: number | null;
  recruitCountSource: string | null;
  sourcePostedAt: string | null;
  applyStartAt: string | null;
  applyEndAt: string | null;
  admitCardAt: string | null;
  writtenExamAt: string | null;
  interviewAt: string | null;
  stage: string;
  daysLeft: number | null;
  summaryShort: string | null;
  source: { officialUrl: string | null; sourceName: string };
  sourceCount: number;
  siteUrl?: string;
  applyUrl: string | null;
  positionsCount: number;
  timePrecision: Record<string, string>;
  qualityFlags: string[];
  noticeKind: string | null;
  campaignId: string | null;
  campaignStage: string | null;
  applicantCount: number | null;
  applicantCountLabel: string | null;
  competitionRatio: number | null;
}

interface ExamNoticeDetail extends ExamNotice {
  status: string;
  bodyPolicy: string;
  bodyText: string | null;
  bodyExcerpt: string | null;
  timeline: Array<{ key: string; label: string; at: string | null; precision: string }>;
  attachments: Array<{ url: string; name: string | null; kind: string }>;
  eligibility: Record<string, unknown> | null;
  otherSources: Array<{ id: string; sourceName: string; sourceUrl: string; siteUrl?: string }>;
  consultPhones: string[];
  interviewList: Array<{ department: string | null; positionName: string | null; headcount: number | null; interviewCount: number | null; interviewTime: string | null }>;
  interviewSummary: { positions: number; headcount: number; candidates: number } | null;
  relatedNotice: { id: string; title: string; sourceUrl: string | null; recruitCount: number | null; applyEndAt: string | null; writtenExamAt: string | null } | null;
  referencedNotices: Array<{ id: string; title: string; sourceUrl: string | null; siteUrl?: string; province: string | null; examTypeLabel: string | null; sourceName: string; sourcePostedAt: string | null }>;
  campaign: {
    id: string;
    title: string;
    status: string;
    examType: string | null;
    province: string | null;
    entries: Array<{ id: string; title: string; stage: string; stageLabel: string; noticeKind: string | null; sourceName: string | null; sourceUrl: string | null; siteUrl?: string; postedAt: string | null; isSelf: boolean }>;
    missingStages: Array<{ stage: string; stageLabel: string }>;
  } | null;
  contentUpdatedAt: string | null;
  lastSeenAt: string | null;
}

interface ExamSearchData {
  query: {
    examTypeApplied: string | null;
    province: string | null;
    city: string | null;
    stageApplied: string;
    sortApplied: 'deadline' | 'latest' | 'relevance';
    q: string | null;
  };
  notices: ExamNotice[];
  total: number;
  returned: number;
  nextOffset: number | null;
  stale: boolean;
}

function examSiteUrl(id: unknown): string | undefined {
  return typeof id === 'string' && JOB_UUID_RE.test(id)
    ? `${SITE_BASE_URL}/exams/${id}?utm_source=${mcpUtmSource()}`
    : undefined;
}

function countOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function mapExamNotice(n: UpstreamExamNotice): ExamNotice {
  const siteUrl = examSiteUrl(n.id);
  const examType = EXAM_TYPES.has(n.examType) ? n.examType : 'other';
  return {
    id: n.id,
    title: n.title,
    examType,
    examTypeLabel: n.examTypeLabel || examType,
    province: n.province ?? null,
    city: n.city ?? null,
    organizer: n.organizer ?? null,
    recruitCount: countOrNull(n.recruitCount),
    recruitCountSource: (['body', 'positions_sum', 'llm', 'manual'] as string[]).includes(String(n.recruitCountSource))
      ? String(n.recruitCountSource) : null,
    sourcePostedAt: isoOrNull(n.sourcePostedAt),
    applyStartAt: isoOrNull(n.applyStartAt),
    applyEndAt: isoOrNull(n.applyEndAt),
    admitCardAt: isoOrNull(n.admitCardAt),
    writtenExamAt: isoOrNull(n.writtenExamAt),
    interviewAt: isoOrNull(n.interviewAt),
    stage: EXAM_STAGES.has(n.stage) ? n.stage : 'published',
    daysLeft: countOrNull(n.daysLeft),
    summaryShort: typeof n.summaryShort === 'string' ? n.summaryShort : null,
    source: { officialUrl: officialUrl(n.sourceUrl), sourceName: n.sourceName ?? '' },
    sourceCount: countOrNull(n.sourceCount) ?? 1,
    ...(siteUrl ? { siteUrl } : {}),
    applyUrl: officialUrl(n.applyUrl),
    positionsCount: countOrNull(n.positionsCount) ?? 0,
    timePrecision: n.timePrecision && typeof n.timePrecision === 'object' ? n.timePrecision : {},
    qualityFlags: Array.isArray(n.qualityFlags) ? n.qualityFlags.filter((f): f is string => typeof f === 'string') : [],
    noticeKind: typeof n.noticeKind === 'string' ? n.noticeKind : null,
    campaignId: typeof n.campaignId === 'string' ? n.campaignId : null,
    campaignStage: typeof n.campaignStage === 'string' ? n.campaignStage : null,
    applicantCount: countOrNull(n.applicantCount),
    applicantCountLabel: typeof n.applicantCountLabel === 'string' ? n.applicantCountLabel : null,
    competitionRatio: countOrNull(n.competitionRatio),
  };
}

const EXAM_AGENT_RULES = [
  'These are official government recruitment notices (公务员 / 事业单位招考). For every notice cite source.officialUrl and the Ruyuejian siteUrl, and quote applyEndAt / writtenExamAt / admitCardAt / interviewAt exactly as returned; never convert, round or infer dates. When timePrecision for a field is "date", only the day is official — do not state a time of day.',
  'stage, daysLeft, noticeKind, campaignId, campaignStage and competitionRatio are derived by Ruyuejian, not official fields; present them as such and tell the user to confirm on the official page. applicantCount and applicantCountLabel are shown ONLY when the notice itself publishes them; never estimate applicants or competition. Do not give application or eligibility advice, and do not state conditions the notice text does not contain; for eligibility questions point to the official notice and its consultation phones.',
];

function examInstructions(extra: string[] = []): string[] {
  return [...BASE_AGENT_INSTRUCTIONS, ...EXAM_AGENT_RULES, ...extra];
}

export async function searchExamNotices(
  input: SearchExamNoticesInput,
  gateway: JobsGateway,
  now: () => Date = () => new Date(),
): Promise<ToolEnvelope<ExamSearchData>> {
  const current = now();
  const stageApplied = EXAM_FILTER_STAGES.has(input.stage) ? input.stage : 'apply_open';
  // A free-text query defaults to relevance (Ruyuejian reranks by title match + trigram + semantic
  // recall); otherwise deadline order. Closed / finished stages always fall back to publication
  // order because the upcoming-deadline scan would silently drop everything there.
  const requestedSort: 'deadline' | 'latest' | 'relevance' = input.sort ?? (input.q ? 'relevance' : 'deadline');
  const sortApplied: 'deadline' | 'latest' | 'relevance' =
    stageApplied === 'apply_closed' || stageApplied === 'exam_done'
      ? requestedSort === 'relevance' ? 'relevance' : 'latest'
      : requestedSort;
  const limit = input.limit;
  const offset = input.offset;
  const list = await gateway.searchExamNotices({
    examType: input.examType,
    province: input.province,
    city: input.city,
    stage: stageApplied,
    q: input.q,
    sort: sortApplied,
    limit,
    offset,
  });
  const notices = (Array.isArray(list.items) ? list.items : []).map(mapExamNotice);
  const total = Number(list.total) || 0;
  const data: ExamSearchData = {
    query: {
      examTypeApplied: input.examType ?? null,
      province: input.province ?? null,
      city: input.city ?? null,
      stageApplied,
      sortApplied,
      q: input.q ?? null,
    },
    notices,
    total,
    returned: notices.length,
    nextOffset: list.hasMore && offset + notices.length < 500 ? offset + notices.length : null,
    stale: Boolean(list.stale),
  };
  const extra = [
    ...(notices.length ? [] : ['No notices matched. Say so plainly; do not widen the user\'s question silently or substitute remembered notices.']),
    ...(data.stale ? ['stale is true: some official sources have not refreshed on schedule, so tell the user times may lag the official page.'] : []),
    'Invite the user to browse more notices on 如约见 using meta.brand.examsUrl, and to check which positions they can apply for at meta.brand.matchUrl.',
  ];
  return {
    contractVersion: CONTRACT_VERSION,
    status: notices.length ? 'ok' as const : 'no_results' as const,
    data,
    meta: meta(current, 'exam'),
    ...(notices.length ? {} : {
      reason: {
        code: 'NO_EXAM_NOTICES',
        message: 'No official exam notices match the given filters at the moment.',
      },
    }),
    agentInstructions: examInstructions(extra),
  };
}

export async function getExamNotice(
  input: ExamNoticeIdInput,
  gateway: JobsGateway,
  now: () => Date = () => new Date(),
): Promise<ToolEnvelope<{ notice: ExamNoticeDetail | null }>> {
  const current = now();
  const detail = await gateway.getExamNotice(input.id);
  if (!detail) {
    return {
      contractVersion: CONTRACT_VERSION,
      status: 'no_results',
      data: { notice: null },
      meta: meta(current, 'exam'),
      reason: {
        code: 'EXAM_NOTICE_NOT_FOUND',
        message: 'No exam notice exists for this id (unknown, delisted or removed).',
      },
      agentInstructions: examInstructions(['The notice is unavailable. Say so; never reconstruct it from memory or from a search result.']),
    };
  }
  const notice: ExamNoticeDetail = {
    ...mapExamNotice(detail),
    status: detail.status ?? 'published',
    bodyPolicy: ['full', 'excerpt', 'link_only'].includes(detail.bodyPolicy) ? detail.bodyPolicy : 'link_only',
    bodyText: typeof detail.bodyText === 'string' ? detail.bodyText : null,
    bodyExcerpt: typeof detail.bodyExcerpt === 'string' ? detail.bodyExcerpt : null,
    timeline: Array.isArray(detail.timeline) ? detail.timeline.map((t) => ({ key: t.key, label: t.label, at: isoOrNull(t.at), precision: t.precision || 'date' })) : [],
    attachments: Array.isArray(detail.attachments)
      ? detail.attachments.map((a) => ({ url: a.url, name: a.name ?? null, kind: a.kind || 'other' }))
      : [],
    eligibility: detail.eligibility && typeof detail.eligibility === 'object' ? detail.eligibility : null,
    otherSources: Array.isArray(detail.otherSources)
      ? detail.otherSources.map((o) => ({ id: o.id, sourceName: o.sourceName, sourceUrl: o.sourceUrl, ...(examSiteUrl(o.id) ? { siteUrl: examSiteUrl(o.id) } : {}) }))
      : [],
    consultPhones: Array.isArray(detail.consultPhones) ? detail.consultPhones.filter((p): p is string => typeof p === 'string') : [],
    interviewList: Array.isArray(detail.interviewList)
      ? detail.interviewList.map((r) => ({
        department: typeof r?.department === 'string' ? r.department : null,
        positionName: typeof r?.positionName === 'string' ? r.positionName : null,
        headcount: countOrNull(r?.headcount),
        interviewCount: countOrNull(r?.interviewCount),
        interviewTime: textOrNull(r?.interviewTime),
      }))
      : [],
    interviewSummary: detail.interviewSummary && typeof detail.interviewSummary === 'object'
      ? {
        positions: countOrNull(detail.interviewSummary.positions) ?? 0,
        headcount: countOrNull(detail.interviewSummary.headcount) ?? 0,
        candidates: countOrNull(detail.interviewSummary.candidates) ?? 0,
      }
      : null,
    relatedNotice: detail.relatedNotice && typeof detail.relatedNotice === 'object' && typeof detail.relatedNotice.id === 'string'
      ? {
        id: detail.relatedNotice.id,
        title: typeof detail.relatedNotice.title === 'string' ? detail.relatedNotice.title : '',
        sourceUrl: officialUrl(detail.relatedNotice.sourceUrl),
        recruitCount: countOrNull(detail.relatedNotice.recruitCount),
        applyEndAt: isoOrNull(detail.relatedNotice.applyEndAt),
        writtenExamAt: isoOrNull(detail.relatedNotice.writtenExamAt),
      }
      : null,
    referencedNotices: Array.isArray(detail.referencedNotices)
      ? detail.referencedNotices
        .filter((n) => n && typeof n.id === 'string' && typeof n.title === 'string')
        .map((n) => ({
          id: n.id,
          title: n.title,
          sourceUrl: officialUrl(n.sourceUrl),
          ...(examSiteUrl(n.id) ? { siteUrl: examSiteUrl(n.id) } : {}),
          province: typeof n.province === 'string' ? n.province : null,
          examTypeLabel: typeof n.examTypeLabel === 'string' ? n.examTypeLabel : null,
          sourceName: typeof n.sourceName === 'string' ? n.sourceName : '',
          sourcePostedAt: isoOrNull(n.sourcePostedAt),
        }))
      : [],
    campaign: detail.campaign && typeof detail.campaign === 'object' && typeof detail.campaign.id === 'string'
      ? {
        id: detail.campaign.id,
        title: typeof detail.campaign.title === 'string' ? detail.campaign.title : '',
        status: typeof detail.campaign.status === 'string' ? detail.campaign.status : '',
        examType: typeof detail.campaign.examType === 'string' ? detail.campaign.examType : null,
        province: typeof detail.campaign.province === 'string' ? detail.campaign.province : null,
        entries: Array.isArray(detail.campaign.entries)
          ? detail.campaign.entries
            .filter((e) => e && typeof e.id === 'string')
            .map((e) => ({
              id: e.id,
              title: typeof e.title === 'string' ? e.title : '',
              stage: typeof e.stage === 'string' ? e.stage : 'other',
              stageLabel: typeof e.stageLabel === 'string' ? e.stageLabel : '',
              noticeKind: typeof e.noticeKind === 'string' ? e.noticeKind : null,
              sourceName: typeof e.sourceName === 'string' ? e.sourceName : null,
              sourceUrl: officialUrl(e.sourceUrl),
              ...(examSiteUrl(e.id) ? { siteUrl: examSiteUrl(e.id) } : {}),
              postedAt: isoOrNull(e.postedAt),
              isSelf: Boolean(e.isSelf),
            }))
          : [],
        missingStages: Array.isArray(detail.campaign.missingStages)
          ? detail.campaign.missingStages
            .filter((s) => s && typeof s.stage === 'string')
            .map((s) => ({ stage: s.stage, stageLabel: typeof s.stageLabel === 'string' ? s.stageLabel : '' }))
          : [],
      }
      : null,
    contentUpdatedAt: isoOrNull(detail.contentUpdatedAt),
    lastSeenAt: isoOrNull(detail.lastSeenAt),
  };
  const extra = [
    ...(notice.status === 'delisted' ? ['The notice was delisted: only the title and source remain. Tell the user and do not describe its former content.'] : []),
    ...(notice.bodyPolicy === 'link_only' ? ['The source allows a link only (bodyPolicy link_only): do not paraphrase or quote the notice body; share source.officialUrl.'] : []),
    ...(notice.qualityFlags.length ? [`qualityFlags ${notice.qualityFlags.join(', ')}: flagged fields are not verified; tell the user to rely on the official page for them.`] : []),
    'Quote the timeline dates exactly as returned and keep null dates null; eligibility is aggregated from the position table and is not an official eligibility statement.',
    ...(notice.interviewList.length ? ['interviewList/interviewSummary come from the notice\'s published interview list; quote names, counts and times as returned.'] : []),
    ...(notice.relatedNotice ? ['relatedNotice is a conservatively matched earlier announcement of the same cycle, not a relation stated by this notice; present it as related, never as official.'] : []),
    ...(notice.referencedNotices.length ? ['referencedNotices are other Ruyuejian notices whose full title appears verbatim in this notice body; link them via siteUrl and cite sourceUrl when present.'] : []),
    ...(notice.campaign ? ['campaign is the Ruyuejian topical timeline for this notice series; missingStages were not collected yet — say so and never fill them from memory.'] : []),
  ];
  return {
    contractVersion: CONTRACT_VERSION,
    status: 'ok',
    data: { notice },
    meta: meta(current, 'exam'),
    agentInstructions: examInstructions(extra),
  };
}

// ---- 招考匹配（「我能报吗」，契约 2.5.0）----

type MatchVerdict = 'ok' | 'no' | 'review';

interface MatchDimension {
  dim: string;
  label: string;
  verdict: MatchVerdict;
  requirement: string | null;
  note: string;
}

interface MatchedPosition {
  id: string;
  positionCode: string | null;
  department: string | null;
  positionName: string | null;
  region: string | null;
  headcount: number | null;
  education: string | null;
  major: string | null;
  politicalStatus: string | null;
  grassrootsYears: string | null;
  otherRequirements: string | null;
  consultPhone: string | null;
  ocrLowConfidence: boolean;
  verdict: MatchVerdict;
  verdictLabel: string;
  dims: MatchDimension[];
}

interface MatchData {
  summary: {
    okPositions: number;
    reviewPositions: number;
    noticesWithOk: number;
    noticesScanned: number;
    positionsScanned: number;
    truncated: boolean;
    scope: 'open' | 'all';
    majorInput: string | null;
    major: {
      code: string;
      name: string;
      catalog: string;
      year: number;
      level: string;
      discipline: { code: string; name: string } | null;
      category: { code: string; name: string } | null;
    } | null;
    majorSuggestions: string[];
    disclaimer: string;
  };
  groups: Array<{
    notice: {
      id: string;
      title: string;
      examTypeLabel: string;
      province: string | null;
      city: string | null;
      stage: string;
      applyStartAt: string | null;
      applyEndAt: string | null;
      writtenExamAt: string | null;
      daysLeft: number | null;
      organizer: string | null;
      source: { officialUrl: string | null; sourceName: string };
      siteUrl?: string;
      consultPhones: string[];
    };
    counts: { total: number; ok: number; review: number; no: number };
    positions: MatchedPosition[];
    positionsTotal: number;
    positionsHasMore: boolean;
  }>;
  total: number;
  hasMore: boolean;
  generatedAt: string;
}

const MATCH_FALLBACK_DISCLAIMER = '按职位表字面条件初筛，不构成报考建议；「需核对」与「可报」均以公告原文和招录机关答复为准。';

function verdictOf(value: unknown): MatchVerdict {
  return value === 'ok' || value === 'no' || value === 'review' ? value : 'review';
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function mapMatchedPosition(p: UpstreamMatchedPosition): MatchedPosition {
  return {
    id: p.id,
    positionCode: textOrNull(p.positionCode),
    department: textOrNull(p.department),
    positionName: textOrNull(p.positionName),
    region: textOrNull(p.region),
    headcount: countOrNull(p.headcount),
    education: textOrNull(p.education),
    major: textOrNull(p.major),
    politicalStatus: textOrNull(p.politicalStatus),
    grassrootsYears: textOrNull(p.grassrootsYears),
    otherRequirements: textOrNull(p.otherRequirements),
    consultPhone: textOrNull(p.consultPhone),
    ocrLowConfidence: Boolean(p.ocrLowConfidence),
    verdict: verdictOf(p.verdict),
    verdictLabel: typeof p.verdictLabel === 'string' && p.verdictLabel ? p.verdictLabel : ({ ok: '可报', no: '不可报', review: '需核对' } as const)[verdictOf(p.verdict)],
    dims: Array.isArray(p.dims)
      ? p.dims.map((d) => ({
        dim: typeof d?.dim === 'string' ? d.dim : '',
        label: typeof d?.label === 'string' ? d.label : '',
        verdict: verdictOf(d?.verdict),
        requirement: textOrNull(d?.requirement),
        note: typeof d?.note === 'string' ? d.note : '',
      }))
      : [],
  };
}

export async function matchExamPositions(
  input: MatchExamPositionsInput,
  gateway: JobsGateway,
  now: () => Date = () => new Date(),
): Promise<ToolEnvelope<MatchData>> {
  const current = now();
  if (
    !input.education && !input.major && !input.politicalStatus
    && input.grassrootsYears === undefined && !input.householdProvince
  ) {
    throw new ApiError('EMPTY_CRITERIA', 'At least one matching criterion (education, major, politicalStatus, grassrootsYears or householdProvince) is required.', false);
  }
  const result = await gateway.matchExamPositions({
    education: input.education,
    major: input.major,
    politicalStatus: input.politicalStatus,
    grassrootsYears: input.grassrootsYears,
    householdProvince: input.householdProvince,
    scope: input.scope,
    limit: input.limit,
    offset: input.offset,
    positionsLimit: input.positionsLimit,
  });
  const groups = (Array.isArray(result.groups) ? result.groups : []).map((g) => {
    const siteUrl = examSiteUrl(g.notice?.id);
    return {
      notice: {
        id: typeof g.notice?.id === 'string' ? g.notice.id : '',
        title: typeof g.notice?.title === 'string' ? g.notice.title : '',
        examTypeLabel: typeof g.notice?.examTypeLabel === 'string' ? g.notice.examTypeLabel : '',
        province: textOrNull(g.notice?.province),
        city: textOrNull(g.notice?.city),
        stage: typeof g.notice?.stage === 'string' ? g.notice.stage : 'published',
        applyStartAt: isoOrNull(g.notice?.applyStartAt),
        applyEndAt: isoOrNull(g.notice?.applyEndAt),
        writtenExamAt: isoOrNull(g.notice?.writtenExamAt),
        daysLeft: countOrNull(g.notice?.daysLeft),
        organizer: textOrNull(g.notice?.organizer),
        source: { officialUrl: officialUrl(g.notice?.sourceUrl), sourceName: typeof g.notice?.sourceName === 'string' ? g.notice.sourceName : '' },
        ...(siteUrl ? { siteUrl } : {}),
        consultPhones: Array.isArray(g.notice?.consultPhones) ? g.notice.consultPhones.filter((p): p is string => typeof p === 'string') : [],
      },
      counts: {
        total: countOrNull(g.counts?.total) ?? 0,
        ok: countOrNull(g.counts?.ok) ?? 0,
        review: countOrNull(g.counts?.review) ?? 0,
        no: countOrNull(g.counts?.no) ?? 0,
      },
      positions: (Array.isArray(g.positions) ? g.positions : []).map(mapMatchedPosition),
      positionsTotal: countOrNull(g.positionsTotal) ?? 0,
      positionsHasMore: Boolean(g.positionsHasMore),
    };
  });
  const summary = result.summary;
  const data: MatchData = {
    summary: {
      okPositions: countOrNull(summary?.okPositions) ?? 0,
      reviewPositions: countOrNull(summary?.reviewPositions) ?? 0,
      noticesWithOk: countOrNull(summary?.noticesWithOk) ?? 0,
      noticesScanned: countOrNull(summary?.noticesScanned) ?? 0,
      positionsScanned: countOrNull(summary?.positionsScanned) ?? 0,
      truncated: Boolean(summary?.truncated),
      scope: summary?.scope === 'all' ? 'all' : 'open',
      majorInput: textOrNull(summary?.majorInput),
      major: summary?.major && typeof summary.major === 'object'
        ? {
          code: String(summary.major.code ?? ''),
          name: String(summary.major.name ?? ''),
          catalog: String(summary.major.catalog ?? ''),
          year: countOrNull(summary.major.year) ?? 0,
          level: String(summary.major.level ?? ''),
          discipline: summary.major.discipline && typeof summary.major.discipline === 'object'
            ? { code: String(summary.major.discipline.code ?? ''), name: String(summary.major.discipline.name ?? '') }
            : null,
          category: summary.major.category && typeof summary.major.category === 'object'
            ? { code: String(summary.major.category.code ?? ''), name: String(summary.major.category.name ?? '') }
            : null,
        }
        : null,
      majorSuggestions: Array.isArray(summary?.majorSuggestions) ? summary.majorSuggestions.filter((s): s is string => typeof s === 'string') : [],
      disclaimer: typeof summary?.disclaimer === 'string' && summary.disclaimer ? summary.disclaimer : MATCH_FALLBACK_DISCLAIMER,
    },
    groups,
    total: countOrNull(result.total) ?? 0,
    hasMore: Boolean(result.hasMore),
    generatedAt: typeof result.generatedAt === 'string' ? result.generatedAt : new Date().toISOString(),
  };
  const totalPositions = groups.reduce((sum, g) => sum + g.counts.total, 0);
  const extra = [
    'These are literal-condition pre-screens from official position tables (可报 / 不可报 / 需核对), not eligibility decisions or application advice. Always show summary.disclaimer, quote requirements verbatim, and tell the user that 可报 and 需核对 both require confirming the official notice and the recruiting authority (consultPhone / source.officialUrl).',
    ...(data.summary.majorSuggestions.length
      ? [`majorInput "${data.summary.majorInput}" did not resolve to an official catalog entry; present majorSuggestions as candidates and ask the user which one they mean. Never silently pick one or declare a verdict on an unresolved major.`]
      : []),
    ...(data.summary.major === null && data.summary.majorInput
      ? ['No official major was resolved, so the major dimension could only be reviewed manually; say so.']
      : []),
    ...(data.summary.truncated ? ['truncated is true: the scan hit the position cap, so counts are partial (lower bounds), not exhaustive.'] : []),
    ...(groups.length ? [] : ['No positions matched these criteria. Say so plainly; do not invent positions or widen criteria without asking.']),
    'The criteria you supplied were forwarded only to compute this response: Ruyuejian does not store them and you must not claim to remember or save them. Saving criteria for new-notice alerts requires signing in with separate consent on 如约见.',
    'Each group notice carries its siteUrl and source.officialUrl — cite both. Invite the user to browse all notices at meta.brand.examsUrl and try the matching page at meta.brand.matchUrl.',
  ];
  return {
    contractVersion: CONTRACT_VERSION,
    status: groups.length || totalPositions ? 'ok' : 'no_results',
    data,
    meta: meta(current, 'exam'),
    ...(groups.length || totalPositions ? {} : {
      reason: { code: 'NO_MATCHING_EXAM_POSITIONS', message: 'No positions matched the supplied criteria in the scanned notices.' },
    }),
    agentInstructions: examInstructions(extra),
  };
}
