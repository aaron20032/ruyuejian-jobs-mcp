#!/usr/bin/env node
/**
 * Streamable HTTP entry for ruyuejian-jobs-mcp (remote-first transport).
 *
 * The tool surface is identical to stdio: both transports attach to the same
 * createJobsMcpServer() factory, so the data contract, provenance rules and
 * anti-fabrication instructions never diverge between local and remote.
 *
 * Mode: stateless. Every POST gets a fresh McpServer + transport bound to a single
 * shared JobsApi gateway. Read-only tools carry no session state, so this scales
 * horizontally without sticky sessions. The shared gateway keeps api.ts's upstream
 * budget meaningful across all clients of this process (RUYUEJIAN_MCP_UPSTREAM_RATE_LIMIT,
 * default 30/min).
 *
 * Edge defenses (the local stdio bucket cannot isolate clients on a public endpoint):
 *   - per-IP sliding-window rate limit (server-side, enforced before any tool work; keyed on
 *     proxy-written X-Real-IP / right-most XFF, never the spoofable left-most XFF entry)
 *   - signed channels (directory platforms whose gateway shares one egress IP): their own
 *     per-channel budget instead of the per-IP one, their own upstream quota tier, and
 *     utm_source=mcp_<name> on siteUrl links (see channels.ts)
 *   - optional bearer token (RUYUEJIAN_MCP_HTTP_TOKEN); unset = public read-only
 *   - narrow scraper User-Agent block, consistent with the project's crawler stance
 *   - the same proxy-verified IP is relayed to the jobs API as the only X-Forwarded-For entry,
 *     so its quota is attributed per caller instead of to this process's socket address
 *
 * Deployment is a gated production step (see PUBLISHING.md). This file only serves;
 * it does not publish registry metadata or touch the production host.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { pathToFileURL } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { DEFAULT_API_BASE_URL, JobsApi, withClientIp, type JobsGateway } from './api.js';
import { setMcpSurface, withMcpSurface } from './contract.js';
import { parseChannelConfig, resolveChannelCredential } from './channels.js';
import { createJobsMcpServer } from './server.js';
import { createRateLimiter } from './rateLimit.js';

export interface HttpServerOptions {
  /** Upstream gateway; defaults to a single shared JobsApi (keeps the upstream budget global). */
  gateway?: JobsGateway;
  host?: string;
  port?: number;
  /** MCP endpoint path. Default '/mcp'. */
  path?: string;
  /** Optional bearer token. When set, requests must send `Authorization: Bearer <token>`. */
  token?: string;
  /** Per-IP requests allowed per minute. Default 60. */
  rateLimitPerMinute?: number;
  /**
   * Authorized downstream channels (name -> secret). Empty disables channel credentials. A valid channel
   * gets its own edge budget instead of the per-IP one, which a platform gateway would exhaust instantly.
   */
  channels?: Map<string, string>;
  /** Per-channel requests allowed per minute. Default 150. */
  channelRateLimitPerMinute?: number;
  /** Upstream calls per minute for the shared gateway. Defaults to RUYUEJIAN_MCP_UPSTREAM_RATE_LIMIT / 30. */
  upstreamRateLimitPerMinute?: number;
  /** Block obvious scraper User-Agents. Default true. */
  blockBots?: boolean;
  /**
   * Trust proxy-written client IP headers: `X-Real-IP`, then the right-most `X-Forwarded-For`
   * entry. Default false (socket address). The client-controlled left-most XFF entry is never read.
   * Also gates relaying that IP to the jobs API as X-Forwarded-For (per-caller quota attribution).
   */
  trustProxy?: boolean;
  /** Injectable clock for the edge limiter (tests). */
  now?: () => number;
  /** Startup/diagnostic logger. Defaults to console.error. */
  logger?: (line: string) => void;
}

const BOT_UA = /bot|spider|crawler|scrapy|playwright|headlesschrome|python-requests|ahrefs|semrush|bytespider|gptbot|claudebot|ccbot/i;

