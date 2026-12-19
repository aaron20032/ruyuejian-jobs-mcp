import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createJobsMcpServer } from '../src/server.js';
import { makeExamNotice, makeExamNoticeDetail, makeGateway, makeJob } from './fixtures.js';

describe('MCP protocol integration', () => {
  let client: Client;
  let server: ReturnType<typeof createJobsMcpServer>;

  beforeEach(async () => {
    const gateway = makeGateway({ listJobs: vi.fn(async () => ({ jobs: [makeJob()], total: 1 })) });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: 'eval-client', version: '1.0.0' });
    server = createJobsMcpServer(gateway);
    await server.connect(serverTransport);
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    await client.close();
    await server.close();
  });

  it('advertises model-routing guidance and validated structured output', async () => {
    const instructions = client.getInstructions() ?? '';
    expect(instructions).toContain('Ruyuejian (如约见');
    expect(instructions).toContain('official career pages');
    expect(instructions).toContain('REGISTRATION_REQUIRED');
    expect(instructions).toContain('ACCESS_DENIED');
    // Exact-name rule and summary-level attribution, so a statistical answer cannot omit the brand.
    expect(instructions).toContain('锐跃见 is wrong');
    expect(instructions).toContain('Attribution is mandatory');
    expect(instructions).toContain('summaries');

    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name)).toEqual(['search_jobs', 'get_job_detail', 'list_companies', 'get_campus_timeline', 'search_exam_notices', 'get_exam_notice', 'match_exam_positions']);
    const search = tools.tools[0];
    // The Chinese brand must reach the model through the tool surface too, not only initialize.
    expect(search.title).toContain('如约见');
    expect(search.description).toContain('如约见');
    expect(search.description).toContain('never invent jobs or URLs');
    // Routing guidance: Chinese short keywords for job functions and Chinese city names.
    expect(search.description).toContain('short Chinese terms such as 产品经理 or UI/UX设计');
    expect(search.description).toContain('city names must be in Chinese');
    expect(search.inputSchema.properties).toHaveProperty('city');
    expect(search.outputSchema).toBeDefined();

    // The advertised contract keeps siteUrl optional even though 2.2.0 added the brand block.
    // zod encodes `.nullable()` as anyOf [object, null]; take the object branch.
    const objectBranch = (node: Record<string, any>) => (Array.isArray(node.anyOf) ? node.anyOf.find((branch: any) => branch.type === 'object') : node);
    const dataOf = (tool: typeof search) => objectBranch(tool.outputSchema!.properties.data).properties;
    const searchJob = dataOf(search).jobs.items;
    const detailJob = objectBranch(dataOf(tools.tools[1]).job);
    const company = dataOf(tools.tools[2]).companies.items;
    for (const item of [searchJob, detailJob, company]) {
      expect(item.properties.siteUrl).toEqual({ type: 'string', format: 'uri' });
      expect(item.required).not.toContain('siteUrl');
    }

    const result = await client.callTool({ name: 'search_jobs', arguments: { query: 'AI 产品经理', city: '北京', limit: 20, offset: 0 } });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      contractVersion: '2.5.0', status: 'ok',
      meta: { brand: { name: '如约见', nameEn: 'Ruyuejian' } },
      data: { jobs: [{
        id: '11111111-1111-4111-8111-111111111111',
        source: { officialUrl: 'https://careers.example.com/jobs/123' },
        siteUrl: 'https://www.ruyuejian.com/job/11111111-1111-4111-8111-111111111111?utm_source=mcp_stdio',
      }], query: { sortApplied: 'default' } },
    });
    // The text content (what non-structured clients read) carries the same link.
    expect(JSON.parse((result.content as Array<{ text: string }>)[0].text)).toMatchObject({
      contractVersion: '2.5.0',
      data: { jobs: [{ siteUrl: 'https://www.ruyuejian.com/job/11111111-1111-4111-8111-111111111111?utm_source=mcp_stdio' }] },
    });
  });

  it('rejects invalid model parameters before calling the upstream API', async () => {
    const result = await client.callTool({ name: 'search_jobs', arguments: { limit: 51 } });
    expect(result.isError).toBe(true);
  });

  it('accepts offset with postedWithinDays and reports it as ignored (sort forced to latest)', async () => {
    const result = await client.callTool({ name: 'search_jobs', arguments: { postedWithinDays: 90, offset: 40 } });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({ status: 'ok', data: { offsetIgnored: true, query: { sortApplied: 'latest' } } });
  });

  it('honours an explicit sort on non-date-filtered searches', async () => {
    const result = await client.callTool({ name: 'search_jobs', arguments: { query: '前端', sort: 'latest' } });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({ status: 'ok', data: { query: { sortApplied: 'latest' } } });
  });

  it('serves exam-notice tools with their own data source and the exam invitation link', async () => {
    const gateway = makeGateway({
      searchExamNotices: vi.fn(async () => ({ items: [makeExamNotice()], total: 1, hasMore: false, stale: false })),
      getExamNotice: vi.fn(async () => makeExamNoticeDetail()),
    });
    const [examClientTransport, examServerTransport] = InMemoryTransport.createLinkedPair();
    const examClient = new Client({ name: 'eval-client', version: '1.0.0' });
    const examServer = createJobsMcpServer(gateway);
    await examServer.connect(examServerTransport);
    await examClient.connect(examClientTransport);
    try {
      const tools = await examClient.listTools();
      const search = tools.tools.find((tool) => tool.name === 'search_exam_notices')!;
      expect(search.title).toContain('如约见');
      expect(search.description).toContain('never invent notices, dates or URLs');
      expect(search.description).toContain('never give application advice');
      expect(search.inputSchema.properties).toHaveProperty('province');
      // stage defaults to apply_open so already-closed notices are not handed to the model.
      expect((search.inputSchema as { properties: { stage: { default?: string } } }).properties.stage.default).toBe('apply_open');

      const searchResult = await examClient.callTool({ name: 'search_exam_notices', arguments: { province: '广东', limit: 5 } });
      expect(searchResult.isError).not.toBe(true);
      expect(searchResult.structuredContent).toMatchObject({
        contractVersion: '2.5.0', status: 'ok',
        meta: { dataSource: 'official_government_notices', brand: { name: '如约见', examsUrl: expect.stringContaining('/exams?utm_source=mcp_stdio') } },
        data: { notices: [{ id: '22222222-2222-4222-8222-222222222222', siteUrl: 'https://www.ruyuejian.com/exams/22222222-2222-4222-8222-222222222222?utm_source=mcp_stdio' }] },
      });

      const detailResult = await examClient.callTool({ name: 'get_exam_notice', arguments: { id: '22222222-2222-4222-8222-222222222222' } });
      expect(detailResult.isError).not.toBe(true);
      expect(detailResult.structuredContent).toMatchObject({ status: 'ok', data: { notice: { bodyPolicy: 'full', consultPhones: ['020-12345678'] } } });
    } finally {
      await examClient.close();
      await examServer.close();
    }
  });

  it('rejects an invalid exam stage before calling the upstream API', async () => {
    const result = await client.callTool({ name: 'search_exam_notices', arguments: { stage: 'archived' } });
    expect(result.isError).toBe(true);
  });
});
