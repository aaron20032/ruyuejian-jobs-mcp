import { ApiError, JobsGateway, UpstreamJob, UpstreamJobDetail } from './api.js';
import {
  BASE_AGENT_INSTRUCTIONS,
  BRAND_ATTRIBUTION,
  BRAND_NAME,
  BRAND_NAME_EN,
  CONTRACT_VERSION,
  DATA_REFRESH,
  DATA_SOURCE,
  DATE_SCAN_LIMIT,
  SITE_BASE_URL,
  ToolEnvelope,
  brandJobsUrl,
  brandSiteUrl,
  mcpUtmSource,
} from './contract.js';
import { JobIdInput, ListCompaniesInput, SearchJobsInput } from './schemas.js';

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

function meta(now: Date) {
  return {
    retrievedAt: now.toISOString(),
    dataSource: DATA_SOURCE,
    refresh: DATA_REFRESH,
    brand: {
      name: BRAND_NAME,
      nameEn: BRAND_NAME_EN,
      siteUrl: brandSiteUrl(),
      jobsUrl: brandJobsUrl(),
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
      source: mapSource(job),
    },
  };
  const missing = [
    data.job.source.publishedAt === null ? 'official publication time' : null,
    data.job.recruitmentType === null ? 'recruitment type' : null,
  ].filter((value): value is string => value !== null);
  const extra = missing.length
    ? [`This detail response does not carry ${missing.join(' and ')} (null or absent). Null is not evidence of a missing value; preserve and merge metadata from the search_jobs record with the same id.`]
    : [];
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

export async function executeTool<T>(operation: () => Promise<ToolEnvelope<T>>, now: () => Date = () => new Date()): Promise<ToolEnvelope<T>> {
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
        : ['Report the tool failure honestly. Do not substitute remembered or fabricated job data.'];
    return {
      contractVersion: CONTRACT_VERSION,
      status: 'error',
      data: null,
      meta: meta(now()),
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
