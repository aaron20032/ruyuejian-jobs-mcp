import * as z from 'zod/v4';
import {
  BRAND_NAME,
  BRAND_NAME_EN,
  CONTRACT_VERSION,
  DATA_REFRESH,
  DATA_SOURCE,
  EXAM_DATA_REFRESH,
  EXAM_DATA_SOURCE,
  MAX_PAGE_SIZE,
} from './contract.js';

const jobTitle = z.string().trim().min(1).max(80).optional()
  .describe('Short job-title keyword such as "AI 产品经理" or "前端". Do not pass a full sentence.');
const city = z.string().trim().min(1).max(40).optional()
  .describe('City or location name as written by users, for example "北京". Do not convert it to a slug.');
const recruitmentType = z.enum(['social', 'campus', 'intern']).optional()
  .describe('Recruitment type. Internship postings are stored under campus, so "intern" is applied as "campus"; the response reports the applied value.');
const sortOrder = z.enum(['default', 'latest']).optional()
  .describe('Result ordering. "default" (used when omitted) = newest official publication time first, falling back to first-seen time when a source page publishes no date — the same ordering as the Ruyuejian website. "latest" = newest crawl time first. postedWithinDays forces "latest" because its scan walks the newest-created records; the applied value is echoed as data.query.sortApplied.');

export const SearchJobsInputSchema = z.object({
  query: jobTitle,
  city,
  company: z.string().trim().min(1).max(80).optional().describe('Company name or distinctive substring, for example "腾讯". Matching is a substring match, so "腾讯" can also return "腾讯音乐".'),
  recruitmentType,
  sort: sortOrder,
  limit: z.number().int().min(1).max(MAX_PAGE_SIZE).default(20).describe('Maximum jobs to return.'),
  offset: z.number().int().min(0).max(10_000).default(0)
    .describe('Zero-based upstream page offset. Ignored (and reported as offsetIgnored) when postedWithinDays is set.'),
  postedWithinDays: z.number().int().min(1).max(90).optional()
    .describe('Rolling N*24-hour window measured from official publication time, falling back to first-seen time. Scans at most 100 newest-created upstream records; coverage is partial unless every upstream record was scanned.'),
});

export const JobIdInputSchema = z.object({
  id: z.string().uuid().describe('Exact job UUID returned by search_jobs.'),
});

export const ListCompaniesInputSchema = z.object({
  query: jobTitle,
  city,
  recruitmentType,
  limit: z.number().int().min(1).max(50).default(15)
    .describe('Maximum companies to return. Without any filter the effective limit is capped at 15.'),
});

export const EmptyInputSchema = z.object({});

export const EXAM_TYPES = ['civil_national', 'civil_provincial', 'public_institution', 'teacher', 'medical', 'sanzhi', 'xuandiao', 'military_civilian', 'other'] as const;
/** Values the upstream stage filter accepts (published = the notice states no application deadline). */
export const EXAM_STAGE_FILTERS = ['apply_open', 'upcoming', 'apply_closed', 'exam_done', 'published'] as const;
/** Every value the upstream can derive; archived / delisted never appear in lists but a detail may carry them. */
export const EXAM_STAGES = [...EXAM_STAGE_FILTERS, 'archived', 'delisted'] as const;

export const SearchExamNoticesInputSchema = z.object({
  examType: z.enum(EXAM_TYPES).optional()
    .describe('Notice category. civil_national = 国考 (national civil service), civil_provincial = 省考 (provincial civil service), public_institution = 事业单位, teacher = 教师编, medical = 医疗编, sanzhi = 三支一扶, xuandiao = 选调, military_civilian = 军队文职.'),
  province: z.string().trim().min(1).max(32).optional()
    .describe('Chinese province-level name exactly as written by users, for example "广东" or "北京". "全国" matches nationwide notices such as 国考. Do not convert it to a slug or pinyin.'),
  stage: z.enum(EXAM_STAGE_FILTERS).default('apply_open')
    .describe('Lifecycle stage derived by Ruyuejian from the application deadline: apply_open = applications accepted now (default, so closed notices are not returned by mistake), upcoming = applications not open yet, apply_closed = deadline passed, exam_done = written exam over, published = the notice states no deadline. It is not an official field.'),
  q: z.string().trim().min(1).max(60).optional()
    .describe('Free-text filter matched against the notice title and organizer, for example "计算机" or "教育局". Optional.'),
  sort: z.enum(['deadline', 'latest']).optional()
    .describe('Result ordering. "deadline" = soonest application deadline first (default for apply_open / upcoming); "latest" = newest official publication date first. stage apply_closed / exam_done always use "latest"; the applied value is echoed as data.query.sortApplied.'),
  limit: z.number().int().min(1).max(MAX_PAGE_SIZE).default(20).describe('Maximum notices to return.'),
  offset: z.number().int().min(0).max(500).default(0).describe('Zero-based upstream page offset (upstream caps it at 500).'),
});

