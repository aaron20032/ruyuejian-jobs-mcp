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

export const EXAM_TYPES = ['civil_national', 'civil_provincial', 'public_institution', 'teacher', 'medical', 'sanzhi', 'xuandiao', 'linxuan', 'military_civilian', 'other'] as const;
/** Values the upstream stage filter accepts (published = the notice states no application deadline). */
export const EXAM_STAGE_FILTERS = ['apply_open', 'upcoming', 'apply_closed', 'exam_done', 'published'] as const;
/** Every value the upstream can derive; archived / delisted never appear in lists but a detail may carry them. */
export const EXAM_STAGES = [...EXAM_STAGE_FILTERS, 'archived', 'delisted'] as const;

export const SearchExamNoticesInputSchema = z.object({
  examType: z.enum(EXAM_TYPES).optional()
    .describe('Notice category. civil_national = 国考 (national civil service recruitment exam), civil_provincial = 省考 (provincial civil service recruitment exam), public_institution = 事业单位, teacher = 教师编, medical = 医疗编, sanzhi = 三支一扶, xuandiao = 选调, linxuan = 遴选 (open selection of serving civil servants into higher-level organs such as 中央机关公开遴选公务员 — a transfer track for in-service civil servants, NOT the 国考 recruitment exam and NOT 省考), military_civilian = 军队文职.'),
  province: z.string().trim().min(1).max(32).optional()
    .describe('Chinese province-level name exactly as written by users, for example "广东" or "北京". "全国" matches nationwide notices such as 国考. Do not convert it to a slug or pinyin.'),
  city: z.string().trim().min(1).max(32).optional()
    .describe('Chinese city name as written by users, for example "广州". Matches the notice city field; do not convert it to a slug.'),
  stage: z.enum(EXAM_STAGE_FILTERS).default('apply_open')
    .describe('Lifecycle stage derived by Ruyuejian from the application deadline: apply_open = applications accepted now (default, so closed notices are not returned by mistake), upcoming = applications not open yet, apply_closed = deadline passed, exam_done = written exam over, published = the notice states no deadline. It is not an official field.'),
  q: z.string().trim().min(1).max(60).optional()
    .describe('Free-text filter matched against the notice title and organizer, for example "计算机" or "教育局". Optional. When q is supplied without sort, results are ordered by relevance (literal title match + trigram + semantic recall).'),
  sort: z.enum(['deadline', 'latest', 'relevance']).optional()
    .describe('Result ordering. "deadline" = soonest application deadline first (default without q for apply_open / upcoming); "latest" = newest official publication date first; "relevance" = Ruyuejian relevance ranking and the default when q is supplied. stage apply_closed / exam_done force "latest" unless q selects "relevance". The applied value is echoed as data.query.sortApplied.'),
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
  responsibilities: z.string().nullable().describe('Duties section when the official page states it; null means the page does not publish one, not that there are no duties.'),
  requirements: z.string().nullable().describe('Requirements/qualifications section when the official page states it; null means not published.'),
  majorRequirements: z.string().nullable().describe('Major/field-of-study requirement section when the official page states it; null means the page does not publish it, not that any major is accepted.'),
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
  examsUrl: z.string().url().optional().describe('Present on exam tools: the Ruyuejian exam list page to invite the user to browse.'),
  matchUrl: z.string().url().optional().describe('Present on exam tools: the Ruyuejian exam matching page ("测测你能报哪些岗位").'),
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
  recruitCount: z.number().int().nullable().describe('Planned hires for the notice: the figure stated in the notice text, or (when the notice states none) the sum of headcounts parsed from its official position table — see recruitCountSource. null when neither is available; never present it as a quoted figure without checking the source.'),
  sourcePostedAt: isoNullable.describe('Publication date on the issuing authority\'s website.'),
  applyStartAt: isoNullable,
  applyEndAt: isoNullable.describe('Application deadline exactly as extracted. Quote it as returned; do not convert or round it.'),
  admitCardAt: isoNullable.describe('Admit card (准考证) print date when the notice states it.'),
  writtenExamAt: isoNullable.describe('Written exam date. When timePrecision.written_exam_at is "date" only the day is official — do not present a time of day.'),
  interviewAt: isoNullable.describe('Interview date when the notice states it.'),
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
  noticeKind: z.string().nullable().describe('Notice type assigned by Ruyuejian (for example announcement or a stage notice); not an official field.'),
  campaignId: z.string().nullable().describe('Ruyuejian topical campaign id when the notice belongs to a multi-stage recruitment; not official.'),
  campaignStage: z.string().nullable().describe('Stage within the topical campaign when assigned; not an official field.'),
  applicantCount: z.number().int().nullable().describe('Number of applicants ONLY when the notice itself publishes it; null otherwise. Never estimate.'),
  applicantCountLabel: z.string().nullable().describe('Wording exactly as published for applicantCount; null when absent.'),
  recruitCountSource: z.enum(['body','positions_sum','llm','manual']).nullable().describe('Where recruitCount came from: body = stated in the notice text, positions_sum = summed from the official position table because the text states no total, llm = model extraction, manual = editorial correction.'),
  competitionRatio: z.number().nullable().describe('Applicants per planned hire computed from the officially published applicantCount and recruitCount; null unless both are stated. Estimate-free derivation, not an official statistic.'),
});

