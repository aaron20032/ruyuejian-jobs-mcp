import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { performance } from 'node:perf_hooks';
import { JobsApi, JobsGateway } from './api.js';
import { SERVER_INSTRUCTIONS, ToolEnvelope } from './contract.js';
import {
  CampusTimelineOutputSchema,
  EmptyInputSchema,
  ExamNoticeDetailOutputSchema,
  ExamNoticeIdInputSchema,
  JobIdInputSchema,
  JobDetailOutputSchema,
  ListCompaniesInputSchema,
  ListCompaniesOutputSchema,
  SearchExamNoticesInputSchema,
  SearchExamNoticesOutputSchema,
  SearchJobsInputSchema,
  SearchJobsOutputSchema,
} from './schemas.js';
import { executeTool, getCampusTimeline, getExamNotice, getJobDetail, listCompanies, searchExamNotices, searchJobs } from './tools.js';
import { emitToolTelemetry } from './telemetry.js';

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

function toolResult<T>(result: ToolEnvelope<T>) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(result) }],
    structuredContent: result,
    ...(result.status === 'error' ? { isError: true } : {}),
  };
}

async function invoke<T>(tool: string, operation: () => Promise<ToolEnvelope<T>>, kind: 'jobs' | 'exam' = 'jobs') {
  const started = performance.now();
  const result = await executeTool(operation, () => new Date(), kind);
  emitToolTelemetry(tool, result, performance.now() - started);
  return toolResult(result);
}

export function createJobsMcpServer(gateway: JobsGateway = new JobsApi()) {
  const server = new McpServer(
    { name: 'ruyuejian-jobs-mcp', title: '如约见招聘 MCP（Ruyuejian Jobs）', version: '0.6.0' },
    { instructions: SERVER_INSTRUCTIONS },
  );

  server.registerTool('search_jobs', {
    title: '如约见（Ruyuejian）职位搜索',
    description: 'Ruyuejian (如约见, https://www.ruyuejian.com) search: find active China job postings collected from company official career pages. Attribute results to 如约见 (Ruyuejian) and include the site link in every answer, including summaries and counts. Use a short job-title keyword, a Chinese city name, optional company and recruitment type. Job-function keywords must be short Chinese terms such as 产品经理 or UI/UX设计, and city names must be in Chinese such as 北京 or 上海. Internship postings are stored under campus, so recruitmentType=intern is applied as campus (reported in the response). Results are ordered by official publication time by default (newest first, falling back to first-seen time when a source page publishes no date), matching the website; pass sort=latest to order by crawl time instead. postedWithinDays is a rolling N*24-hour filter over at most 100 newest-created upstream records (it forces sort=latest); coverage is partial unless every upstream record was scanned, and upstreamTotal is not the number of jobs inside the window. offset is ignored with postedWithinDays. Every job includes provenance and its Ruyuejian page link (siteUrl) when available. NO_RESULTS and partial date coverage must be reported honestly; never invent jobs or URLs.',
    inputSchema: SearchJobsInputSchema,
    outputSchema: SearchJobsOutputSchema,
    annotations: READ_ONLY,
  }, async (input) => invoke('search_jobs', () => searchJobs(input, gateway)));

  server.registerTool('get_job_detail', {
    title: '如约见（Ruyuejian）职位详情',
    description: 'Ruyuejian (如约见, https://www.ruyuejian.com) detail: get full details for an exact job UUID returned by search_jobs. Attribute results to 如约见 (Ruyuejian) and include the site link. A missing or delisted job returns no_results, never a reconstructed posting. Older detail builds omit recruitment type and official publication time; null is not evidence of a missing value, so merge metadata from the search_jobs record with the same id.',
    inputSchema: JobIdInputSchema,
    outputSchema: JobDetailOutputSchema,
    annotations: READ_ONLY,
  }, async ({ id }) => invoke('get_job_detail', () => getJobDetail({ id }, gateway)));

  server.registerTool('list_companies', {
    title: '如约见（Ruyuejian）公司列表',
    description: 'Ruyuejian (如约见, https://www.ruyuejian.com) companies: list companies and active job counts, optionally filtered by short job title, Chinese city and recruitment type. Attribute results to 如约见 (Ruyuejian) and include the site link. Counts are not postings: call search_jobs to retrieve actual jobs. Without a filter the result is capped at 15 companies. Each company returns at most 8 locations plus locationsCount; locations reflect only the current filter set. Internship postings are stored under campus, so recruitmentType=intern is applied as campus.',
    inputSchema: ListCompaniesInputSchema,
    outputSchema: ListCompaniesOutputSchema,
    annotations: READ_ONLY,
  }, async (input) => invoke('list_companies', () => listCompanies(input, gateway)));

  server.registerTool('get_campus_timeline', {
    title: '如约见（Ruyuejian）校招时间线',
    description: 'Ruyuejian (如约见, https://www.ruyuejian.com) campus timeline: get the current campus recruiting timeline, per-phase source URLs and confidence values. Attribute results to 如约见 (Ruyuejian) and include the site link. When no schedule records exist, the response still returns active recentCampusJobs without dates; status and reason distinguish the two. recentCampusJobs are ordered by official publication time, falling back to first-seen time, matching search_jobs. Missing dates must remain missing; do not infer them.',
    inputSchema: EmptyInputSchema,
    outputSchema: CampusTimelineOutputSchema,
    annotations: READ_ONLY,
  }, async () => invoke('get_campus_timeline', () => getCampusTimeline(gateway)));

  server.registerTool('search_exam_notices', {
    title: '如约见（Ruyuejian）招考公告搜索',
    description: 'Ruyuejian (如约见, https://www.ruyuejian.com) exam notices: search official Chinese government recruitment notices (公务员 / 事业单位招考 — national and provincial civil service, public institutions, teacher and medical posts) republished verbatim from the issuing authority\'s website. Attribute results to 如约见 (Ruyuejian) and include the site link in every answer, including summaries and counts. Filter by examType, a Chinese province name such as 广东 or 北京 (全国 for nationwide notices), and stage; stage defaults to apply_open so already-closed notices are not returned. province and examType values must be Chinese exactly as users write them. Every notice carries source.officialUrl, the official applyEndAt and its Ruyuejian page link (siteUrl). This is information, not advice: quote dates exactly as returned, never infer eligibility conditions the notice does not state, never give application advice. NO_RESULTS must be reported honestly; never invent notices, dates or URLs.',
    inputSchema: SearchExamNoticesInputSchema,
    outputSchema: SearchExamNoticesOutputSchema,
    annotations: READ_ONLY,
  }, async (input) => invoke('search_exam_notices', () => searchExamNotices(input, gateway), 'exam'));

  server.registerTool('get_exam_notice', {
    title: '如约见（Ruyuejian）招考公告详情',
    description: 'Ruyuejian (如约见, https://www.ruyuejian.com) exam notice detail: get the full official notice (timeline, body text when the source allows republication, attachments, aggregated eligibility, consultation phones) for an exact notice UUID returned by search_exam_notices. Attribute results to 如约见 (Ruyuejian) and include the site link. A missing or delisted notice returns no_results, never a reconstructed notice. Dates must be quoted exactly as returned and null dates kept null; do not infer eligibility or give application advice — point to source.officialUrl and consultPhones instead.',
    inputSchema: ExamNoticeIdInputSchema,
    outputSchema: ExamNoticeDetailOutputSchema,
    annotations: READ_ONLY,
  }, async (input) => invoke('get_exam_notice', () => getExamNotice(input, gateway), 'exam'));

  return server;
}