export const ExamNoticeIdInputSchema = z.object({
  id: z.string().uuid().describe('Exact notice UUID returned by search_exam_notices.'),
});

const SourceSchema = z.object({
  officialUrl: z.string().url().nullable(),
  sourceName: z.string(),
  publishedAt: z.string().nullable(),
  firstSeenAt: z.string().nullable(),
  urlDowngradedToListing: z.boolean(),
});

const JobSchema = z.object({
  id: z.string(),
  title: z.string(),
  company: z.string(),
  companySlug: z.string().nullable(),
  location: z.string(),
  category: z.string().nullable(),
  subcategory: z.string().nullable(),
  recruitmentType: z.string().nullable(),
  skills: z.array(z.string()).describe('Usually empty: most official career pages do not publish skill tags. An empty array is not evidence that no skills are required.'),
  experienceRequired: z.string().nullable(),
  educationRequired: z.string().nullable(),
  source: SourceSchema,
  siteUrl: z.string().url().optional(),
  titleMatchedQuery: z.boolean().optional()
    .describe('Present only when a query was supplied: whether the query literally appears in the title. False does not mean the record is unrelated (it may match the description).'),
});

const JobDetailSchema = JobSchema.extend({
  description: z.string(),
  salaryMin: z.number().nullable().describe('Often null: most official pages do not publish salary. Null is not evidence of unpaid work.'),
  salaryMax: z.number().nullable(),
});

const DateFilterSchema = z.object({
  requestedDays: z.number(),
  windowStart: z.string(),
  coverage: z.enum(['complete', 'partial']).describe('"complete" only when every upstream record was scanned; otherwise "partial".'),
  coverageBasis: z.enum(['all_upstream_scanned', 'bounded_created_at_scan']),
  scannedOldestAt: z.string().nullable().describe('Oldest publication/first-seen time among scanned records. Informational only; it does not prove full date-window coverage.'),
  excludedUnknownDate: z.number(),
});

const SearchDataSchema = z.object({
  query: z.record(z.string(), z.unknown()),
  jobs: z.array(JobSchema),
  upstreamTotal: z.number().describe('Upstream matches before the postedWithinDays filter. It is not the number of jobs inside the date window.'),
  upstreamTotalScope: z.literal('all_dates'),
  scanned: z.number(),
  matchedInScannedSet: z.number(),
  returned: z.number(),
  nextOffset: z.number().nullable(),
  offsetIgnored: z.boolean(),
  dateFilter: DateFilterSchema.nullable(),
});

const DetailDataSchema = z.object({ job: JobDetailSchema.nullable() });

const CompanySchema = z.object({
  name: z.string(),
  slug: z.string().nullable(),
  siteUrl: z.string().url().optional(),
  companyType: z.string().nullable(),
  activeJobCount: z.number(),
  locations: z.array(z.string()).describe('Cities within the current filter set, truncated. Not a city dictionary.'),
  locationsCount: z.number().describe('Number of distinct locations before truncation.'),
  locationsTruncated: z.boolean(),
});

const CompaniesDataSchema = z.object({
  companies: z.array(CompanySchema),
  total: z.number(),
  returned: z.number(),
  limitApplied: z.number(),
  unfilteredLimitCapped: z.boolean(),
  recruitmentTypeRequested: z.enum(['social', 'campus', 'intern']).optional(),
  recruitmentTypeApplied: z.enum(['social', 'campus']).optional(),
});

const RecentCampusJobSchema = z.object({
  id: z.string(),
  title: z.string(),
  company: z.string(),
  location: z.string(),
  postedAt: z.string().nullable(),
  siteUrl: z.string().url().optional(),
});