const ExamSearchDataSchema = z.object({
  query: z.object({
    examTypeApplied: z.enum(EXAM_TYPES).nullable(),
    province: z.string().nullable(),
    city: z.string().nullable(),
    stageApplied: z.enum(EXAM_STAGE_FILTERS),
    sortApplied: z.enum(['deadline', 'latest', 'relevance']),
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
  interviewList: z.array(z.object({
    department: z.string().nullable(),
    positionName: z.string().nullable(),
    headcount: z.number().nullable(),
    interviewCount: z.number().nullable(),
    interviewTime: z.string().nullable(),
  })).describe('Interview list rows stated in the notice; empty when none are stated.'),
  interviewSummary: z.object({
    positions: z.number(),
    headcount: z.number(),
    candidates: z.number(),
  }).nullable().describe('Totals derived from interviewList; null when the list is empty.'),
  relatedNotice: z.object({
    id: z.string(),
    title: z.string(),
    sourceUrl: z.string().url().nullable(),
    recruitCount: z.number().nullable(),
    applyEndAt: isoNullable,
    writtenExamAt: isoNullable,
  }).nullable().describe('Earlier announcement of the same exam cycle when conservatively matched; null when none matches. Not an official relation stated by the notice.'),
  referencedNotices: z.array(z.object({
    id: z.string(),
    title: z.string(),
    sourceUrl: z.string().url().nullable(),
    siteUrl: z.string().url().optional(),
    province: z.string().nullable(),
    examTypeLabel: z.string().nullable(),
    sourceName: z.string(),
    sourcePostedAt: isoNullable,
  })).describe('Other Ruyuejian notices whose full title appears verbatim in this notice body; empty when none.'),
  campaign: z.object({
    id: z.string(),
    title: z.string(),
    status: z.string(),
    examType: z.string().nullable(),
    province: z.string().nullable(),
    entries: z.array(z.object({
      id: z.string(),
      title: z.string(),
      stage: z.string(),
      stageLabel: z.string(),
      noticeKind: z.string().nullable(),
      sourceName: z.string().nullable(),
      sourceUrl: z.string().url().nullable(),
      siteUrl: z.string().url().optional(),
      postedAt: isoNullable,
      isSelf: z.boolean(),
    })),
    missingStages: z.array(z.object({ stage: z.string(), stageLabel: z.string() })),
  }).nullable().describe('Ruyuejian topical campaign (multi-stage timeline) when the notice belongs to one; missingStages lists stages not yet collected, never to be filled by the model.'),
  contentUpdatedAt: isoNullable.describe('When Ruyuejian last detected a content change; not an official date.'),
  lastSeenAt: isoNullable.describe('When the source page was last seen reachable; not an official date.'),
});

export const MatchVerdictSchema = z.enum(['ok', 'no', 'review']);

const MatchCriteriaFields = {
  education: z.string().trim().min(1).max(16).optional()
    .describe('Highest education level as written by users, for example "本科" or "硕士". Optional.'),
  major: z.string().trim().min(1).max(64).optional()
    .describe('User major name as written by users, for example "计算机科学与技术". Matched against the official major catalog; do not invent catalog codes. Optional.'),
  politicalStatus: z.string().trim().min(1).max(16).optional()
    .describe('Political status as written by users, for example "中共党员", "共青团员" or "群众". Optional.'),
  grassrootsYears: z.number().int().min(0).max(40).optional()
    .describe('Years of grassroots work experience; 0 means none. Optional.'),
  householdProvince: z.string().trim().min(1).max(32).optional()
    .describe('Chinese province-level household registration (户籍) name exactly as written by users, for example "广东". Optional.'),
};

export const MatchExamPositionsInputSchema = z.object({
  ...MatchCriteriaFields,
  scope: z.enum(['open', 'all']).default('open')
    .describe('Which notices to check: "open" (default) = currently open / upcoming application notices; "all" = every published notice in the feed.'),
  limit: z.number().int().min(1).max(10).default(5).describe('Maximum notice groups to return.'),
  offset: z.number().int().min(0).max(100).default(0).describe('Zero-based group offset.'),
  positionsLimit: z.number().int().min(1).max(50).default(20).describe('Maximum matched positions per notice group.'),
});

const MatchDimensionSchema = z.object({
  dim: z.string().describe('Checked dimension: education / major / political / grassroots / household / fresh_graduate.'),
  label: z.string().describe('Chinese dimension label.'),
  verdict: MatchVerdictSchema,
  requirement: z.string().nullable().describe('Position requirement text for this dimension; null when the table does not state it.'),
  note: z.string().describe('Why the verdict was reached.'),
});

const MatchedPositionSchema = z.object({
  id: z.string(),
  positionCode: z.string().nullable(),
  department: z.string().nullable(),
  positionName: z.string().nullable(),
  region: z.string().nullable(),
  headcount: z.number().int().nullable(),
  education: z.string().nullable(),
  major: z.string().nullable(),
  politicalStatus: z.string().nullable(),
  grassrootsYears: z.string().nullable(),
  otherRequirements: z.string().nullable(),
  consultPhone: z.string().nullable(),
  ocrLowConfidence: z.boolean().describe('True when the position row came from low-confidence OCR: tell the user to verify on the official notice.'),
  verdict: MatchVerdictSchema.describe('三态初筛：ok = 可报, no = 不可报, review = 需核对（必须附职位原文与官方咨询电话）. Derived by Ruyuejian, not an official decision.'),
  verdictLabel: z.string().describe('Chinese label 可报 / 不可报 / 需核对.'),
  dims: z.array(MatchDimensionSchema),
});

const MatchGroupSchema = z.object({
  notice: z.object({
    id: z.string(),
    title: z.string(),
    examTypeLabel: z.string(),
    province: z.string().nullable(),
    city: z.string().nullable(),
    stage: z.string(),
    applyStartAt: isoNullable,
    applyEndAt: isoNullable,
    writtenExamAt: isoNullable,
    daysLeft: z.number().int().nullable(),
    organizer: z.string().nullable(),
    source: z.object({ officialUrl: z.string().url().nullable(), sourceName: z.string() }),
    siteUrl: z.string().url().optional(),
    consultPhones: z.array(z.string()),
  }),
  counts: z.object({
    total: z.number(),
    ok: z.number(),
    review: z.number(),
    no: z.number(),
  }),
  positions: z.array(MatchedPositionSchema),
  positionsTotal: z.number(),
  positionsHasMore: z.boolean(),
});

const MatchDataSchema = z.object({
  summary: z.object({
    okPositions: z.number(),
    reviewPositions: z.number(),
    noticesWithOk: z.number(),
    noticesScanned: z.number(),
    positionsScanned: z.number(),
    truncated: z.boolean().describe('True when scanning hit the position cap: results are partial.'),
    scope: z.enum(['open', 'all']),
    majorInput: z.string().nullable(),
    major: z.object({
      code: z.string(),
      name: z.string(),
      catalog: z.string(),
      year: z.number(),
      level: z.string(),
      discipline: z.object({ code: z.string(), name: z.string() }).nullable(),
      category: z.object({ code: z.string(), name: z.string() }).nullable(),
    }).nullable().describe('Official major-catalog entry resolved from majorInput; null when unresolved.'),
    majorSuggestions: z.array(z.string()).describe('Candidate major names when majorInput could not be resolved; never silently substituted.'),
    disclaimer: z.string().describe('Must be shown with results: 按职位表字面条件初筛，不构成报考建议；以公告原文和招录机关答复为准.'),
  }),
  groups: z.array(MatchGroupSchema),
  total: z.number(),
  hasMore: z.boolean(),
  generatedAt: z.string(),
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
export const MatchExamPositionsOutputSchema = envelope(MatchDataSchema);

export type SearchJobsInput = z.infer<typeof SearchJobsInputSchema>;
export type JobIdInput = z.infer<typeof JobIdInputSchema>;
export type ListCompaniesInput = z.infer<typeof ListCompaniesInputSchema>;
export type SearchExamNoticesInput = z.infer<typeof SearchExamNoticesInputSchema>;
export type ExamNoticeIdInput = z.infer<typeof ExamNoticeIdInputSchema>;
export type MatchExamPositionsInput = z.infer<typeof MatchExamPositionsInputSchema>;
