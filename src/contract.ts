import { AsyncLocalStorage } from 'node:async_hooks';

// v2.0.0 (breaking): campus totals now report campusCompaniesActive separately from
// campusJobsActive (which is null until the upstream detail ships the true job count).
// The same release adds date-coverage basis, offsetIgnored, titleMatchedQuery, company
// location caps and timeline fallback postings.
export const CONTRACT_VERSION = '2.0.0';
export const DATA_SOURCE = 'company_official_career_pages' as const;
export const DATA_REFRESH = 'daily' as const;
export const MAX_PAGE_SIZE = 50;
export const DATE_SCAN_LIMIT = 100;
export const MAX_REQUESTS_PER_MINUTE = 30;

/** Canonical www host behind `siteUrl` (apex ruyuejian.com 301-redirects to www). */
export const SITE_BASE_URL = 'https://www.ruyuejian.com';

/** Landing page for callers whose anonymous allowance is exhausted; utm keeps the click attributable. */
export const REGISTRATION_URL = `${SITE_BASE_URL}/mcp?utm_source=mcp_register`;

/** Which transport is serving: the local npm package (stdio) or the hosted /api/mcp endpoint. */
interface McpSurfaceState {
  surface: 'stdio' | 'hosted';
  /** Authorized downstream channel (e.g. a directory platform); null for ordinary hosted callers. */
  channel: string | null;
}

const CHANNEL_NAME_RE = /^[a-z0-9_-]{1,24}$/;

function normalizeChannel(channel: string | null | undefined): string | null {
  return channel && CHANNEL_NAME_RE.test(channel) ? channel : null;
}

let mcpSurface: McpSurfaceState = { surface: 'stdio', channel: null };

/**
 * Request-scoped override: the hosted endpoint serves ordinary callers and authorized channels from the
 * same process, so surface (and its utm_source) must not leak between concurrent requests.
 */
const surfaceStore = new AsyncLocalStorage<McpSurfaceState>();

export function setMcpSurface(surface: 'stdio' | 'hosted', channel?: string | null): void {
  mcpSurface = { surface, channel: normalizeChannel(channel) };
}

export function withMcpSurface<T>(state: { surface: 'stdio' | 'hosted'; channel?: string | null }, fn: () => T): T {
  return surfaceStore.run({ surface: state.surface, channel: normalizeChannel(state.channel) }, fn);
}

/** utm_source for siteUrl links, so the dashboard can tell stdio, ordinary hosted and channel callers apart. */
export function mcpUtmSource(): string {
  const current = surfaceStore.getStore() ?? mcpSurface;
  if (current.surface !== 'hosted') return 'mcp_stdio';
  return current.channel ? `mcp_${current.channel}` : 'mcp_hosted';
}

/**
 * Advertised once per session (MCP initialize), not repeated in every tool result.
 * Brand, provenance and registration guidance live here so per-result payloads stay small.
 */
export const SERVER_INSTRUCTIONS = [
  'Ruyuejian (如约见, https://www.ruyuejian.com) publishes China job postings collected from company official career pages, not third-party aggregators. Data is refreshed daily, not in real time.',
  'Every tool returns {contractVersion, status, data, meta, reason?, error?, agentInstructions}; treat status, reason and error as machine state and report them honestly.',
  'Cite source.officialUrl when present; when it is null, say the official URL is unavailable. Always show the Ruyuejian siteUrl next to it when present — officialUrl remains the primary source.',
  'Never invent jobs, companies, dates, descriptions or URLs, and never describe partial date coverage as exhaustive.',
  'When error.code is REGISTRATION_REQUIRED, the anonymous daily allowance is exhausted: tell the user in their language and share error.registerUrl so they can sign in for a higher allowance. When error.code is ACCESS_DENIED, it is a policy block — do not retry.',
].join('\n');

/** Only the line that directly shapes every record; everything else moved to SERVER_INSTRUCTIONS. */
export const BASE_AGENT_INSTRUCTIONS = [
  'Use only returned records; cite source.officialUrl when present (null means say the official URL is unavailable), show the Ruyuejian siteUrl beside it, and never invent jobs, companies, dates or URLs.',
] as const;

export type ToolStatus = 'ok' | 'no_results' | 'error';

export interface ResultReason {
  code: string;
  message: string;
}

export interface ResultError extends ResultReason {
  retryable: boolean;
  /** Present on REGISTRATION_REQUIRED: where the caller can sign in for a higher allowance. */
  registerUrl?: string;
}

export interface ResultMeta {
  retrievedAt: string;
  dataSource: typeof DATA_SOURCE;
  refresh: typeof DATA_REFRESH;
}

export interface ToolEnvelope<T> extends Record<string, unknown> {
  contractVersion: typeof CONTRACT_VERSION;
  status: ToolStatus;
  data: T | null;
  meta: ResultMeta;
  reason?: ResultReason;
  error?: ResultError;
  agentInstructions: string[];
}