const CampusDataSchema = z.object({
  asOf: z.string(),
  year: z.number(),
  timelineAvailable: z.boolean(),
  totals: z.object({
    timelineCompanies: z.number(),
    campusCompaniesActive: z.number().describe('Companies with active campus jobs.'),
    campusJobsActive: z.number().nullable().describe('Active campus job rows; null until the upstream API exposes the true job count.'),
    campusJobsNew7d: z.number().describe('Campus job rows first seen upstream in the last 7 days (not official publication dates).'),
  }),
  timeline: z.array(z.object({
    company: z.string(),
    slug: z.string().nullable(),
    industry: z.string().nullable(),
    phases: z.array(z.object({
      season: z.string(),
      batch: z.string().optional().describe('Recruitment batch (提前批/正式批/补招); absent until the upstream ships it.'),
      phase: z.string(),
      startDate: z.string().nullable(),
      endDate: z.string().nullable(),
      officialUrl: z.string().url().nullable(),
      confidence: z.enum(['high', 'medium', 'low']).describe("high = official field or announcement page; medium = extracted from posting text; low = aggregated from job-level deadlines and NOT an official application window."),
      note: z.string().nullable(),
    })),
    campusActive: z.number(),
    campusNew7d: z.number(),
  })),
  recentCampusJobs: z.array(RecentCampusJobSchema).describe('Active campus postings returned when no schedule data exists. They carry no application dates; use get_job_detail for officialUrl.'),
});

const BrandSchema = z.object({
  name: z.literal(BRAND_NAME).describe('Exact Chinese publisher name; use these characters, never a pinyin homophone.'),
  nameEn: z.literal(BRAND_NAME_EN),
  siteUrl: z.string().url(),
  jobsUrl: z.string().url(),
  examsUrl: z.string().url().optional().describe('Present on exam-notice tools: the Ruyuejian exam list page to invite the user to browse.'),
  attribution: z.string().describe('Ready-to-copy source attribution sentence.'),
});

const MetaSchema = z.object({
  retrievedAt: z.string(),
  dataSource: z.union([z.literal(DATA_SOURCE), z.literal(EXAM_DATA_SOURCE)])
    .describe('company_official_career_pages for job tools; official_government_notices for exam-notice tools.'),
  refresh: z.union([z.literal(DATA_REFRESH), z.literal(EXAM_DATA_REFRESH)]),
  brand: BrandSchema,
});

const isoNullable = z.string().nullable().describe('ISO 8601 timestamp (Beijing time converted to UTC) exactly as published; null when the notice does not state it. Never infer a value for null.');

const ExamNoticeSchema = z.object({
  id: z.string(),
  title: z.string().describe('Official notice title, verbatim.'),
  examType: z.enum(EXAM_TYPES),
  examTypeLabel: z.string().describe('Chinese label such as 省考 / 事业单位.'),
  province: z.string().nullable(),
  city: z.string().nullable(),
  organizer: z.string().nullable().describe('Recruiting authority or employer as stated in the notice.'),
  recruitCount: z.number().int().nullable().describe('Number of positions the notice states it recruits; null when the notice does not state it.'),
  sourcePostedAt: isoNullable.describe('Publication date on the issuing authority\'s website.'),
  applyStartAt: isoNullable,
  applyEndAt: isoNullable.describe('Application deadline exactly as extracted. Quote it as returned; do not convert or round it.'),
  writtenExamAt: isoNullable.describe('Written exam date. When timePrecision.written_exam_at is "date" only the day is official — do not present a time of day.'),
  stage: z.enum(EXAM_STAGES).describe('Derived by Ruyuejian from applyEndAt; not an official field.'),
  daysLeft: z.number().int().nullable().describe('Calendar days until applyEndAt (apply_open only). An estimate: tell the user to confirm on the official page.'),
  summaryShort: z.string().nullable().describe('Template string assembled from structured fields; never model-generated.'),
  source: z.object({
    officialUrl: z.string().url().nullable().describe('Notice page on the issuing government site. The primary citation; null means unavailable.'),
    sourceName: z.string(),
  }),
  sourceCount: z.number().int().describe('Official sources carrying the same notice (cross-site republications folded into one record).'),
  siteUrl: z.string().url().optional().describe('Ruyuejian page for the notice; omitted when the upstream id is not a canonical UUID.'),
  applyUrl: z.string().url().nullable().describe('Official application portal when the notice states one.'),
  positionsCount: z.number().int().describe('Rows in the parsed position table; 0 when the table could not be parsed (see qualityFlags).'),
  timePrecision: z.record(z.string(), z.string()).describe('Per-field precision: "minute" or "date". Fields with "date" carry no official time of day.'),
  qualityFlags: z.array(z.string()).describe('Machine flags such as needs_review, low_confidence_dates, positions_unparsed, ocr_low_confidence. Tell the user to rely on the official page for flagged fields.'),
});

