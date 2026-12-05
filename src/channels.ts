/**
 * Authorized downstream channels (e.g. directory platforms that call the hosted endpoint on behalf of
 * their own users). A platform gateway funnels every user through a handful of egress IPs, so the
 * per-IP edge budget buckets the whole channel together; a channel presents a shared secret instead and
 * gets its own edge budget, its own quota tier upstream, and its own utm_source on siteUrl links.
 *
 * Config: RUYUEJIAN_MCP_CHANNELS="baidu:<secret>,partner:<secret>" (comma separated name:secret; a
 * secret shorter than 16 chars is ignored). Credentials are accepted from, in order:
 *   - headers: X-Ruyuejian-Channel: <name>, X-Ruyuejian-Channel-Key: <secret>
 *   - query:   ?channel=<name>&key=<secret>
 *   - query:   ?ch=<name>.<secret>   (single-pair form, for platforms that append only one parameter)
 *
 * An invalid or unknown credential resolves to null and the request is treated as an ordinary caller:
 * a wrong secret must never widen limits, and no response may reveal whether a name exists.
 */
import { timingSafeEqual } from 'node:crypto';

export const CHANNEL_NAME_RE = /^[a-z0-9_-]{1,24}$/;

export interface ChannelCredential {
  name: string;
  secret: string;
}

type HeaderBag = Record<string, string | string[] | undefined>;

function headerValue(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] ?? '' : value ?? '').trim();
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** Parse `name:secret` pairs; malformed entries and weak secrets are dropped instead of failing startup. */
export function parseChannelConfig(raw: string | undefined): Map<string, string> {
  const channels = new Map<string, string>();
  for (const entry of (raw ?? '').split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const sep = trimmed.indexOf(':');
    if (sep <= 0) continue;
    const name = trimmed.slice(0, sep).trim();
    const secret = trimmed.slice(sep + 1).trim();
    if (!CHANNEL_NAME_RE.test(name) || secret.length < 16) continue;
    channels.set(name, secret);
  }
  return channels;
}

/**
 * Resolve the channel credential for one request. Returns null when absent or invalid, so callers
 * fall back to the per-IP budget and the anonymous quota tier.
 */
export function resolveChannelCredential(
  headers: HeaderBag,
  url: URL,
  channels: Map<string, string>,
): ChannelCredential | null {
  if (channels.size === 0) return null;

  let name = headerValue(headers['x-ruyuejian-channel']);
  let secret = headerValue(headers['x-ruyuejian-channel-key']);
  if (!name) name = (url.searchParams.get('channel') ?? '').trim();
  if (!secret) secret = (url.searchParams.get('key') ?? '').trim();
  if (!name) {
    const pair = (url.searchParams.get('ch') ?? '').trim();
    const dot = pair.indexOf('.');
    if (dot > 0) {
      name = pair.slice(0, dot);
      secret = pair.slice(dot + 1);
    }
  }

  if (!name || !secret || !CHANNEL_NAME_RE.test(name)) return null;
  const expected = channels.get(name);
  if (!expected || !safeEqual(secret, expected)) return null;
  return { name, secret };
}
