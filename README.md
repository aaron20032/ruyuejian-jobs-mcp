# Ruyuejian Jobs MCP

Search China tech jobs from companies' **official career pages** and official government recruitment notices (公务员 / 事业单位招考), directly inside Claude, Cursor, Codex, or another MCP client. Every result preserves its official source URL when available, source publication time, first-seen time, and a `siteUrl` link to its page on Ruyuejian.

**Jobs are collected from public official career pages and refreshed daily; exam notices are collected from the issuing authority's site and refreshed hourly. Neither is real time.** Delisted jobs are removed by source-reachability checks and the existing delisting pipeline; delisted exam notices drop out of listings and detail pages. No API key is required; the server is read-only.

**About the publisher.** Ruyuejian (Chinese name 如约见, <https://www.ruyuejian.com>) is an AI job-search and career-growth platform for the China market; this MCP server is its read-only jobs and exam-notices data service. Ruyuejian is unrelated to 如约出行 (city transport services) and to 同城约见 (local dating apps).

## Links

- Official site: <https://www.ruyuejian.com>
- MCP product page (setup guides, client matrix, FAQ): <https://www.ruyuejian.com/mcp>
- Hosted endpoint (Streamable HTTP): <https://www.ruyuejian.com/api/mcp>
- Source code: <https://github.com/aaron20032/ruyuejian-jobs-mcp>
- Publisher profile on GitHub: <https://github.com/aaron20032>
- npm: <https://www.npmjs.com/package/ruyuejian-jobs-mcp>
- Official MCP Registry entry: `com.ruyuejian/ruyuejian-jobs-mcp`

## Quick start

Remote Streamable HTTP (recommended — no install, no Node.js):

```json
{
  "mcpServers": {
    "ruyuejian-jobs": {
      "type": "streamable-http",
      "url": "https://www.ruyuejian.com/api/mcp"
    }
  }
}
```

> Connecting through ModelScope's MCP plaza (魔搭)? The "Remote" configuration shown there is a per-visitor temporary address (it contains auth information and expires in about 24 hours). For long-term use, use the direct endpoint above — no token, no expiry. The service key in that platform-generated config (`ruyuejian-jobs-mcp`) is only an alias: rename it to `ruyuejian-jobs` when pasting if you like; both point to the same service.

Local stdio (fallback, needs Node.js 20+):

```json
{
  "mcpServers": {
    "ruyuejian-jobs": {
      "command": "npx",
      "args": ["-y", "ruyuejian-jobs-mcp"]
    }
  }
}
```

Per-client setup (Claude Code, Codex, WorkBuddy, TRAE, 豆包, …) is under [Clients](#clients).

## 30-second example

User: `帮我找北京最近三天发布的 AI 产品经理岗位，给出官网链接。`

The client should call:

```json
{
  "query": "AI 产品经理",
  "city": "北京",
  "postedWithinDays": 3,
  "limit": 20,
  "offset": 0
}
```

The response contains active matching jobs with `source.officialUrl`, `source.publishedAt`, `source.firstSeenAt`, and `siteUrl` (the job's page on Ruyuejian, to show next to the official URL). If `dateFilter.coverage` is `partial`, the agent must say the scan was incomplete rather than claiming these are all matching jobs. `upstreamTotal` counts all upstream matches before the date window — never report it as the number of jobs in the last three days.

## Copy-paste prompts

After connecting, paste these into the chat. They rely only on the real tool inputs (job tools: `query`, `city`, `company`, `recruitmentType`, `postedWithinDays`; exam tools: `examType`, `province`, `city`, `stage`, `q`, `sort`, and the literal criteria of `match_exam_positions`); salary and education are returned fields the agent can show and compare, never server-side filters.

Jobs:

- 帮我找北京最近三天发布的 AI 产品经理岗位，给出官网链接。
- 深圳和上海在招的数据分析岗位各列 5 个，给出公司名和官网链接。
- 搜一下字节跳动目前在招的岗位。
- 最近有哪些公司有校招时间线？列出阶段和官网链接。

Exam notices:

- 北京现在还能报名的公务员和事业单位招考有哪些？给出官方公告链接。
- 最近一个月发布的事业单位招考公告有哪些？按报名截止时间排序。
- 帮我看看这个公告的职位表，我是本科计算机专业、非党员，哪些岗位可以报？把需要再核对的也列出来并附原文。

## Clients

Two transports are available and share one tool surface and data contract:

- **Remote Streamable HTTP (recommended)** — zero install, no Node.js, no cold-start download. Point your client at the hosted endpoint, which is live in production.
- **Local stdio** — fallback for clients that only accept a local command, or for offline / self-hosted use.

### Remote Streamable HTTP (recommended)

Point any MCP client that supports remote servers at `https://www.ruyuejian.com/api/mcp`.

Generic `mcpServers` (URL form): use the remote entry from [Quick start](#quick-start).

Claude Code:

```bash
claude mcp add --transport http ruyuejian-jobs https://www.ruyuejian.com/api/mcp
```

Codex (OpenAI) — the Codex CLI and the IDE extension share `~/.codex/config.toml`:

```toml
[mcp_servers.ruyuejian-jobs]
url = "https://www.ruyuejian.com/api/mcp"
```

Command-line equivalent:

```bash
codex mcp add ruyuejian-jobs --url https://www.ruyuejian.com/api/mcp
```

The hosted endpoint is public, read-only and rate-limited per IP. If the operator enabled a bearer token, send `Authorization: Bearer <token>`.

> The hosted endpoint is live in production and is the recommended (remote-first) transport. Any change to it is a production deployment and goes through the project's gated release process (see [PUBLISHING.md](./PUBLISHING.md)); self-hosting the HTTP server (below) and the local stdio package remain available as alternatives.

### Local stdio (fallback)

```json
{
  "mcpServers": {
    "ruyuejian-jobs": {
      "command": "npx",
      "args": ["-y", "ruyuejian-jobs-mcp"]
    }
  }
}
```

Claude Code:

```bash
claude mcp add ruyuejian-jobs -- npx -y ruyuejian-jobs-mcp
```

Node.js 20 or newer is required. For a local checkout, build with `npm run build`, then use `node /absolute/path/to/mcp/dist/index.js` as the command instead.

### Self-hosting the HTTP endpoint

The same package ships an HTTP entry. Build, then run it behind your own reverse proxy:

```bash
npm run build
npm run start:http            # node dist/http.js
# or: npx -y ruyuejian-jobs-mcp-http
```

Environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `RUYUEJIAN_MCP_HTTP_HOST` | `127.0.0.1` | Bind address; set `0.0.0.0` only behind a proxy |
| `RUYUEJIAN_MCP_HTTP_PORT` (or `PORT`) | `8080` | Listen port |
| `RUYUEJIAN_MCP_HTTP_PATH` | `/mcp` | MCP endpoint path |
| `RUYUEJIAN_MCP_HTTP_TOKEN` | _(unset)_ | When set, requires `Authorization: Bearer <token>` |
| `RUYUEJIAN_MCP_HTTP_RATE_LIMIT` | `60` | Per-IP requests per minute |
| `RUYUEJIAN_MCP_CHANNELS` | _(unset)_ | `name:secret` pairs (secret ≥16 chars) for authorized downstream platforms whose gateway shares one egress IP. A signed channel — headers `X-Ruyuejian-Channel` + `X-Ruyuejian-Channel-Key`, or `?channel=<name>&key=<secret>`, or `?ch=<name>.<secret>` — gets the channel budget instead of the per-IP one, is exempt from the scraper UA block, carries its own upstream quota tier, and its siteUrl links use `utm_source=mcp_<name>` |
| `RUYUEJIAN_MCP_HTTP_CHANNEL_RATE_LIMIT` | `150` | Requests per minute per signed channel |
| `RUYUEJIAN_MCP_UPSTREAM_RATE_LIMIT` | `30` | Upstream calls per minute for this process's shared gateway (clamped to 30–600). Raise it when a signed channel drives real traffic; per-caller/channel daily quotas on the jobs API remain the abuse backstop |
| `RUYUEJIAN_MCP_BLOCK_BOTS` | `1` | Set `0` to disable the scraper User-Agent block |
| `RUYUEJIAN_MCP_TRUST_PROXY` | `0` | Set `1` to read the client IP from the proxy-written `X-Real-IP` (then the right-most `X-Forwarded-For` entry); the client-controlled left-most XFF entry is never used. The same IP (when a literal address) is relayed to the jobs API as the only `X-Forwarded-For` entry, so its quota is attributed per caller instead of per process |
| `RUYUEJIAN_API_BASE_URL` | `https://www.ruyuejian.com/api` | Upstream jobs API |

`GET /healthz` returns a liveness probe. The server is stateless (a fresh session per request), so it scales horizontally without sticky sessions; the per-IP limiter is per-instance, so put a shared limiter at the proxy when running multiple replicas. With `RUYUEJIAN_MCP_TRUST_PROXY=1` the proxy in front must overwrite `X-Real-IP` (nginx: `proxy_set_header X-Real-IP $remote_addr;`) or append to `X-Forwarded-For` — never pass the client's own header through unchanged, and if the proxy itself sits behind a CDN make sure it resolves the real client IP first (`set_real_ip_from` / `real_ip_header`). That verified IP is also the value sent upstream as `X-Forwarded-For` — a single entry, the client-supplied chain is never relayed — because the jobs API trusts exactly one proxy hop and resolves it to the caller.

## Tools

| Tool | Purpose | Important inputs |
| --- | --- | --- |
| `search_jobs` | Search active postings with provenance | `query`, `city`, `company`, `recruitmentType`, `limit`, `offset`, `postedWithinDays`, `sort` |
| `get_job_detail` | Read one active posting by UUID | `id` |
| `list_companies` | List companies and active-job counts | `query`, `city`, `recruitmentType`, `limit` |
| `get_campus_timeline` | Read campus phases, dates, source links and confidence; returns active `recentCampusJobs` (ordered by official publication time, falling back to first-seen time) without dates when no schedule exists | none |
| `search_exam_notices` | Search official government recruitment notices (公务员 / 事业单位招考) republished verbatim from the issuing authority's site | `examType`, `province`, `city`, `stage` (default `apply_open`), `q` (defaults to relevance ordering), `sort` (`deadline` / `latest` / `relevance`), `limit`, `offset` |
| `get_exam_notice` | Read one exam notice by UUID: timeline, body (per the source's republication policy), attachments, aggregated eligibility, consultation phones, interview list, related notices and campaign timeline | `id` |
| `match_exam_positions` | Pre-screen official position tables against literal criteria (education, major, political status, grassroots years, household province) → grouped 可报 / 不可报 / 需核对 results with per-dimension reasons | `education`, `major`, `politicalStatus`, `grassrootsYears`, `householdProvince`, `scope`, `limit`, `offset`, `positionsLimit` |

Use short title keywords such as `AI 产品经理`, not a full natural-language sentence. City values are normal names such as `北京`, not URL slugs.

Exam-tool boundaries (the three `*_exam_*` tools are information, not advice):

- `stage` is derived by Ruyuejian from `applyEndAt` (`apply_open` / `upcoming` / `apply_closed` / `exam_done`), or `published` when the notice states no deadline. It is not an official field; `stage` defaults to `apply_open` so closed notices are not returned by mistake, and `apply_closed` / `exam_done` use publication order unless `q` selects relevance (`data.query.sortApplied`). A free-text `q` defaults to `relevance` ordering (literal title match + trigram + semantic recall).
- Quote `applyEndAt` / `admitCardAt` / `writtenExamAt` / `interviewAt` exactly as returned. When `timePrecision` for a field is `date`, only the day is official — never state a time of day, never convert or round a deadline, and keep `null` dates null.
- `applicantCount` / `applicantCountLabel` / `competitionRatio` appear only when the notice itself publishes the applicant figure; never estimate them. `noticeKind`, `campaignId`, `campaignStage`, `stage` and `daysLeft` are derived by Ruyuejian, not official fields.
- `eligibility` is aggregated from the parsed position table; it is not an official eligibility statement. Never infer conditions the notice does not state or give application advice — point to `source.officialUrl` and `consultPhones`. `positionsCount: 0` with `positions_unparsed` means the table must be read on the official site.
- `get_exam_notice` additionally returns `interviewList` / `interviewSummary` (stated interview list), `relatedNotice` (conservatively matched earlier announcement of the same cycle — not an official relation), `referencedNotices` (other Ruyuejian notices whose full title appears verbatim in this body), `campaign` (Ruyuejian topical timeline with `missingStages` never to be filled from memory) and `contentUpdatedAt` / `lastSeenAt`.
- `match_exam_positions` requires at least one criterion, forwards criteria only to compute the response (Ruyuejian neither stores nor logs them; the agent must not claim to remember or save them — saving for alerts needs sign-in with separate consent), and returns literal-condition pre-screens, not an official decision. Always show `summary.disclaimer`; when the major cannot be resolved, present `summary.majorSuggestions` and ask, never pick silently. `truncated: true` means the scan hit the position cap and counts are lower bounds.
- `meta.dataSource` is `official_government_notices` and `meta.refresh` is `hourly` on these three tools (`company_official_career_pages` / `daily` on the four job tools); `meta.brand.examsUrl` is the exam list page and `meta.brand.matchUrl` the matching page.

Result ordering: `search_jobs` defaults to `sort=default` — newest official publication time first, falling back to first-seen time when a source page publishes no date (the same ordering as the website). Pass `sort=latest` for newest-crawl-time order. `postedWithinDays` forces `latest` (its bounded scan walks the newest-created records); the applied value is echoed as `data.query.sortApplied`.

Server-side filters are limited to the inputs listed above. Salary, education and headcount are returned fields only — the agent may display and compare them, but must not present them as filterable conditions.

Tool-specific boundaries:

- **Internships**: the data source stores internships under `campus`, so `recruitmentType=intern` is applied as `campus` and the response reports `recruitmentTypeRequested` / `recruitmentTypeApplied`. It does not guarantee that every returned job is an internship.
- **Company matching**: `company` is a substring filter, so `腾讯` can also return `腾讯音乐`; `company` values are not exact.
- **Locations**: `location` is a raw source string and may contain several cities (`北京、杭州`). `list_companies` returns only cities present in the current filter set, capped at 8 per company with `locationsCount` and `locationsTruncated`; it is not a city dictionary. Without any filter, a company list is capped at 15 rows.
- **Often-empty fields**: `skills` is almost always `[]` and `salaryMin`/`salaryMax` are usually `null` because official career pages rarely publish them. Emptiness is not evidence that no skills are required or that the role is unpaid.

## Data contract v2

The durable contract is the versioned JSON returned by the tools; MCP is only its transport. Every response has:

- `contractVersion`: currently `2.7.0`. `2.0.0` was a breaking change to `get_campus_timeline`: campus totals now separate `campusCompaniesActive` from `campusJobsActive` (the latter is `null` until the upstream API reports the true job-row count). The same release also adds date-coverage basis, `offsetIgnored`, `titleMatchedQuery`, company location caps and timeline fallback postings. `2.1.0` is additive: every `meta` carries a `brand` block (`name` = 如约见, `nameEn` = Ruyuejian, `siteUrl`, `jobsUrl`, `attribution`) so clients that drop the initialize-time instructions still see the exact publisher name and site links. `2.2.0` is additive: `search_jobs` gains an optional `sort` input (`default` = publication-time first, matching the website; `latest` = crawl time) and echoes the applied value as `data.query.sortApplied`; `postedWithinDays` forces `latest`. `2.3.0` is additive: `get_campus_timeline` phases may carry `batch` (提前批/正式批/补招), and the agent instructions require `confidence: 'low'` dates to be presented as estimates aggregated from job-level deadlines, never as the company's announced schedule. `2.4.0` is additive: two exam-notice tools, `search_exam_notices` and `get_exam_notice`, read official government recruitment notices; their `meta.dataSource` is `official_government_notices` (`meta.refresh: hourly`) and `meta.brand.examsUrl` carries the exam list page, while the four job tools keep their previous `meta`. Exam notices carry `siteUrl` of the form `https://www.ruyuejian.com/exams/{id}`; the upstream `/api/exams/*` API is not deployed on every Ruyuejian build, in which case the tools return `UPSTREAM_REJECTED` with an HTTP 404 message rather than data. `2.5.0` is additive: exam notices carry the newer fields (`admitCardAt`, `interviewAt`, `noticeKind`, `campaignId`/`campaignStage`, `applicantCount`/`applicantCountLabel`/`competitionRatio`, and detail `interviewList`/`interviewSummary`/`relatedNotice`/`referencedNotices`/`campaign`/`contentUpdatedAt`/`lastSeenAt`), `search_exam_notices` gains `city` and `relevance` ordering (default when `q` is supplied), a third exam tool `match_exam_positions` exposes the anonymous three-state position pre-screen, `meta.brand.matchUrl` is added on exam tools, and `get_job_detail` returns `responsibilities` / `requirements` / `majorRequirements` when the official page states them. `2.6.0` is additive: the `examType` enum gains `linxuan` (公开遴选公务员 — open selection of serving civil servants into higher-level organs, e.g. 中央机关公开遴选公务员). It is a transfer track for in-service civil servants, distinct from the `civil_national` recruitment exam and from `civil_provincial`: agents must not present 遴选 notices as 国考 / 省考 recruitment or infer that fresh graduates may apply; a notice titled 中央机关公开遴选、公开选调 stays `xuandiao`. `2.7.0` is additive: exam notices carry `recruitCountSource` (`body` = stated in the notice text, `positions_sum` = summed from the official position table because the text states no total, `llm` = model extraction, `manual` = editorial correction); a `positions_sum` / `llm` recruitCount must not be presented as a figure quoted from the notice.
- `status`: `ok`, `no_results`, or `error`.
- `data`: tool-specific structured data, or `null` on failure.
- `meta`: retrieval time, the data source (`company_official_career_pages` / `daily` on job tools, `official_government_notices` / `hourly` on exam-notice tools), plus the `brand` block described above.
- `reason`: structured empty-result semantics when applicable.
- `error`: stable code, message, retryability on failure, and — on `REGISTRATION_REQUIRED` — a `registerUrl` where the caller can sign in for a higher daily allowance.
- `agentInstructions`: constraints the consuming agent must preserve in its answer.

### Provenance and time

- `source.officialUrl` is an HTTP(S) official-career-page link, or `null`. Agents must never invent a replacement URL.
- `siteUrl` is the record's own page on Ruyuejian: `https://www.ruyuejian.com/job/{id}` for every job returned by `search_jobs` and `get_job_detail`, `https://www.ruyuejian.com/company/{slug}` for every company returned by `list_companies`, and `https://www.ruyuejian.com/exams/{id}` for every notice returned by `search_exam_notices` / `get_exam_notice` / `match_exam_positions`. Links carry `utm_source=mcp_hosted` (remote endpoint) or `utm_source=mcp_stdio` (local package) so Ruyuejian can attribute the visit; keep the parameter intact when relaying the link. `siteUrl` is derived only from a canonical UUID / slug and is omitted otherwise, never invented. `agentInstructions` require agents to show it next to `source.officialUrl`; `officialUrl` remains the primary source.
- Attribution is required on every answer that uses these results, including summaries and counts with no record list: name the publisher exactly as `如约见 (Ruyuejian)` (never a pinyin homophone such as 锐跃见), include `https://www.ruyuejian.com` or the returned `siteUrl`, and invite the user to browse more jobs at `meta.brand.jobsUrl`.
- `source.publishedAt` is the publication time supplied by the official source, or `null`.
- `source.firstSeenAt` is when Ruyuejian first observed the job; it is not represented as the official publication time.
- `urlDowngradedToListing=true` means the source leads to an official listing page rather than a reliable job-detail page.
- Detail `salaryMin`/`salaryMax` follow the website's monthly-K convention: values at least 1000 are divided by 1000 for K/month; smaller values are already K/month. Agents must not silently convert them to annual salary.

### Empty results and anti-fabrication

`no_results` is a successful, authoritative tool outcome—not an invitation to fill gaps from model memory. Stable reason codes include `NO_UPSTREAM_DATA` (the upstream returned no records for these filters), `NO_MATCHING_JOBS` (filters or offset excluded everything from a non-empty result set), `NO_JOBS_IN_DATE_RANGE`, `JOB_NOT_FOUND_OR_DELISTED`, `NO_MATCHING_COMPANIES`, `NO_CAMPUS_TIMELINE_DATA`, `NO_EXAM_NOTICES`, `EXAM_NOTICE_NOT_FOUND` and `NO_MATCHING_EXAM_POSITIONS`.

When the campus schedule table has no records, `get_campus_timeline` still returns `status: ok` if the upstream supplied active `recentCampusJobs`; `timelineAvailable: false` and `reason.code: NO_CAMPUS_TIMELINE_DATA` distinguish “active postings without dates” from a schedule answer. Those jobs carry no application dates and no `source.officialUrl`; call `get_job_detail` for each id when a citation is needed.

### Date-window completeness

The existing public API has no server-side relative-date filter. `postedWithinDays` therefore uses a rolling `N * 24h` window and scans at most 100 upstream records:

- `coverage=complete` only when every upstream record was scanned (`coverageBasis=all_upstream_scanned`). Otherwise `partial` (`coverageBasis=bounded_created_at_scan`).
- Upstream `latest` ordering is by creation time while the window reads publication/first-seen time, so an old last-scanned record does not prove coverage. `scannedOldestAt` is informational only.
- `upstreamTotal` counts upstream matches **before** the date window (`upstreamTotalScope=all_dates`); `matchedInScannedSet` is not a global total.
- Records with no usable date are excluded and counted as `excludedUnknownDate`.
- Date-filtered searches do not support pagination; `offset` is ignored and reported as `offsetIgnored: true` instead of failing protocol validation.

### Errors and local budgets

Upstream timeout, HTTP 429/5xx, invalid responses, and local rate limiting return `status=error` with no fabricated fallback data. The package limits itself to 30 upstream requests per rolling minute, 50 jobs per normal page, 100 records per date scan, and a 10-second upstream timeout.

Two upstream gates are surfaced as their own codes rather than as transient outages, because retrying cannot fix them:

- `REGISTRATION_REQUIRED` (`retryable: false`, `error.registerUrl` set): the caller's anonymous daily allowance is exhausted. Relay the link so the user can sign in for a higher allowance; do not retry the same call today.
- `ACCESS_DENIED` (`retryable: false`): the caller is blocked by policy. State that it is not a temporary outage and do not retry.

`RUYUEJIAN_API_BASE_URL` can point to another HTTP(S) API base for development. It defaults to `https://www.ruyuejian.com/api` (canonical www host; the apex domain 301-redirects to www).

## Measurement and live eval

Set `RUYUEJIAN_MCP_TELEMETRY=1` to emit one structured JSON event per tool call to stderr. Events contain tool name, status, reason/error code, result counts, date coverage and duration; they deliberately exclude raw queries, job IDs, descriptions and source URLs. This is local, opt-in telemetry—nothing is transmitted to Ruyuejian by the package.

Independently of that opt-in telemetry, the Ruyuejian jobs API keeps a 90-day record of MCP requests (tokenized search keywords, returned job IDs, and a salted hash of the caller's network prefix — never the full IP address or any account identifier) to measure how often MCP discoveries lead to site visits. It is used only in aggregate, deleted automatically after 90 days, and never shared with third parties.

Run `npm run eval:live` after each schema or mapping change. It performs read-only production calls through a real MCP client and asserts search, detail, companies (including `siteUrl` derivation), recent-date coverage and campus-timeline contracts.

## Development

```bash
npm install
npm run build
npm test
```

The eval suite covers source citation, recent-date filtering, conservative coverage, the three empty-result codes, intern→campus aliasing, offset coercion, company location caps, timeline fallback postings, delisting, upstream failures, invalid parameters, and real MCP client/server calls over an in-memory transport.

Maintainers: see [PUBLISHING.md](./PUBLISHING.md) for npm, Official Registry, directory submission, production rollout and community-post steps.

## 中文说明

**关于本站**：如约见（英文 Ruyuejian，官网 https://www.ruyuejian.com）是 AI 求职与职场成长平台，本服务是它的只读招聘与招考数据入口（企业官方招聘岗位 + 官方发布的公务员 / 事业单位招考公告）；「如约见」与「如约出行」等城市交通服务、「同城约见」等同城交友类应用无任何关联。

如约见岗位数据由企业官方招聘页直接采集，非第三方聚合。每条结果尽可能保留官网原始链接、官网发布时间与首次收录时间，并附带 `siteUrl`（该岗位 / 公司在如约见的站内页面链接）；数据按日刷新，**不得宣称实时**。空结果、部分日期覆盖和上游故障都有独立机器可读状态，Agent 不得编造岗位、日期或链接。`agentInstructions` 要求把 `siteUrl` 与官网链接并列展示，官网链接仍是首要来源。为评估 MCP 是否为用户带来有帮助的访问，如约见职位接口会保留 90 天的 MCP 查询记录（查询关键词分词、返回的职位 ID、加盐哈希的网段标识，不含完整 IP 与账号信息），仅用于统计渠道效果，到期自动删除。

招考公告数据来自各级政府机关官方网站，非第三方聚合，按小时刷新（非实时）。`search_exam_notices` 检索公告、`get_exam_notice` 读取单条公告（时间线、正文、附件、职位表汇总条件、咨询电话、面试名单、关联公告与专题时间线）、`match_exam_positions` 按学历 / 专业 / 政治面貌 / 基层年限 / 户籍等字面条件对官方职位表做初筛，输出「可报 / 不可报 / 需核对」分组。`stage`、`daysLeft`、`noticeKind` 等为如约见派生字段，不是官方字段；日期精度为天时不得补时刻；报名人数只在公告原文公布时返回、不得估算；缺字段以官方公告为准。初筛只是字面条件核对，**不构成官方报考结论**，务必展示 `summary.disclaimer`，需核对项附职位原文与官方咨询电话。匹配条件只随本次请求发送用于计算，如约见不存储、不记录日志。

**筛选边界**：职位类工具的服务端筛选仅 `query`、`city`、`company`、`recruitmentType`、`postedWithinDays`；薪资、学历、招聘人数为返回字段，由 Agent 展示与比对，不是可筛选条件。招考类工具中 `search_exam_notices` 支持 `examType`、`province`、`city`、`stage`、`q`、`sort`、`limit`、`offset`；`match_exam_positions` 的 `education`、`major`、`politicalStatus`、`grassrootsYears`、`householdProvince` 仅用于本次初筛计算，不落库、不落日志。

**国内访问**：本仓库的权威源是 GitHub（`github.com/aaron20032/ruyuejian-jobs-mcp`）。若访问 GitHub 较慢，可用只读镜像 `gitee.com/mindisland_1_0/ruyuejian-jobs-mcp` 浏览与克隆代码；镜像由 GitHub 单向同步，**Issue、PR 与代码提交请一律提到 GitHub**，在镜像仓的提交会被同步覆盖。

**快速接入（远程优先）**：本服务同时提供**远程 Streamable HTTP（推荐）**与**本地 stdio**两种形态，共用同一套工具与数据契约。远程形态免安装、免 Node.js、免冷启动下载，把下面的配置加进客户端即可：

```json
{
  "mcpServers": {
    "ruyuejian-jobs": {
      "type": "streamable-http",
      "url": "https://www.ruyuejian.com/api/mcp"
    }
  }
}
```

Claude Code 用户执行：

```bash
claude mcp add --transport http ruyuejian-jobs https://www.ruyuejian.com/api/mcp
```

> 托管端点已在生产运行（远程优先）。对它的任何变更仍属生产发版，走项目的发版门禁（见 [PUBLISHING.md](./PUBLISHING.md)）；需要离线 / 自托管时可自建 HTTP 服务（见上文 Self-hosting）或改用本地 stdio 包。

**魔搭（ModelScope）入口提示**：魔搭 MCP 广场「服务配置」里的 Remote 地址是魔搭按访客分配的专属试用地址（含鉴权信息，约 24 小时过期），仅适合短期试用；长期接入请直接复制上方公网直连配置 `https://www.ruyuejian.com/api/mcp`（免注册、免 token、不过期）。该面板生成的服务键名为 `ruyuejian-jobs-mcp`，**仅为客户端别名**，粘贴时可改为 `ruyuejian-jobs`，两者是同一服务。

**本地 stdio（兜底）**：需要 Node.js 20 或更高版本，适用于只接受本地命令的客户端或离线/自托管场景：

```json
{
  "mcpServers": {
    "ruyuejian-jobs": {
      "command": "npx",
      "args": ["-y", "ruyuejian-jobs-mcp"]
    }
  }
}
```

```bash
claude mcp add ruyuejian-jobs -- npx -y ruyuejian-jobs-mcp
```

国内网络若访问 npm 官方源较慢，可先执行 `npm config set registry https://registry.npmmirror.com`（该包已在 npmmirror 同步）。

### 支持的客户端

本服务同时提供**远程 Streamable HTTP（推荐）**与**本地 stdio**两种形态，凡支持自定义 MCP 的客户端均可接入（stdio 包已同步 npmmirror）。**优先用远程 URL 接入**——免安装、免冷启动，且能覆盖只支持远程形态的客户端；仅当客户端只接受本地命令时才回退 stdio。除 Claude Desktop / Cursor / Claude Code 外，以下国内主流客户端也在支持范围内。

**桌面办公 Agent 客户端**

| 客户端 | 接入方式 |
| --- | --- |
| WorkBuddy（腾讯） | 「专家 · 技能 · 连接器」→ 自定义连接器 → 配置 MCP，在 `~/.workbuddy/mcp.json`（用户级）或 `<项目>/.workbuddy/mcp.json`（项目级）的 `mcpServers` 中**合并**加入条目；配置不支持注释，首次连接需点「信任」；**首次连接易报 `MCP initialize timed out`**，成因与规避见下方「冷启动超时」 |
| 豆包工作（字节） | 桌面客户端「技能 · 连接器 · 伙伴」→ 连接器 → 新建自定义连接器，传输类型选 STDIO，填 `npx` 命令与参数 |
| 千问办公（阿里） | 桌面客户端「扩展」→「连接器」→ 添加，粘贴 `mcpServers` JSON 或手动配置选 STDIO |
| Kimi Work（月之暗面） | 走插件体系：Plugin Builder 可导入官方 MCP Registry 中本包的 `server.json`（`com.ruyuejian/ruyuejian-jobs-mcp`）生成插件 |
| Marvis（腾讯应用宝） | 工具箱 → 连接（MCP/CLI）→ 我的连接 → 自定义连接；传输类型以客户端表单为准 |
| QClaw（腾讯电脑管家） | 设置或对话内配置；OpenClaw 系，`~/.openclaw/openclaw.json` 的 `mcpServers`（type: stdio）或 `openclaw mcp add` |
| DeepSeek Harness | **不读 `mcpServers` JSON**：在 `~/.dsh/cordis.patch.yml` 用内置插件 `@deepseek-ai/dsh-mcp-client` 声明本服务（transport: stdio，command: npx，args: `["-y","ruyuejian-jobs-mcp"]`），YAML 结构以其官方文档为准 |
| 百度搭子（DuMate） | 官方仅支持远程 streamableHttp/SSE 型 MCP——**用远程 URL 接入**（`https://www.ruyuejian.com/api/mcp`，托管端点已在生产运行），本地 stdio 包不适用 |
| 纳米 Work（360） | 内置 MCP/连接器生态；自定义本地 stdio 入口未见公开文档，**待验证** |
| 金山灵犀（WPS 灵犀专业版） | 设置 → 连接器管理 → 自定义连接器，传输模式选 STDIO；配置文件加密，只能走 UI 表单 |
| KroWork（快手） | 未见公开自定义 MCP 入口，**待验证** |
| AStudio（科大讯飞） | 设置中启用 MCP；自定义 stdio 具体入口无公开文档，待确认 |

**⚠️ 冷启动超时（WorkBuddy 真机实测，2026-11-22）**

WorkBuddy 守护进程对 stdio 服务的 initialize 探针是**固定 30 秒超时**（日志形如 `stdio-probe-failed {"command":"npx","elapsedMs":30074,"timeoutMs":30000,"stderrChunks":0}`）。`npx -y ruyuejian-jobs-mcp` 在**本包尚未进入 npx 缓存**的首次连接时，必须现场解析并下载整棵依赖树（实测 101 次网络请求、纯下载约 14 秒，加上解压与模块加载总耗时越过 30 秒），进程在装完前就被杀掉 → 缓存写不成功 → 下次重连又从冷启动重来，表现为反复点「重连」始终超时。凡 initialize 超时较短的桌面 Agent 客户端都可能命中同一坑，与包本身无关。

两种规避：

1. **预热一次**：先在终端执行 `npx -y ruyuejian-jobs-mcp`（启动后 Ctrl+C 退出即可），把包写进 npx 缓存，再回客户端启用；此后握手约 3 秒。
2. **改为本地执行、启动零下载**（推荐，实测握手约 0.45 秒）：先 `npm i -g ruyuejian-jobs-mcp`，再把条目指向全局产物——

```json
{
  "mcpServers": {
    "ruyuejian-jobs": {
      "command": "node",
      "args": ["<npm root -g 的输出路径>/ruyuejian-jobs-mcp/dist/index.js"]
    }
  }
}
```

客户端若不解析 PATH 里的 `node`（Windows 常见），把 `command` 换成 node 可执行文件的绝对路径。用 nvm / nvm-windows 管理多版本时，全局目录是**按 node 版本隔离**的（`npm root -g` 随当前版本变化），切换版本后需重新 `npm i -g` 一次，否则配置里的路径会指向空目录。开发调试期也可以直接指向本地 checkout 的 `mcp/dist/index.js`，但那样每次改完 `src` 必须重新 `npm run build`，产物落后于源码时客户端会静默跑旧逻辑。

**AI 编程客户端**

| 客户端 | 接入方式 |
| --- | --- |
| Qoder / Qoder CN（阿里） | 终端执行下方命令，或在 MCP 设置中粘贴 `mcpServers` JSON |
| Codex（OpenAI） | Codex CLI 与 IDE 扩展共用 `~/.codex/config.toml`；远程服务写法：`[mcp_servers.ruyuejian-jobs]` 段下加 `url = "https://www.ruyuejian.com/api/mcp"`；命令行等价：`codex mcp add ruyuejian-jobs --url https://www.ruyuejian.com/api/mcp` |
| TRAE（字节，含原豆包 MarsCode 插件） | MCP 设置页添加 stdio 类型服务，粘贴 `mcpServers` JSON；MarsCode 品牌已并入 TRAE，按 TRAE 入口接入 |
| CodeBuddy（腾讯） | IDE 右上角 MCP 面板 → 手工粘贴 `mcpServers` JSON；CLI 版（CodeBuddy Code）用项目 `.mcp.json` |
| 文心快码 Comate（百度） | 插件「···」→ MCP → 手动配置；项目级 `.comate/mcp.json` 或全局 `~/.comate/mcp.json` |
| Kimi Code（月之暗面） | `~/.kimi-code/mcp.json`（项目级 `.kimi-code/mcp.json`）；CLI `kimi mcp add --transport stdio ruyuejian-jobs -- npx -y ruyuejian-jobs-mcp` |
| ZCode（智谱） | 设置 → MCP 服务器 → 添加（stdio 本地命令）或 JSON 模式粘贴 `mcpServers` |
| 华为云码道（CodeArts 代码智能体） | 设置 → MCP 工具 → `mcp_settings.json`；**格式有差异**：本地服务用 `type: "local"`、`command` 为数组（如 `["npx","-y","ruyuejian-jobs-mcp"]`），勿照抄通用 JSON |
| MiniMax Code | 添加服务器支持表单/JSON 模式（`mcpServers`，stdio 用 command/args） |
| CodeGeeX（智谱） | 未见公开 MCP 扩展入口，**待验证**（智谱系带 MCP 的编程客户端为 ZCode） |

Qoder CLI 一键添加：

```bash
qoder mcp add ruyuejian-jobs -- npx -y ruyuejian-jobs-mcp
```

VS Code（GitHub Copilot）、Windsurf、Cline、Cherry Studio 等其他支持标准 MCP 协议的客户端，均直接使用上方 `mcpServers` JSON。标注「待验证」的客户端暂未找到公开的自定义 MCP 入口，接入前请以客户端当前版本为准。