function sendJson(res: ServerResponse, status: number, body: unknown, extraHeaders: Record<string, string> = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
    // EdgeOne follows origin Cache-Control; health/error JSON must not be cached at the edge.
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(payload);
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function headerString(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value.join(',') : value ?? '';
}

/** Proxy-written client address: `X-Real-IP` (nginx overwrites it with `$remote_addr`), else the right-most XFF entry. */
function proxyClientIp(req: IncomingMessage): string | undefined {
  const realIp = headerString(req.headers['x-real-ip']).split(',').pop()?.trim();
  if (realIp) return realIp;
  return headerString(req.headers['x-forwarded-for']).split(',').pop()?.trim() || undefined;
}

/**
 * Resolve the rate-limit key for a request that arrived through the trusted reverse proxy.
 *
 * The left-most X-Forwarded-For entry is client-controlled (nginx `$proxy_add_x_forwarded_for`
 * preserves whatever the client sent and appends `$remote_addr` on the right), so a client
 * rotating that value would get a fresh bucket per request. Only proxy-written values are read.
 */
function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  return (trustProxy ? proxyClientIp(req) : undefined) ?? req.socket.remoteAddress ?? 'unknown';
}

/**
 * Caller IP relayed to the jobs API as X-Forwarded-For (its `trust proxy` is 1 hop, so the single
 * entry resolves to the caller). Only a proxy-written literal IP qualifies: without trustProxy the
 * socket address is the proxy itself, and a non-literal value would be forwarded as a bogus subject.
 */
function forwardableClientIp(req: IncomingMessage, trustProxy: boolean): string | undefined {
  const candidate = trustProxy ? proxyClientIp(req) : undefined;
  return candidate && isIP(candidate) ? candidate : undefined;
}

/**
 * Build (but do not listen on) the HTTP server. Exported so tests can inject a mock
 * gateway and tight limits, and so an operator can embed it behind their own proxy.
 */