const ExamSearchDataSchema = z.object({
  query: z.object({
    examTypeApplied: z.enum(EXAM_TYPES).nullable(),
    province: z.string().nullable(),
    stageApplied: z.enum(EXAM_STAGE_FILTERS),
    sortApplied: z.enum(['deadline', 'latest']),
    q: z.string().nullable(),
  }),
  notices: z.array(ExamNoticeSchema),
  total: z.number().describe('Folded notices matching the filters (before limit/offset).'),
  returned: z.number(),
  nextOffset: z.number().nullable(),
  stale: z.boolean().describe('True when some sources have not refreshed on schedule: tell the user times may lag the official page.'),
});

const ExamNoticeDetailSchema = ExamNoticeSchema.extend({
  status: z.string(),
  bodyPolicy: z.enum(['full', 'excerpt', 'link_only']).describe('full = full notice text (PII scrubbed); excerpt = first 600 characters; link_only = title and link only (the source forbids republication).'),
  bodyText: z.string().nullable(),
  bodyExcerpt: z.string().nullable(),
  timeline: z.array(z.object({
    key: z.string(),
    label: z.string(),
    at: isoNullable,
    precision: z.enum(['minute', 'date']),
  })).describe('Milestones stated in the notice (publication, application window, exam). Only stated nodes are present.'),
  attachments: z.array(z.object({
    url: z.string(),
    name: z.string().nullable(),
    kind: z.string(),
  })).describe('Files on the official site (position tables, announcement PDFs). Ruyuejian does not host them; link to the official URL.'),
  eligibility: z.record(z.string(), z.unknown()).nullable().describe('Aggregated from the position table (education / majors / political status / grassroots experience); null when no table was parsed.'),
  otherSources: z.array(z.object({
    id: z.string(),
    sourceName: z.string(),
    sourceUrl: z.string().url(),
    siteUrl: z.string().url().optional(),
  })).describe('Other official sources carrying the same notice.'),
  consultPhones: z.array(z.string()).describe('Consultation phones the notice publishes for applicants; point users here for eligibility questions.'),
});

function envelope<T extends z.ZodType>(dataSchema: T) {
  return z.object({
    contractVersion: z.literal(CONTRACT_VERSION),
    status: z.enum(['ok', 'no_results', 'error']),
    data: dataSchema.nullable(),
    meta: MetaSchema,
    reason: z.object({ code: z.string(), message: z.string() }).optional(),
    error: z.object({
      code: z.string(),
      message: z.string(),
      retryable: z.boolean(),
      registerUrl: z.string().url().optional().describe('Present on REGISTRATION_REQUIRED: sign-in page for a higher allowance.'),
    }).optional(),
    agentInstructions: z.array(z.string()),
  });
}

export const SearchJobsOutputSchema = envelope(SearchDataSchema);
export const JobDetailOutputSchema = envelope(DetailDataSchema);
export const ListCompaniesOutputSchema = envelope(CompaniesDataSchema);
export const CampusTimelineOutputSchema = envelope(CampusDataSchema);
export const SearchExamNoticesOutputSchema = envelope(ExamSearchDataSchema);
export const ExamNoticeDetailOutputSchema = envelope(z.object({ notice: ExamNoticeDetailSchema.nullable() }));

export type SearchJobsInput = z.infer<typeof SearchJobsInputSchema>;
export type JobIdInput = z.infer<typeof JobIdInputSchema>;
export type ListCompaniesInput = z.infer<typeof ListCompaniesInputSchema>;
export type SearchExamNoticesInput = z.infer<typeof SearchExamNoticesInputSchema>;
export type ExamNoticeIdInput = z.infer<typeof ExamNoticeIdInputSchema>;
