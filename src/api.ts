import { MAX_REQUESTS_PER_MINUTE, REGISTRATION_URL, SITE_BASE_URL, currentMcpSurface } from './contract.js';

// Canonical www host (apex ruyuejian.com 301-redirects every path to www; using the
// canonical host removes the redirect hop and the redirect dependency). Derived from the
// same origin that backs `siteUrl` so the two can never drift apart.
export const DEFAULT_API_BASE_URL = `${SITE_BASE_URL}/api`;

/**
 * Upstream calls per minute for this process's shared gateway. The 30/min default protects the backend
 * when a single client bursts, but a signed platform channel funnels many users through one process;
 * RUYUEJIAN_MCP_UPSTREAM_RATE_LIMIT raises the ceiling (clamped to sane bounds) so a channel can never
 * starve ordinary hosted callers. The anonymous per-caller quota upstream stays the abuse backstop.
 */
function upstreamBudgetFromEnv(): number {
  const raw = Number(process.env.RUYUEJIAN_MCP_UPSTREAM_RATE_LIMIT);
  if (!Number.isFinite(raw)) return MAX_REQUESTS_PER_MINUTE;
  return Math.min(600, Math.max(MAX_REQUESTS_PER_MINUTE, Math.floor(raw)));
}

export interface UpstreamJob {
  id: string;
  title: string;
  company: string;
  company_slug?: string | null;
  location: string;
  category?: string | null;
  subcategory?: string | null;
  recruitment_type?: string;
  skills?: string[];
  experience_required?: string | null;
  education_required?: string | null;
  source_url?: string | null;
  source_url_downgraded_at?: string | null;
  source_name?: string;
  posted_at?: string;
  source_posted_at?: string | null;
}

export interface UpstreamJobDetail extends UpstreamJob {
  companySlug?: string | null;
  description?: string;
  salaryMin?: number | null;
  salaryMax?: number | null;
  experienceRequired?: string | null;
  educationRequired?: string | null;
  postedAt?: string;
  sourceUrl?: string | null;
  sourceName?: string | null;
  /** Added by the detail endpoint after 2026-12; absent on older builds. */
  recruitmentType?: string | null;
  sourcePostedAt?: string | null;
}

export interface UpstreamCompany {
  company: string;
  company_type: string | null;
  job_count: number;
  locations: string[];
  slug: string | null;
}

export interface UpstreamCampusTimeline {
  asOf: string;
  year: number;
  totals: {
    timelineCompanies: number;
    /** Present only after the upstream starts reporting the true campus job-row count. */
    campusCompaniesActive?: number;
    campusJobsActive: number;
    campusJobsNew7d: number;
  };
  timeline: Array<{
    company: string;
    slug: string | null;
    industry: string | null;
    phases: Array<{
      season: string;
      /** 批次（提前批/正式批/补招）；上游未发版时缺省。 */
      batch?: string;
      phase: string;
      startDate: string | null;
      endDate: string | null;
      sourceUrl: string | null;
      confidence: 'high' | 'medium' | 'low';
      note: string | null;
    }>;
    campusActive: number;
    campusNew7d: number;
  }>;
  recentCampusJobs?: Array<{
    id: string;
    title: string;
    company: string;
    location: string;
    postedAt: string;
  }>;
}

export interface ListJobsParams {
  jobTitle?: string;
  location?: string;
  companyName?: string;
  recruitmentType?: 'social' | 'campus' | 'intern';
  limit: number;
  offset: number;
  /** Result ordering. 'default' = publication-time first (site ordering); 'latest' = crawl time. */
  sort?: 'default' | 'latest';
}

export interface ListCompaniesParams {
  jobTitle?: string;
  location?: string;
  recruitmentType?: 'social' | 'campus' | 'intern';
}

/** camelCase shape of GET /exams/notices items (the exam API was built camelCase, unlike jobs). */
export interface UpstreamExamNotice {
  id: string;
  title: string;
  examType: string;
  examTypeLabel: string;
  province?: string | null;
  city?: string | null;
  organizer?: string | null;
  recruitCount?: number | null;
  sourcePostedAt?: string | null;
  applyStartAt?: string | null;
  applyEndAt?: string | null;
  writtenExamAt?: string | null;
  stage: string;
  daysLeft?: number | null;
  summaryShort?: string | null;
  sourceName: string;
  sourceUrl: string;
  applyUrl?: string | null;
  sourceCount?: number;
  qualityFlags?: string[];
  timePrecision?: Record<string, string>;
  positionsCount?: number;
}

export interface UpstreamExamNoticeDetail extends UpstreamExamNotice {
  status: string;
  bodyPolicy: 'full' | 'excerpt' | 'link_only';
  bodyText?: string | null;
  bodyExcerpt?: string | null;
  timeline?: Array<{ key: string; label: string; at: string | null; precision: string }>;
  attachments?: Array<{ url: string; name?: string | null; kind: string }>;
  eligibility?: Record<string, unknown> | null;
  otherSources?: Array<{ id: string; sourceName: string; sourceUrl: string }>;
  consultPhones?: string[];
}