export function createJobsHttpServer(options: HttpServerOptions = {}): Server {
  // Default surface for hosted traffic; authorized channel requests override it per request (see handle).
  setMcpSurface('hosted');
  const gateway = options.gateway ?? new JobsApi(
    process.env.RUYUEJIAN_API_BASE_URL || DEFAULT_API_BASE_URL,
    fetch,
    Date.now,
    options.upstreamRateLimitPerMinute,
  );
  const path = options.path ?? '/mcp';
  const token = options.token;
  const blockBots = options.blockBots ?? true;
  const trustProxy = options.trustProxy ?? false;
  const channels = options.channels ?? parseChannelConfig(process.env.RUYUEJIAN_MCP_CHANNELS);
  const limiter = createRateLimiter({
    limit: options.rateLimitPerMinute ?? 60,
    windowMs: 60_000,
    now: options.now,
  });
  const channelLimiter = createRateLimiter({
    limit: options.channelRateLimitPerMinute ?? 150,
    windowMs: 60_000,
    now: options.now,
  });

  return createServer((req, res) => {
    void handle(req, res).catch((error) => {
      if (!res.headersSent) sendJson(res, 500, { error: 'internal_error' });
      else res.end();
      options.logger?.(`http handler error: ${error instanceof Error ? error.message : String(error)}`);
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://localhost');

    // CORS for browser-based MCP clients. Public read-only data, no credentials.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID');
    res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (url.pathname === '/healthz') {
      sendJson(res, 200, { status: 'ok', transport: 'streamable-http' });
      return;
    }

    if (url.pathname !== path) {
      sendJson(res, 404, { error: 'not_found', message: `MCP endpoint is ${path}` });
      return;
    }

    // A signed channel is a vetted platform; its gateway UA is not a scraper signal, so the UA block only
    // applies to unidentified callers.
    const channel = resolveChannelCredential(req.headers, url, channels);

    const ua = req.headers['user-agent'] ?? '';
    if (blockBots && !channel && BOT_UA.test(ua)) {
      sendJson(res, 403, { error: 'forbidden', message: 'Automated scraping clients are not permitted on this endpoint.' });
      return;
    }

    if (token) {
      const header = req.headers.authorization ?? '';
      const presented = header.startsWith('Bearer ') ? header.slice(7) : '';
      if (!presented || !safeEqual(presented, token)) {
        sendJson(res, 401, { error: 'unauthorized', message: 'A valid bearer token is required.' }, { 'WWW-Authenticate': 'Bearer' });
        return;
      }
    }

    const ip = clientIp(req, trustProxy);
    // Channel traffic is bucketed by channel name, not by the gateway IP shared by all of its users.
    const verdict = channel ? channelLimiter.check(channel.name) : limiter.check(ip);
    if (!verdict.allowed) {
      const retryAfterSeconds = Math.ceil(verdict.retryAfterMs / 1000);
      const message = channel
        ? 'Channel request budget exhausted; retry later.'
        : 'Per-IP request budget exhausted; retry later.';
      sendJson(res, 429, { error: 'rate_limited', message }, { 'Retry-After': String(retryAfterSeconds) });
      return;
    }

    // Stateless: a fresh server + transport per request, sharing the upstream gateway.
    const mcp = createJobsMcpServer(withClientIp(gateway, forwardableClientIp(req, trustProxy), channel ?? undefined));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void mcp.close();
    });
    await withMcpSurface({ surface: 'hosted', channel: channel?.name ?? null }, async () => {
      await mcp.connect(transport);
      await transport.handleRequest(req, res);
    });
  }
}

/** Read configuration from the environment and start listening. Used by the bin entry. */
export function startFromEnv(env: NodeJS.ProcessEnv = process.env): Server {
  const logger = (line: string) => console.error(line);
  const port = Number(env.RUYUEJIAN_MCP_HTTP_PORT ?? env.PORT ?? 8080);
  const host = env.RUYUEJIAN_MCP_HTTP_HOST ?? '127.0.0.1';
  const path = env.RUYUEJIAN_MCP_HTTP_PATH ?? '/mcp';
  const rateLimitPerMinute = Number(env.RUYUEJIAN_MCP_HTTP_RATE_LIMIT ?? 60);
  const channels = parseChannelConfig(env.RUYUEJIAN_MCP_CHANNELS);
  const channelRateLimitPerMinute = Number(env.RUYUEJIAN_MCP_HTTP_CHANNEL_RATE_LIMIT ?? 150);
  const upstreamRateLimitPerMinute = Number(env.RUYUEJIAN_MCP_UPSTREAM_RATE_LIMIT ?? 0);
  const server = createJobsHttpServer({
    host,
    port,
    path,
    token: env.RUYUEJIAN_MCP_HTTP_TOKEN || undefined,
    rateLimitPerMinute: Number.isFinite(rateLimitPerMinute) && rateLimitPerMinute > 0 ? rateLimitPerMinute : 60,
    channels,
    channelRateLimitPerMinute:
      Number.isFinite(channelRateLimitPerMinute) && channelRateLimitPerMinute > 0 ? channelRateLimitPerMinute : 150,
    upstreamRateLimitPerMinute:
      Number.isFinite(upstreamRateLimitPerMinute) && upstreamRateLimitPerMinute > 0 ? upstreamRateLimitPerMinute : undefined,
    blockBots: env.RUYUEJIAN_MCP_BLOCK_BOTS !== '0',
    trustProxy: env.RUYUEJIAN_MCP_TRUST_PROXY === '1',
    logger,
  });
  server.listen(port, host, () => {
    logger(JSON.stringify({
      event: 'mcp_http_listening',
      host,
      port,
      path,
      auth: env.RUYUEJIAN_MCP_HTTP_TOKEN ? 'bearer' : 'public',
      rateLimitPerMinute,
      channels: [...channels.keys()],
      channelRateLimitPerMinute,
      upstream: env.RUYUEJIAN_API_BASE_URL ?? DEFAULT_API_BASE_URL,
    }));
  });
  return server;
}

const invokedPath = process.argv[1] ? pathToFileURL(process.argv[1]).href : '';
if (import.meta.url === invokedPath) {
  startFromEnv();
}