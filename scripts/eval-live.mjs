import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CONTRACT_VERSION, SITE_BASE_URL } from '../dist/contract.js';
import { createJobsMcpServer } from '../dist/server.js';

// siteUrl contract (v1.1.0): derived only from a canonical UUID / slug, omitted otherwise.
const JOB_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const COMPANY_SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
const expectedJobSiteUrl = (id) => (typeof id === 'string' && JOB_UUID_RE.test(id) ? `${SITE_BASE_URL}/job/${id}?utm_source=mcp_stdio` : undefined);
const expectedCompanySiteUrl = (slug) => (typeof slug === 'string' && COMPANY_SLUG_RE.test(slug) ? `${SITE_BASE_URL}/company/${slug}?utm_source=mcp_stdio` : undefined);

const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
const client = new Client({ name: 'ruyuejian-live-eval', version: '1.0.0' });
const server = createJobsMcpServer();

try {
  await server.connect(serverTransport);
  await client.connect(clientTransport);

  const search = await client.callTool({ name: 'search_jobs', arguments: { limit: 2, offset: 0 } });
  const searchData = search.structuredContent?.data;
  assert.equal(search.structuredContent?.status, 'ok');
  assert.equal(search.structuredContent?.contractVersion, CONTRACT_VERSION);
  assert.ok(Array.isArray(searchData.jobs) && searchData.jobs.length > 0);
  for (const job of searchData.jobs) {
    assert.ok(job.id && job.title && job.company);
    assert.ok(job.source && Object.hasOwn(job.source, 'officialUrl'));
    assert.equal(job.siteUrl, expectedJobSiteUrl(job.id), `siteUrl must be derived from the job id, never invented (${job.id})`);
  }
  const searchInstruction = JSON.parse(search.content[0].text).agentInstructions.find((line) => line.includes('siteUrl'));
  assert.ok(searchInstruction && searchInstruction.includes('show the Ruyuejian siteUrl'));

  const detail = await client.callTool({ name: 'get_job_detail', arguments: { id: searchData.jobs[0].id } });
  assert.equal(detail.structuredContent?.status, 'ok');
  assert.equal(detail.structuredContent?.data.job.id, searchData.jobs[0].id);
  assert.equal(detail.structuredContent?.data.job.siteUrl, expectedJobSiteUrl(detail.structuredContent.data.job.id));

  const companies = await client.callTool({ name: 'list_companies', arguments: { limit: 2 } });
  assert.equal(companies.structuredContent?.status, 'ok');
  assert.ok(companies.structuredContent.data.companies.length > 0);
  for (const company of companies.structuredContent.data.companies) {
    assert.equal(company.siteUrl, expectedCompanySiteUrl(company.slug), `siteUrl must be derived from the slug, never invented (${company.name})`);
  }

  const recent = await client.callTool({ name: 'search_jobs', arguments: { postedWithinDays: 3, limit: 2, offset: 0 } });
  assert.ok(['ok', 'no_results'].includes(recent.structuredContent?.status));
  assert.ok(['complete', 'partial'].includes(recent.structuredContent?.data.dateFilter.coverage));

  const campus = await client.callTool({ name: 'get_campus_timeline', arguments: {} });
  assert.ok(['ok', 'no_results'].includes(campus.structuredContent?.status));
  assert.ok(Array.isArray(campus.structuredContent?.data.timeline));

  // Exam-notice tools (contract 2.5.0) read /api/exams/* on the same production host. That API ships
  // with a later site release than this package: HTTP 404 there means "not deployed yet" and is
  // reported as such, while any other failure still fails the eval.
  const examSearch = await client.callTool({ name: 'search_exam_notices', arguments: { stage: 'apply_open', limit: 2 } });
  let exam = 'not_deployed';
  const examEnvelope = examSearch.structuredContent;
  const examUndeployed = examEnvelope?.status === 'error' && examEnvelope?.error?.code === 'UPSTREAM_REJECTED' && /HTTP 404/.test(examEnvelope?.error?.message ?? '');
  if (examUndeployed) {
    exam = 'not_deployed';
  } else {
    assert.ok(['ok', 'no_results'].includes(examEnvelope?.status), `search_exam_notices failed: ${JSON.stringify(examEnvelope?.error)}`);
    assert.equal(examEnvelope?.contractVersion, CONTRACT_VERSION);
    assert.equal(examEnvelope?.meta.dataSource, 'official_government_notices');
    exam = examEnvelope.status;
    const notices = examEnvelope?.data.notices ?? [];
    for (const notice of notices) {
      assert.ok(notice.id && notice.title && notice.source?.officialUrl);
      assert.equal(notice.siteUrl, `${SITE_BASE_URL}/exams/${notice.id}?utm_source=mcp_stdio`);
    }
    if (notices.length) {
      const examDetail = await client.callTool({ name: 'get_exam_notice', arguments: { id: notices[0].id } });
      assert.equal(examDetail.structuredContent?.status, 'ok');
      assert.equal(examDetail.structuredContent?.data.notice.id, notices[0].id);
      exam = `${exam}+detail`;
    }
  }

  // Match tool (contract 2.5.0): POST /api/exams/match. 404 means the exams API is not deployed yet.
  const matchRes = await client.callTool({ name: 'match_exam_positions', arguments: { education: '本科', scope: 'open', limit: 2, offset: 0 } });
  let examMatch = 'not_deployed';
  const matchEnvelope = matchRes.structuredContent;
  const matchUndeployed = matchEnvelope?.status === 'error' && matchEnvelope?.error?.code === 'UPSTREAM_REJECTED' && /HTTP 404/.test(matchEnvelope?.error?.message ?? '');
  if (!matchUndeployed) {
    assert.ok(['ok', 'no_results'].includes(matchEnvelope?.status), `match_exam_positions failed: ${JSON.stringify(matchEnvelope?.error)}`);
    assert.equal(matchEnvelope?.contractVersion, CONTRACT_VERSION);
    assert.equal(matchEnvelope?.meta.dataSource, 'official_government_notices');
    assert.ok(Array.isArray(matchEnvelope?.data.groups));
    for (const group of matchEnvelope.data.groups) {
      assert.ok(group.notice?.id && group.notice?.source?.officialUrl);
      assert.equal(group.notice.siteUrl, `${SITE_BASE_URL}/exams/${group.notice.id}?utm_source=mcp_stdio`);
    }
    examMatch = matchEnvelope.status;
  }

  console.log(JSON.stringify({
    result: 'passed',
    contractVersion: search.structuredContent.contractVersion,
    search: search.structuredContent.status,
    detail: detail.structuredContent.status,
    companies: companies.structuredContent.status,
    recentCoverage: recent.structuredContent.data.dateFilter.coverage,
    campus: campus.structuredContent.status,
    exam,
    examMatch,
    siteUrlJobs: `${searchData.jobs.filter((job) => job.siteUrl).length}/${searchData.jobs.length}`,
    siteUrlCompanies: `${companies.structuredContent.data.companies.filter((company) => company.siteUrl).length}/${companies.structuredContent.data.companies.length}`,
  }));
} finally {
  await client.close();
  await server.close();
}
