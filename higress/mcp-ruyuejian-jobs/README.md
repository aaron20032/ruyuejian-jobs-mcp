# Ruyuejian Jobs MCP Server（如约见招聘）

Read-only access to active job postings in China, with a link back to each company's **official** career page.

Ruyuejian (Chinese name 如约见, https://www.ruyuejian.com) is an AI job-search and career-growth platform. This MCP server is its read-only job-data entry point: ask for a role, a city, or a company, and get real postings instead of a URL list.

- Postings are collected **directly from company official career pages**, not from third-party job boards.
- Data is **refreshed daily**, not in real time. Each record carries both the official publication time and the time Ruyuejian first indexed it.
- **No API key is required.** All four tools are public and read-only.

## Tools

| Tool | Arguments | What it returns |
| --- | --- | --- |
| `search_jobs` | `job_title`, `location`, `company_name`, `recruitment_type` (`social` / `campus`), `limit` (default 20, max 50), `offset` | Matching postings, newest first: title, company, city, category, experience/education, official career-page URL, official publication time, Ruyuejian job page and its `id` |
| `get_job_detail` | `id` (UUID from `search_jobs`) | Full responsibilities and requirements text from the official page, plus related postings from the same company and similar roles |
| `search_companies` | `job_title`, `location`, `recruitment_type` | Companies that currently have matching postings, ranked by open-role count: name, open-role count, hiring cities, Ruyuejian company page |
| `get_campus_timeline` | — | Current campus-hiring season totals (active companies / postings / new in 7 days) and per-company application windows with source URL and confidence |

Notes on the data surface, kept deliberately small so results stay honest:

- `job_title` is a short keyword, not a sentence. It matches titles **and** descriptions, so a few hits may only mention the keyword in the body.
- `company_name` is a substring match — "Tencent" can also return Tencent Music.
- Internships are stored under `campus`; there is no separate `intern` value.
- Salary and skill tags are usually **not published** on official career pages, so they are not offered as filters and are often empty. An empty field is not evidence that no skill or salary range exists.
- An empty result means *no postings match* — it is not an API failure.

## Anti-hallucination behaviour

Every tool result starts with the data-source line and ends with an explicit instruction: use only the returned records, cite `source_url`, and if it is missing, say the official link is unavailable rather than inventing one. Error and quota responses are returned as machine-readable states (`JOBS_QUOTA_EXCEEDED`, `JOBS_ACCESS_DENIED`, `OFFSET_LIMIT`) with copy that tells the model to report the failure instead of substituting other data.

## Quota

No API key is required. The two `config` fields in `mcp-server.yaml` carry a publisher-issued channel identifier, so Hub traffic is accounted as one authorized Ruyuejian channel instead of a shared anonymous bucket. **Leave them as shipped — there is nothing for the end user to register or paste.**

If the channel identifier is left empty, the tools still work, under the anonymous allowance of 1,000 requests / 6,000 result rows per day per source IP; a busy day can then surface `JOBS_QUOTA_EXCEEDED`. Users can register for free at https://www.ruyuejian.com/mcp for a much larger allowance, or run the official server directly:

```json
{
  "mcpServers": {
    "ruyuejian-jobs": {
      "url": "https://www.ruyuejian.com/api/mcp"
    }
  }
}
```

The direct endpoint counts the quota per end-user IP and returns the full structured contract (`contractVersion` / `status` / `meta` / `agentInstructions`). A stdio variant is also published: `npx ruyuejian-jobs-mcp`.

## Getting your SSE URL from mcp.higress.ai

1. Open https://mcp.higress.ai and find **ruyuejian-jobs**.
2. Copy the generated access URL, in the form `http://mcp.higress.ai/ruyuejian-jobs/{generated-key}`.
3. Paste it into your MCP client:

```json
{
  "mcpServers": {
    "ruyuejian-jobs": {
      "url": "http://mcp.higress.ai/ruyuejian-jobs/{generated-key}"
    }
  }
}
```

## Example prompts

- "What jobs are open in Shanghai for a risk-control / security engineer?"
- "Which companies are hiring algorithm roles in China right now, and how many roles does each have?"
- "ByteDance campus hiring for 2027 — when does the application window close?"
- "Give me the official application link for this posting."

## References

- Product page: https://www.ruyuejian.com/mcp
- OpenAPI document for the underlying REST endpoints: [`api.json`](./api.json)
- Server configuration: [`mcp-server.yaml`](./mcp-server.yaml)
- Source repository: https://github.com/aaron20032/ruyuejian-jobs-mcp
- npm package: https://www.npmjs.com/package/ruyuejian-jobs-mcp

Brand disambiguation: Ruyuejian (如约见, domain `ruyuejian.com`) is unrelated to ride-hailing or local-dating products with similar Chinese names.
