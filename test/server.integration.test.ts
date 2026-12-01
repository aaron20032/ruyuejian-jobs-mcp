import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createJobsMcpServer } from '../src/server.js';
import { makeGateway, makeJob } from './fixtures.js';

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
    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name)).toEqual(['search_jobs', 'get_job_detail', 'list_companies', 'get_campus_timeline']);
    const search = tools.tools[0];
    expect(search.description).toContain('never invent jobs or URLs');
    // Routing guidance: Chinese short keywords for job functions and Chinese city names.
    expect(search.description).toContain('short Chinese terms such as 产品经理 or UI/UX设计');
    expect(search.description).toContain('city names must be in Chinese');
    expect(search.inputSchema.properties).toHaveProperty('city');
    expect(search.outputSchema).toBeDefined();

    // The advertised contract declares the additive siteUrl field as optional (backward compatible).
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
      contractVersion: '1.1.0', status: 'ok',
      data: { jobs: [{
        id: '11111111-1111-4111-8111-111111111111',
        source: { officialUrl: 'https://careers.example.com/jobs/123' },
        siteUrl: 'https://www.ruyuejian.com/job/11111111-1111-4111-8111-111111111111',
      }] },
    });
    // The text content (what non-structured clients read) carries the same link.
    expect(JSON.parse((result.content as Array<{ text: string }>)[0].text)).toMatchObject({
      contractVersion: '1.1.0',
      data: { jobs: [{ siteUrl: 'https://www.ruyuejian.com/job/11111111-1111-4111-8111-111111111111' }] },
    });
  });

  it('rejects invalid model parameters before calling the upstream API', async () => {
    const result = await client.callTool({ name: 'search_jobs', arguments: { limit: 51 } });
    expect(result.isError).toBe(true);
  });
});