export interface UpstreamExamList {
  items: UpstreamExamNotice[];
  total: number;
  hasMore: boolean;
  stale?: boolean;
}

export interface SearchExamNoticesParams {
  examType?: string;
  province?: string;
  stage: string;
  q?: string;
  sort: 'deadline' | 'latest';
  limit: number;
  offset: number;
}

/** Per-request attribution for a shared gateway. stdio leaves it unset. */
export interface UpstreamContext {
  /** Proxy-verified caller IP (HTTP transport only); sent upstream as the only X-Forwarded-For entry. */
  clientIp?: string;
  /**
   * Authorized downstream channel (HTTP transport only). Forwarded so the backend applies the channel
   * quota tier instead of the anonymous per-IP tier; the backend verifies the secret again.
   */
  channel?: { name: string; secret: string };
}

export interface JobsGateway {
  listJobs(params: ListJobsParams, ctx?: UpstreamContext): Promise<{ jobs: UpstreamJob[]; total: number }>;
  getJobDetail(id: string, ctx?: UpstreamContext): Promise<UpstreamJobDetail | null>;
  listCompanies(params: ListCompaniesParams, ctx?: UpstreamContext): Promise<UpstreamCompany[]>;
  getCampusTimeline(ctx?: UpstreamContext): Promise<UpstreamCampusTimeline>;
  searchExamNotices(params: SearchExamNoticesParams, ctx?: UpstreamContext): Promise<UpstreamExamList>;
  getExamNotice(id: string, ctx?: UpstreamContext): Promise<UpstreamExamNoticeDetail | null>;
}

interface ApiResponse<T> {
  success: boolean;
  data: T;
  error?: string;
}

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly retryable: boolean,
    /** Where the caller can sign in for a higher allowance (REGISTRATION_REQUIRED only). */
    public readonly registerUrl?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Backend quota/denial bodies are `{ success:false, error:<human copy>, code:<machine code> }`. */
async function upstreamErrorCode(response: Response): Promise<{ code?: string; message?: string }> {
  try {
    const body = await response.json() as { code?: unknown; error?: unknown };
    return {
      ...(typeof body.code === 'string' ? { code: body.code } : {}),
      ...(typeof body.error === 'string' ? { message: body.error } : {}),
    };
  } catch {
    return {};
  }
}

/** Per-request view of a shared gateway: attribution travels with the calls, the upstream budget stays process-wide. */
export function withClientIp(
  gateway: JobsGateway,
  clientIp: string | undefined,
  channel?: { name: string; secret: string },
): JobsGateway {
  if (!clientIp && !channel) return gateway;
  const ctx: UpstreamContext = { clientIp, channel };
  return {
    listJobs: (params) => gateway.listJobs(params, ctx),
    getJobDetail: (id) => gateway.getJobDetail(id, ctx),
    listCompanies: (params) => gateway.listCompanies(params, ctx),
    getCampusTimeline: () => gateway.getCampusTimeline(ctx),
    searchExamNotices: (params) => gateway.searchExamNotices(params, ctx),
    getExamNotice: (id) => gateway.getExamNotice(id, ctx),
  };
}

export class JobsApi implements JobsGateway {
  private readonly baseUrl: string;
  private readonly requestTimes: number[] = [];

  constructor(
    baseUrl = process.env.RUYUEJIAN_API_BASE_URL || DEFAULT_API_BASE_URL,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
    private readonly budgetPerMinute: number = upstreamBudgetFromEnv(),
  ) {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('RUYUEJIAN_API_BASE_URL must use HTTP or HTTPS');
    }
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  }

  async listJobs(params: ListJobsParams, ctx?: UpstreamContext) {
    const query = this.paginationQuery(params);
    if (params.jobTitle) query.set('job_title', params.jobTitle);
    if (params.location) query.set('location', params.location);
    if (params.companyName) query.set('company_name', params.companyName);
    if (params.recruitmentType) query.set('recruitment_type', params.recruitmentType);
    query.set('sort', params.sort ?? 'default');
    const data = await this.request<{ jobs: UpstreamJob[]; total: number }>('jobs/list', query, false, ctx);
    return { jobs: Array.isArray(data.jobs) ? data.jobs : [], total: Number(data.total) || 0 };
  }

  async getJobDetail(id: string, ctx?: UpstreamContext) {
    const data = await this.request<UpstreamJobDetail>(`jobs/detail/${encodeURIComponent(id)}`, undefined, true, ctx);
    return data;
  }

  async listCompanies(params: ListCompaniesParams, ctx?: UpstreamContext) {
    const query = new URLSearchParams();
    if (params.jobTitle) query.set('job_title', params.jobTitle);
    if (params.location) query.set('location', params.location);
    if (params.recruitmentType) query.set('recruitment_type', params.recruitmentType);
    const data = await this.request<{ companies: UpstreamCompany[] }>('jobs/companies', query, false, ctx);
    return Array.isArray(data.companies) ? data.companies : [];
  }

  async getCampusTimeline(ctx?: UpstreamContext) {
    return this.request<UpstreamCampusTimeline>('jobs/campus-timeline', undefined, false, ctx);
  }

  async searchExamNotices(params: SearchExamNoticesParams, ctx?: UpstreamContext) {
    const query = new URLSearchParams({ stage: params.stage, sort: params.sort, limit: String(params.limit), offset: String(params.offset) });
    if (params.examType) query.set('exam_type', params.examType);
    if (params.province) query.set('province', params.province);
    if (params.q) query.set('q', params.q);
    return this.request<UpstreamExamList>('exams/notices', query, false, ctx);
  }

  async getExamNotice(id: string, ctx?: UpstreamContext) {
    return this.request<UpstreamExamNoticeDetail>(`exams/notices/${encodeURIComponent(id)}`, undefined, true, ctx);
  }

  private paginationQuery(params: ListJobsParams) {
    return new URLSearchParams({ limit: String(params.limit), offset: String(params.offset) });
  }

  private acquire() {
    const now = this.now();
    const cutoff = now - 60_000;
    while (this.requestTimes.length && this.requestTimes[0] <= cutoff) this.requestTimes.shift();
    if (this.requestTimes.length >= this.budgetPerMinute) {
      throw new ApiError('LOCAL_RATE_LIMITED', 'Local MCP request budget exhausted; retry after the current minute.', true);
    }
    this.requestTimes.push(now);
  }

  private async request<T>(path: string, query?: URLSearchParams, allowNotFound = false, ctx?: UpstreamContext): Promise<T> {
    this.acquire();
    const url = new URL(path, this.baseUrl);
    if (query) url.search = query.toString();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await this.fetchImpl(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'ruyuejian-jobs-mcp/0.6.0',
          // Transport surface: a stdio caller's IP is the user's own machine, a hosted caller's is usually a
          // platform gateway. The jobs API only uses this to weigh its per-caller exposure ledger.
          'X-Ruyuejian-Mcp-Surface': currentMcpSurface().surface,
          // The jobs API trusts exactly one proxy hop (this process), so one entry is the whole chain.
          ...(ctx?.clientIp ? { 'X-Forwarded-For': ctx.clientIp } : {}),
          // Channel attribution: verified again by the backend against JOBS_QUOTA_CHANNEL_KEYS.
          ...(ctx?.channel
            ? { 'X-Ruyuejian-Channel': ctx.channel.name, 'X-Ruyuejian-Channel-Key': ctx.channel.secret }
            : {}),
        },
        signal: controller.signal,
      });
      if (allowNotFound && response.status === 404) return null as T;
      if (!response.ok) {
        // The backend already writes actionable copy for its quota/denial gates; dropping it turned a
        // "sign in for a higher allowance" state into a generic retryable outage.
        const upstream = await upstreamErrorCode(response);
        if (upstream.code === 'JOBS_QUOTA_EXCEEDED') {
          throw new ApiError(
            'REGISTRATION_REQUIRED',
            upstream.message ?? 'The daily anonymous allowance is exhausted; sign in for a higher allowance.',
            false,
            REGISTRATION_URL,
          );
        }
        if (upstream.code === 'JOBS_ACCESS_DENIED') {
          throw new ApiError('ACCESS_DENIED', upstream.message ?? 'Access to the jobs API is restricted for this caller.', false);
        }
        // Channel (platform) allowance: non-retryable and never advertises registration — the platform
        // cannot sign in, and retryable copy would invite a hammering loop.
        if (upstream.code === 'JOBS_CHANNEL_QUOTA_EXCEEDED') {
          throw new ApiError('UPSTREAM_REJECTED', upstream.message ?? 'The channel allowance is exhausted for today.', false);
        }
        const retryable = response.status === 429 || response.status >= 500;
        throw new ApiError(
          retryable ? 'UPSTREAM_UNAVAILABLE' : 'UPSTREAM_REJECTED',
          response.status === 404
            ? 'Upstream returned HTTP 404: the endpoint is not deployed on this Ruyuejian build or the feature is switched off.'
            : `Jobs API returned HTTP ${response.status}.`,
          retryable,
        );
      }
      const body = await response.json() as ApiResponse<T>;
      if (!body.success || body.data === undefined || body.data === null) {
        throw new ApiError('UPSTREAM_INVALID_RESPONSE', 'Jobs API returned an invalid response envelope.', true);
      }
      return body.data;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error instanceof Error && error.name === 'AbortError') {
        throw new ApiError('UPSTREAM_TIMEOUT', 'Jobs API did not respond within 10 seconds.', true);
      }
      throw new ApiError('UPSTREAM_UNAVAILABLE', 'Jobs API could not be reached.', true);
    } finally {
      clearTimeout(timeout);
    }
  }
}
