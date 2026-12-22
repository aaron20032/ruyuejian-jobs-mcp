# 发布与推广执行手册

本文件列出必须由账号所有者或发布者执行的外部操作。npm 与官方 Registry 已发布（线上版本以 `npm view` 与 Registry 回读为准），托管端点 `https://www.ruyuejian.com/api/mcp` 已在生产运行；后续每次变更仍须按本文流程执行，其中 npm / Registry 发布与生产发版均受项目发版门禁约束，本文不得绕过。

## 0. 发布前最后检查

在 `mcp/` 目录执行：

```bash
npm ci
npm test
npm run build
npm run eval:live
npm pack --dry-run
```

要求：测试全绿；live eval 返回 `result: "passed"`；打包清单不含 `node_modules`、测试、密钥或本地文件。校招时间线在没有 schedule 记录时会返回 `status: ok` + `timelineAvailable: false` + `reason.code: NO_CAMPUS_TIMELINE_DATA` 并附 `recentCampusJobs`，属合法结果；只有时间线与在招岗都为空才是 `no_results`。

每次发布必须同步**五处**版本常量（2026-11-22 实测，原写「三处」不全）：`package.json`、`package-lock.json`（root 与 `packages[""]` 两处）、`server.json`（`version` 与 `packages[0].version` 两处），以及源码里的 `src/server.ts`（`McpServer` 的 `serverInfo.version`）与 `src/api.ts`（`User-Agent` 串，`test/api.test.ts` 有对应断言需同改）。漏改后两处的后果是：发布出去的新版本在 MCP `initialize` 响应里仍自报旧版本号——客户端排障时最先读的就是这个字段。`server.json.name` 与 `package.json.mcpName` 已固定为 `com.ruyuejian/ruyuejian-jobs-mcp`，不要改名，否则会变成另一个 Registry 条目。`server.json` 另含 `websiteUrl`（`https://www.ruyuejian.com/mcp`）与 `icons`（站内 192/512 PNG）——这是 Registry 及其下游目录（Glama、mcp.so、MCP Market 等按 Registry 拉数的站点）回链官网的唯一通道，**勿删、勿改成 GitHub 或镜像地址**。

**品牌自我介绍四处同源（GEO 实体对齐，2026-12-05 起）**：① 本文件所在仓库的 `README.md`（首段 `About the publisher` + `Links` 的 profile 链接 + 中文说明段）；② 站内 `frontend/public/llms.txt`（手写）；③ `frontend/public/llms-full.txt`（由 `frontend/scripts/generate-llms-full.mjs` 的 `BRAND_INTRO` 生成，**改产物必须改脚本再重跑**）；④ GitHub 账号 `github.com/aaron20032` 的 name/bio（站内 Organization JSON-LD 的 `sameAs` 已收该地址）。三处事实源（①~③）必须同时出现：中文名「如约见」+ 英文名 `Ruyuejian` + 域名 + 定位句「AI 求职与职场成长平台」+ 品牌消歧（与如约出行/同城约见无关）；④ GitHub 账号受 bio 字数限制，至少承载中文名 + 英文名 + 域名 + 定位句，消歧以站内三处为准。品类定位句以站内为准，不得在任一处换成「招聘数据工具」类异名，否则 AI 引擎会判成两个实体。**改 README 只能随新版本重发**——npm 页面 README 从最新发布 tarball 渲染、无原地编辑入口，纯文档补丁也要升号。

## 1. 建立独立公开仓库并发布 npm

不要把招聘主仓库整体公开。本目录是独立、无凭证、只读调用的公开包。

1. 在主仓库提交并合入本次 `mcp/` 变更。
2. 在 GitHub 手工创建公开仓库 `ruyuejian-jobs-mcp`，不要自动初始化 README。
3. 用 `git subtree` 只导出 `mcp/` 的历史：

   ```bash
   git subtree split --prefix=mcp -b mcp-public
   git push <新建的公开仓库地址> mcp-public:main
   ```

4. 在新仓库根目录给 `package.json` 和 `server.json` 补真实 `repository` 地址；不要把占位符提交进去。
5. 确认 npm 包名可用并登录本人 npm 账号：

   ```bash
   npm view ruyuejian-jobs-mcp version
   npm whoami
   # 未登录时按 npm 官方流程登录，不要把 token 写进仓库
   ```

   `npm view` 返回 404 通常表示名称尚未被占用；若已有他人包，先改名并同步所有物料，不要覆盖他人包。2026-11-20 已实测该名称返回 404，但正式发布前仍须复查。

6. 在独立公开仓库根目录执行：

   ```bash
   npm ci
   npm test
   npm run build
   npm publish --access public --registry=https://registry.npmjs.org
   npm view ruyuejian-jobs-mcp version --registry=https://registry.npmjs.org
   ```

   **必须显式带 `--registry=https://registry.npmjs.org`**：本机默认 registry 已固化为只读镜像 npmmirror（见主仓库 AGENTS.md），漏带会发错地方；回读同样要带，否则读到的是镜像的同步滞后值。

   **`PUT 202` 是成功受理，不是失败**（2026-11-22 实测）：npm 对新版本走异步处理，日志形如 `http fetch PUT 202` + `notice Your package is being processed and may take a few minutes to become available.` + `verbose exit 0` / `info ok`。实测 16:05:51 提交 → 16:07:40 registry 落库，约 2 分钟；这段窗口里 `npm view` 仍只显示旧版本，**不要据此判定失败并重发**。落库后用 `dist.shasum` 与本地 `npm pack --dry-run` 的 shasum 对账，可确认 tarball 逐字节一致。

   **鉴权失败的两个面孔**：`npm whoami --registry=https://registry.npmjs.org` 返 401 = token 过期或被吊销；此时 `npm publish` 会返 **404**（npm 把无写权限的发布请求统一伪装成 404，**不是包名问题**，别去改名）。先按第 5 步重新 `npm login`。若账号对 publish 强制 2FA，非交互环境会报 `EOTP`——改在本人终端交互式执行（会走浏览器 web auth），或带 `--otp=<码>`。

7. 用 Claude Desktop 或 Cursor 的真实配置做首次安装验证，确认能列出七个工具（四个职位工具 + search_exam_notices / get_exam_notice / 2.5.0 起的 match_exam_positions），并完成一次搜索和详情调用。不要只以 npm 页面存在作为验收。

## 1b. 国内只读镜像（Gitee）

GitHub 仓库 `github.com/aaron20032/ruyuejian-jobs-mcp` 是**唯一权威源**；Gitee 仓库 `gitee.com/mindisland_1_0/ruyuejian-jobs-mcp` 只是给国内读者用的**只读镜像**（国内访问 GitHub 可能慢）。同步方向恒为 GitHub → Gitee 单向。

- 提交、PR、Issue 与 npm / MCP Registry 元数据一律指向 GitHub；**禁止**把开发入口、`package.json.repository.url`、`server.json.repository.url` 或文档来源链接改指镜像地址。
- 镜像仓永远不要手工提交：Gitee 同步会覆盖目标仓库的分支、标签与提交记录。
- **命名空间易拼错**：Gitee 侧路径是 `mindisland_1_0`（账号昵称在页面面包屑里显示为 `Admin`），与 GitHub 侧的 `aaron20032` 并不同名；照 GitHub 用户名去拼 Gitee 地址只会得到 404。

### 镜像同步操作

1. 先按第 1 步把主仓库 `mcp/` 的改动推到 GitHub `main`。
2. **先等自动同步，再考虑手工点**。同步来源已配为 `https://github.com/aaron20032/ruyuejian-jobs-mcp.git`，GitHub push 后 Gitee 一般会自行拉取，但**延迟不稳定**：2026-12-22 实测一次 push 后 20 多分钟仍未动（期间连续 `ls-remote` 都停在旧 sha），下一次 push 后几分钟内反而一次性追平了两次提交。因此判据是「推完再等一会儿复核 ref」，不要一看到滞后就去点首页的「同步」——那个按钮的文案是**「点击从 … 强制同步」**，会覆盖 Gitee 侧分支/标签/提交记录。**真要手工点之前**，先确认 Gitee 没有独有提交（否则强制同步会丢工作）：

   ```bash
   G=$(git ls-remote --heads https://gitee.com/mindisland_1_0/ruyuejian-jobs-mcp.git main | cut -f1)
   git merge-base --is-ancestor "$G" origin/main && echo "ANCESTOR OK" || echo "WARNING: Gitee 有 GitHub 之外的提交"
   ```

   长期自动化可改用「管理 → 仓库镜像管理」的 Pull 方向镜像（需 GitHub 私人令牌，`repo` 必选；勾选自动同步还需 `admin:repo_hook`，它在 GitHub 侧自动生成 webhook）。
3. 复核两边一致：

   ```bash
   git ls-remote --heads https://gitee.com/mindisland_1_0/ruyuejian-jobs-mcp.git
   git ls-remote --heads git@github.com:aaron20032/ruyuejian-jobs-mcp.git
   ```

   两边 `refs/heads/main` 的 sha 必须相同。

   2026-11-21 首次建镜像已复核通过：两边 `refs/heads/main` 同为 `ecbba0a`，Gitee 仓库页与 `raw/main/README.md` 均返回 200（开源可见，匿名可读）。

### 镜像仓已固化的设置（勿改回）

- 仓库状态 = **开始**。`暂停` / `关闭` 会连 Push 一起禁掉（Gitee 官方权限矩阵），镜像就再也同步不进来；这两档还会把仓库从项目列表隐藏。
- 基本信息：可见性 = **开源**（私有仓起不到国内可读的作用）；「介绍」栏建议固定写「如约见招聘 MCP 的国内只读镜像，权威源 https://github.com/aaron20032/ruyuejian-jobs-mcp ，Issue / PR 请提 GitHub」，避免国内留言沉在没人看的渠道。
- 保护分支 `main`（标准模式，权重 1）：可推送代码成员 = 仓库所有者本人；可合并 Pull Request 成员 = **禁止任何人**。
- 功能设置：勾选「关闭 Issue 新建、更新」与「关闭 Pull Request 新建、更新」；取消「接受轻量级 Pull Request」（否则无需 fork 也能发起 PR，等于留侧门）、「启用 Wiki 功能」（Wiki 不在同步范围内，会攒下 GitHub 侧不存在的漂移内容）、「允许仓库文件在线编辑」。
- **不要**勾「禁止仓库同步」——勾了会关闭同步按钮与强制同步，自断镜像链路。
- 「禁止强制推送」「文件/目录只读」为付费企业版功能，社区版不可用，别指望它们兜底。

### 同步姿势：split + merge（每次都要，勿改回）

GitHub `main` 上有两笔在公开仓直接提交的元数据 commit（`552cd8e` 补 `repository`/`homepage`、`ecbba0a` 规范化 url），主仓库 `mcp/` 历史里没有对应影子，于是两边成了**并行两条线**：

```
08c8998 ── 552cd8e ── ecbba0a          ← GitHub main（tree 6ef0ef25）
   └──── 55f12d5                        ← 主仓库 subtree split 产出（tree 6ef0ef25）
```

2026-11-21 实测：`git subtree split --prefix=mcp` 复用了同一根影子 `08c8998`（无 `git-subtree-dir` 标注也能确定性重算），新影子 `55f12d5` 的 tree 与 GitHub `main` 头 **完全相同**（`6ef0ef25`）。内容零差异，只是历史形状不同 ⇒ 直接把影子推到 `main` 必被拒（non-fast-forward，`ecbba0a` 不在影子链上）。

固定做法（在公开仓做一次 merge，之后 push 就是快进）：

```bash
# 1) 主仓库：切出影子分支（分支名带日期，勿复用旧名）
git subtree split --prefix=mcp -b mcp-sync-YYYYMMDD

# 2) 公开仓工作副本：把影子合进 main（merge base = 08c8998，两侧 tree 相同 ⇒ 无冲突）
cd ../ruyuejian-jobs-mcp
git fetch ../ruyuejian mcp-sync-YYYYMMDD
git merge --no-ff FETCH_HEAD -m "Sync mcp/ from main repo (subtree split <sha>)"

# 3) 门禁 + 推送 + 镜像
npm test && npm run build && npm run eval:live
git push origin main
```

- 必须走 merge 而不是「复制文件再提交」：merge 是三方合并，主仓库里**删除**的文件会正确删除；目录复制会留下删不掉的僵尸文件。
- merge 之后 `main` 里同时含两条线，**下次同步仍要重复这套 split + merge**（每次一个合并提交），这是并行历史的正常代价，不是故障。
- 根治办法只有一条：**`mcp/` 的任何改动只在主仓库提交，公开仓不再手工提交**。本次之后照此执行。
- 不推荐 `--force` / `--force-with-lease` 用纯影子链覆盖 `main`：会改写公开历史，npm 已发布包记录的 `gitHead`（`ecbba0a`）将失去引用。

## 2. 发布到 Official MCP Registry

本项目使用域名命名空间 `com.ruyuejian`，因此采用 DNS 认证，不依赖某个 GitHub 个人账号命名空间。

### 2.1 安装官方发布工具

从官方仓库最新 Release 下载 `mcp-publisher_windows_amd64.tar.gz`，解压并将 `mcp-publisher.exe` 放入 PATH。官方流程与下载入口：

- https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/quickstart.mdx
- https://github.com/modelcontextprotocol/registry/releases

验证：

```bash
mcp-publisher --help
mcp-publisher validate server.json
```

**本机现状（2026-11-22 实测）**：可执行文件落在 `~/mcp-publisher.exe`（版本 1.8.10），**并未进 PATH**，`which mcp-publisher` 查不到。直接用 `~/mcp-publisher.exe <子命令>` 调用即可，不必为一次发布去改 PATH。注意 `mcp-publisher status` 不是「查登录态」——它要求 `--status active|deprecated|deleted`，是改条目状态用的，别拿它探活。

### 2.2 生成域名证明密钥

在 Git Bash 的一个不进入版本库的私有目录执行。需要 OpenSSL 3+：

```bash
MY_DOMAIN="ruyuejian.com"
openssl genpkey -algorithm Ed25519 -out key.pem
PUBLIC_KEY="$(openssl pkey -in key.pem -pubout -outform DER | tail -c 32 | base64)"
printf '%s. IN TXT "v=MCPv1; k=ed25519; p=%s"\n' "$MY_DOMAIN" "$PUBLIC_KEY"
```

`key.pem` 是私钥：不得提交、上传或贴到聊天中。后续发布仍需它，应由发布者安全保管。**本机存放位置为 `~/.mcp-dns-auth/key.pem`**（家目录下的私有目录，不在任何仓库内）；本文只写家目录相对路径，不写含机器用户名的绝对路径——本文件会随 subtree 进入公开仓。

### 2.3 配置并验证 DNS

1. 在 DNSPod 给 **根域 `ruyuejian.com`** 新增一条 TXT，主机记录为 `@`，值为上一步完整输出中的 `v=MCPv1; k=ed25519; p=...`。
2. 必须放在根域，不能放在 `_mcp-auth` 或其他子域；保留已有 TXT，不要覆盖 SPF 等记录。
3. 等待解析生效并检查：

   ```bash
   nslookup -type=TXT ruyuejian.com
   ```

4. 回到私有目录登录：

   ```bash
   MCP_PRIVATE_KEY="$(openssl pkey -in key.pem -noout -text | sed -n '/priv:/,/pub:/p' | sed '1d;$d' | tr -d ' :\n')" \
     mcp-publisher login dns --domain "ruyuejian.com"
   ```

### 2.4 发布并回读确认

在包含 `server.json` 的目录执行：

```bash
mcp-publisher validate server.json
mcp-publisher publish
curl "https://registry.modelcontextprotocol.io/v0.1/servers?search=com.ruyuejian%2Fruyuejian-jobs-mcp"
```

验收必须同时满足：命令显示发布成功；API 能检索到条目；条目版本与 npm 一致；官方元数据 `status` 为 `active`。若失败，先读详细错误和官方认证文档，不要反复生成新密钥：

- https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/authentication.mdx

**两条实测坑（2026-11-22，0.1.1 发布时踩到）**：

1. **缓存的 Registry JWT 实测只有 300 秒有效期，`login dns` 与 `publish` 必须紧接执行**。`~/.config/mcp-publisher/token.json` 存着上次 `login dns` 换来的 JWT；2026-12-13 解码其 payload 得 `exp - iat = 300`（旧写「约一天就过期」作废）：登录约 5 分钟后再 publish 即报 `publish failed: server returned status 401 ... Invalid or expired Registry JWT token`。这不是密钥或 DNS 记录坏了——**不要重新生成密钥、不要动 TXT 记录**，按 2.3 第 4 步用同一把 `~/.mcp-dns-auth/key.pem` 重跑 `login dns --domain ruyuejian.com`，并**在同一条命令里紧接着 `publish`** 即可（成功会打印 `✓ Successfully logged in`，并回显公钥指纹供与 DNS TXT 对账；私钥只进环境变量，不落输出）。
2. **回读必须按 `version` / `isLatest` 筛，不能取数组第 0 条**。`GET /v0.1/servers?search=...` 返回的是该 name 的**全部历史版本条目**，旧版排在前面且 `_meta["io.modelcontextprotocol.registry/official"].isLatest` 为 `false`。取 `servers[0]` 会读到旧版本号，误判成「发布没生效」——这与 npm `dist-tags.latest` 的语义不同。正确判据：找到 `server.version` 等于本次版本的那条，核对其 `packages[0].version` 与 npm 一致、`status=active`、`isLatest=true`。

## 3. 提交其他目录

先搜索是否已从官方 Registry 或 GitHub 自动收录，避免重复条目。

1. **Smithery**：https://smithery.ai — 登录后选择 Publish/Add MCP，连接独立公开仓库，优先选择 npm stdio 包；完成后用其安装流程实测。
2. **Glama**：https://glama.ai — 搜索 GitHub 仓库；若已自动索引则 claim/校正元数据，否则按站点流程提交。重点检查描述、来源链接和最后更新时间。
3. **PulseMCP**：https://www.pulsemcp.com — 先等待/检查官方 Registry 同步；未收录再走其提交入口。
4. **mcp.so**：https://mcp.so — 提交独立仓库，中文描述用「如约见岗位 MCP：在 Claude/Cursor 中查询来自公司官方招聘页的在招岗位，保留官网来源，按日刷新」。
5. **MCPMarket / mcpservers.org**：https://mcpmarket.com 、https://mcpservers.org — 使用相同英文描述，不宣称 real-time 或 no scrapers。
6. **awesome-mcp-servers**：Fork https://github.com/punkpeye/awesome-mcp-servers ，放入最贴切的现有分类并按字母序排列，不自行创造新大类。建议条目：

   ```md
   - [ruyuejian-jobs-mcp](<独立公开仓库地址>) - Search active China tech jobs collected from official company career pages, with traceable source URLs and daily refresh.
   ```

   PR 标题：`Add ruyuejian-jobs-mcp`。正文说明只读、无 API key、npm 安装、官方 Registry 名称、测试与 live eval 命令。

## 3b. 魔搭（ModelScope）MCP 广场

魔搭的 Listing（展示名 + 描述 + README）是搜索曝光与安装转化的唯一入口。以下口径可直接用于控制台填写；「热榜权重看 README 迭代频率 / 评论区互动」属社区经验、平台未公开，**按假设对待，不要为活跃度制造无实质更新**。

**上架资料（复制用，能力范围内措辞）**

- 展示名（魔搭「中文名称」）现行固定值为 `如约见 · AI 招聘求职与招考查询`——2026-12-19 随招考能力上线改为此值（魔搭侧已生效并复核）；它取代 2026-12-07 拍板的 `如约见 · AI 招聘求职搜索`，更早的 `如约见 · AI 招聘搜索` 同样作废。站内与各 Hub 提交表若仍写旧值，随下次改动统一到现行值；不要在此前后再加「找工作 / 招聘网站」等词或斜杠拼接。
- 一句话描述（魔搭「服务描述」，两行之间是一个换行符，逐字照抄，注意顿号前不留空格）：
  `让 AI 帮你从真实在招岗位中搜索、筛选和对比：说出城市和岗位方向，返回带官网链接的真实职位，按日刷新。`
  `在 WorkBuddy、Claude、Cursor、Qoder、Trae、豆包工作、千问办公、CodeBuddy 等 MCP 客户端中搜索公司官方招聘页发布的在招岗位，查看岗位详情、公司列表和校招时间线。只读、无需 API Key。`
- **禁止写进描述**：薪资 / 学历筛选（工具无此入参，见 README「筛选边界」）、实时数据（按日刷新）、固定公司 / 岗位数量（会过期）、远程端点之外的能力承诺。
- 展示名可在魔搭修改，但必须保持第 221 行的固定值；`com.ruyuejian/ruyuejian-jobs-mcp` 是 npm / Registry 身份，**不得改**。

**README 解析规则（2026-11-26 实测，勿破坏）**

魔搭从 GitHub 仓库创建 MCP 服务时，严格取 README **首个 JSON 代码块**作为 `mcpServers` 配置。首个 JSON 块必须是合法配置（现为远程 streamable-http），prompt 示例与工具入参一律用纯文本 / 引用呈现，**不得用 JSON 代码块**；任何 README 重排后须在魔搭侧重新解析验证。若魔搭托管执行要求 stdio，才把 stdio 配置调到最前、远程放后。

**托管形态与服务配置（2026-12-05 实测定稿）**

魔搭支持 STDIO / StreamableHTTP / SSE **任一类或多类**并列登记；服务配置面板只展示已登记类型。本页已补登 StreamableHTTP（`url = https://www.ruyuejian.com/api/mcp`）并通过部署检测：徽章 `Local → Hosted`、右上「可部署 ✓」、服务配置出现 **Remote / Studio** 两个 Tab。实测机制与纪律：

1. **Remote Tab 给的是按访客分配的专属地址**：`https://mcp.api-inference.modelscope.net/<token>`（type `streamable_http`），**含鉴权信息、约 24 小时到期、平台明示勿外泄**。它是试用/短期入口，**不是长期配置**——公网稳定直连地址仍是 README 正文里的 `https://www.ruyuejian.com/api/mcp`（免注册、免 token、不过期）。平台生成的服务键名是 `ruyuejian-jobs-mcp`（来自服务标识 `@aaron20032/ruyuejian-jobs-mcp`），与文档统一的 `ruyuejian-jobs` 不一致——键名只是客户端别名，优先在「设置 → 服务配置」编辑该条目改回 `ruyuejian-jobs`；若平台不允许编辑，就在正文注明「两个名称为同一服务」，README 侧已写入同口径说明。
2. **服务详情正文必须写明这一差异**（防「隔天失效」流失与差评）：在远程接入段补一句——「右侧面板的 Remote 地址为魔搭分配的专属试用地址，约 24 小时过期；长期接入请复制上方公网直连配置 `https://www.ruyuejian.com/api/mcp`」。
3. 流量链路：**魔搭「免费资源」实例不是代理我方端点，而是在平台容器里跑登记的那条 stdio 配置**（`npx -y ruyuejian-jobs-mcp`），再由包内 `api.ts` 打我方公开接口。故 2026-12-07 实测：网关 `initialize` 返回的 `serverInfo` 就是包版本、UA 是 `ruyuejian-jobs-mcp/<版本>`、`utm_source=mcp_stdio`——**本文旧表述「网关侧 UA 不是 `ruyuejian-jobs-mcp/*`」已作废**。判读后果：魔搭托管流量与真实 npx 用户同落 `mcp_stdio` 桶，`[JobsQuota]` 里按 `ua=ruyuejian-jobs-mcp` 聚合即含魔搭试用，想单列魔搭只能靠渠道凭据（`ch=`）或平台后台数据。**2026-12-13 复核边界**：部署抽屉的「传输协议」只剩 Streamable HTTP 与 SSE，**已无 STDIO 选项**；以 Streamable HTTP + 魔搭免费资源「删除部署 + 新建部署」重建后，网关自报 0.5.0 / 契约 2.3.0，重建仍是刷新试用实例的手段。但当期生产 `/api/mcp` 与 npm latest 同为 0.5.0，**本次无法区分**该实例是代理我方端点还是容器内跑 npx——「跑 stdio 配置」仅由 2026-12-07 的 stdio 形态实证支撑，第 4 条的瓶颈顺序同样只对 stdio 形态成立；远程形态的版本与限流链路跟随哪一侧，待生产端点与 npm 版本错开时再判。复测三项（版本 / 契约 / `meta.brand`+`siteUrl`）仍是唯一验收，`utm_source` 桶归属以实测 UA 为准，不按形态臆断。**2026-12-22 判定（版本已错开，可直接读）**：npm latest 已是 0.7.0（官方源与 npmmirror 同步）而生产 `/api/mcp` 镜像仍是 0.6.1 时，「删除部署 + 新建部署」重建后的试用网关 `initialize` 自报 **0.6.1**、`tools/list` 七个工具但**无 `linxuan`**（即契约 2.5.0 面）——**Streamable HTTP 形态的魔搭试用实例跟随我方生产端点，不是容器内跑 npx**。后果三条：① 试用实例要拿到新契约必须等生产发版，重建只能续期（约 24 小时）与换实例；② 本节「发版后必做三步」的第 1 步（设置 → 编辑 → 保存刷工具元数据）受同一约束——检测打的就是登记的那个远程端点，生产落后期间刷不出新契约，**别把「保存成功」当成元数据已更新**；③ 该形态在 `[JobsQuota]` 里应落托管侧（`mcp_hosted`）而非 `mcp_stdio`，但本次**未实测 UA**（`tools/call` 响应是 SSE 分帧、未解析出正文），发版后再按 `ua=ruyuejian-jobs-mcp/*` 与 `X-Ruyuejian-Mcp-Surface` 复核定稿。原「容器跑 stdio 配置」的实证只对 2026-12-07 的 stdio 登记形态成立。
4. **限流瓶颈顺序**（按第 3 条的实际链路）：容器出口 IP 全体魔搭试用用户共享，打的是 `/api/jobs/*` 公开接口，所以先撞 backend 匿名档（1000 请求 / 6000 行/日 + per-IP 60 请求/分钟），**不经过 `/api/mcp` 边缘限流**；`RUYUEJIAN_MCP_HTTP_RATE_LIMIT` 对这条链路无效。同时在正文引导「复制到自有客户端直连远程端点」（按各自 IP 计，无共享问题）。
5. 「试用 / 工具测试」验收不能只看 `list_tools` 过检：直接打网关地址跑 `initialize` → `tools/list` → 一次 `search_jobs`，**核对 `serverInfo.version` 等于当期 npm 版本、`contractVersion` 等于 `src/contract.ts` 的 `CONTRACT_VERSION`、响应里带 `meta.brand` 与 `siteUrl`**（2026-12-07 实测正是这三项把「实例构件陈旧」暴露出来的——页面元数据已是 2.1.0，网关却仍返回 0.1.4 / 契约 1.0.0）。

**工具快照与托管实例的刷新机制（2026-12-07 实测定稿）**

魔搭上与「工具」相关的两份数据**来源不同、刷新方式不同**，混为一谈会误判「已更新」：

| 数据 | 来源 | 刷新方式 |
|---|---|---|
| Listing 的工具元数据（`GET /api/v1/mcpServers/<path>/<name>` 的 `Tools`、详情页 schema） | 登记 / 编辑保存时对登记的 Streamable HTTP 端点做一次**检测枚举**，与托管实例无关 | 「设置 → 编辑 → 保存」即触发（README 同批更新，更新时间随之变为当天） |
| 「工具测试」面板与访客试用地址 | 平台**免费资源容器实例**里跑的 npx 包 | 只在**删除部署任务 + 新建部署**时重装构件；「重置服务 / 重新部署」只续 24 小时有效期，创建时间与构件都不变，包版本会一直停在实例首次创建时的 latest |

由此得出发版后的必做三步（缺一即「文档已更新、试用仍是旧版」）：

1. 设置 → 编辑 → 保存（刷新 README 与工具元数据）；
2. 部署实例列表（`https://modelscope.cn/my/mcpDeploy?page=1&type=platform`，或详情页「连接服务」卡片）→ 删除部署任务 → 回 listing「新建部署 → 立即部署」；
3. 按第 5 条复测网关三项，确认版本与契约跟上了当期 npm 发布。

判读纪律：

- 实例到期（24 小时）后「工具测试」面板整块空白并提示「连接服务已到期」，**这是试用实例过期，不是 listing 坏了**，详情页工具元数据不受影响；徽章可能短暂显示 `Local`，保存或部署检测后回到 `Hosted`。
- 魔搭后台的「调用数 / 浏览数」会被自家探测与我们的验收调用抬高（2026-12-07 一次更新验收把调用数从 2 抬到 17、浏览数从 30 抬到 49），做转化判读前先剔掉验收窗口。
- Stdio 服务配置保持 `["-y","ruyuejian-jobs-mcp"]` **不锁版本**：锁 `@x.y.z` 会让每次发版都要改魔搭配置才能跟进，而不锁 + 重建实例即可拿到 latest（npmmirror 与官方源均已同步）。

**度量基线（改名 / 改描述前后各记一周）**

- 魔搭侧：Listing 浏览数、安装 / 连接数（后台截图留档）。
- 自有侧：`[JobsQuota]` 中 `ua=ruyuejian-jobs-mcp` 的请求量 / 行数、`/api/mcp` 的 429 率，配合第 6 节每周 `eval:live` 的 `no_results` 与 `officialUrl` 缺失率，确认「安装后是否真用起来」。热榜排名是结果不是指标，勿直接当验收项。

**评论区运营**

当天回复留言；高频接入问题沉淀回 README。README 改动走主仓库提交 → 公开仓 subtree split + merge 同步（见 1b 节），Gitee 镜像同批同步。

## 3c. 百度 MCP World（分发范围含「百度其他场景调用」）

2026-12-05 提交时勾选了「支持在百度其他场景调用」。平台网关会把**所有百度用户的调用从少数出口 IP 发出**，按 IP 计的话整渠道共享一个桶：MCP 边缘 60 次/分钟、后端匿名档 1000 请求 / 6000 行/日，审核与放量都会 429。为此上线了「授权渠道档」：

**提交配置（配置信息不对外展示，可放密钥）**

- 类型：流式传输的 HTTP（streamablehttp）
- URL：`https://www.ruyuejian.com/api/mcp`
- 请求头（每行一个）：
  ```
  Accept=application/json, text/event-stream
  X-Ruyuejian-Channel=baidu
  X-Ruyuejian-Channel-Key=<channel secret>
  ```
- URL 参数（单条兜底形式，平台只接受一个 key=value 时用）：`ch=baidu.<channel secret>`
- 鉴权参数两栏留空（渠道密钥走上面的头/参数，不走 Bearer）

**上线前置配置（缺一即回落匿名档）**

- 服务器 `.env.prod` + `~/docker-compose.prod.yml`（分叉副本）：
  - mcp 服务：`MCP_CHANNELS=baidu:<secret>`、`RUYUEJIAN_MCP_HTTP_CHANNEL_RATE_LIMIT`（默认 150）、`RUYUEJIAN_MCP_UPSTREAM_RATE_LIMIT`（默认 180）
  - backend 服务：`JOBS_QUOTA_CHANNEL_KEYS=baidu:<secret>`（与 mcp 侧同值）
- nginx（仓库 `frontend/nginx.conf` 与服务器 `~/nginx.conf` 双边）：`location /api/` 内已加
  `proxy_set_header X-Ruyuejian-Channel "";` 与 `...-Key "";`——外部经 nginx 伪造该头会被剥离；
  mcp 容器直连 `http://backend:3000/api` 不经 nginx，故头能到达后端。
- backend 迁移 `20261205190000_seed_jobs_quota_channel_settings` 随启动执行，缺行时用代码缺省值。

**渠道档语义**

- MCP 边缘：签名渠道按渠道桶限流（不再按出口 IP），且不受窄爬虫 UA 拦截（平台网关 UA 不可控）。
- 后端：主体 `ch:<name>`，独立 rpm / 每日请求数 / 每日行数（默认 120 / 10000 / 100000），**不做 /24 聚合**、不落匿名档；凭据无效一律回落普通 IP 口径，伪造凭据不会放宽。
- 归因：渠道调用的 siteUrl 带 `utm_source=mcp_<name>`（如 `mcp_baidu`），渠道后台单列 MCP 桶。
- 额度用尽返回 `JOBS_CHANNEL_QUOTA_EXCEEDED`（MCP 侧映射为非重试错误），**不带注册引导**——平台不能登录。

**验收（发版后）**

1. `curl -X POST https://www.ruyuejian.com/api/mcp -H 'X-Ruyuejian-Channel: baidu' -H 'X-Ruyuejian-Channel-Key: <secret>' ...` 能 `initialize`，且 `search_jobs` 返回的 siteUrl 含 `utm_source=mcp_baidu`。
2. 后端日志出现 `[JobsQuota] ... tier=channel channel=baidu subject=ch:baidu`。两种异常要分清：
   - 见 `渠道凭据无效，已按匿名口径处理`（每渠道名 10 分钟一条）：平台**带了**凭据但两侧密钥不一致，或 backend 漏配 `JOBS_QUOTA_CHANNEL_KEYS`；
   - 只有 `tier=anon` + 网关 IP、且无上述告警：平台**没转发**渠道头/参数，需回头检查提交配置或与平台确认。
3. 百度审核若报 406，确认请求头带 `Accept`；若报 403，确认密钥两侧一致。

**熔断与调参（均无需重建镜像）**

- 降额/提额：管理后台或 SQL 改 `jobs_quota_channel_*` 四个设置行（rpm / 请求数 / 行数）。
- 熔断：`jobs_quota_channel_enabled=0`（秒级生效，渠道返回非重试 429）；或把网关 IP 写入 `jobs:deny_ips`（拒绝名单对渠道照常生效）。
- 全量回滚：`jobs_quota_mode=off`（渠道与匿名档一起失效）。
- 渠道密钥轮换：两侧 env 同改后重建 mcp/backend 容器（发版门禁内）。

**判读纪律**

- 百度网关出口 IP 会被 `spider-stats.sh` 的「只打 API 零 HTML」段列为候选，**人工复核时必须剔除**，勿写入拒绝名单。
- 渠道放量优先看 `[JobsQuota] channel=baidu` 的请求/行数曲线与 MCP 429 率，再看 `utm_source=mcp_baidu` 的落地转化。

## 3d. Higress 官方 Hub（mcp.higress.ai）

流程依据官方 Issue #2113：准备 OpenAPI 文档 → `openapi-to-mcp` 生成 YAML → 写双语 README → PR 到 `plugins/wasm-go/mcp-servers/<name>/`；审核合并后 1 天内上线，全球用户可在 mcp.higress.ai 取接入地址。产物在 `mcp/higress/mcp-ruyuejian-jobs/`（`api.json` / `mcp-server.yaml` / `README.md` / `README_ZH.md`，目录结构与 `mcp-jd-hot-words`、`mcp-bravesearch` 一致）。

**与其他目录的根本差异：Higress Hub 走 REST-to-MCP**，工具由 Higress 网关直接打公开接口 `/api/jobs/*` 与 `/api/exams/notices*`，**不经过我方 `/api/mcp`**。后果三条：

1. 没有我方数据契约的 envelope（`contractVersion` / `status` / `meta` / `agentInstructions`），`postedWithinDays` 这类客户端补算也不存在。来源声明、空结果语义、禁止编造、额度错误码全部写进 tool description 与 `responseTemplate` 渲染文本（收口版已逐条内置）。
2. **默认拿不到授权渠道档**：`X-Ruyuejian-Channel*` 在 `location /api/` 被 nginx 剥离（防外部伪造），`ch=<name>.<secret>` 查询参数形式后端并不存在（只在 mcp 包内解析）。故未做下面「渠道档落地」前，Hub 出口 IP 只能按匿名档计（1000 请求 / 6000 行/日、rpm 60，匿名 IPv4 还叠 /24 聚合 9000 行/日），**整渠道共用一个桶**，放量必 429。
3. 归因靠链接：REST 不返回 `siteUrl`，由 `responseTemplate` 拼 `https://www.ruyuejian.com/job/{id}?utm_source=mcp_higress`（`channelClassifier` 按 `utm:mcp` 前缀归「MCP」桶，零后端改动）。

**日志形态判读（三条互不替代）**：`subject=ip:<Hub 出口 IP>` = Higress Hub 直连 REST；`subject=ip:172.20.0.7` = 我方托管 `/api/mcp` 共享桶；UA `ruyuejian-jobs-mcp/*` = stdio/托管 MCP 包。Hub 上线后先看 Hub 出口 IP 的 `/api/jobs/*` 与 `/api/exams/*` QPS 与 429 率（招考走独立配额键 `exams:quota:v2:*`，日志前缀仍是 `[JobsQuota]`），再按阶梯处置。

**渠道档落地方案（2026-12-05 拍板，替代「先按匿名档观察」）**：

- YAML 七个工具（4 职位 + 3 招考）都带 `X-Ruyuejian-Channel: {{.config.channel}}` 与 `X-Ruyuejian-Channel-Key: {{.config.channelKey}}`，`server.config` 预置 `channel: higress`、`channelKey: ""`。**密钥值不入库**——公开仓库里只留占位，真实值走 Higress 平台侧配置。招考三工具（`search_exam_notices` / `get_exam_notice` / `match_exam_positions`）均已写入目录的 `api.json` / `mcp-server.yaml` 与双语文档；其中 `match_exam_positions` 于 2026-12-19 补录：POST `/api/exams/match` 的条件在请求体，经 `openapi-to-mcp` v1.0.0 实测支持 POST `requestBody`（生成 `position: body` 参数 + `Content-Type: application/json`），且 Higress `pkg/mcp/server/rest_server.go` 确认 `position: body` 参数由 `json.Marshal` 组装为请求体；收口版显式保留 `default`（`scope=open`、`limit=5`、`offset=0`、`positions_limit=20`），条件参数无默认值、未传即不出现于请求体，`EMPTY_CRITERIA`（400）由 `errorResponseTemplate` 转述并提示向用户补问条件。**`/api/exams/*` 未发版前 eval:live 对其 404 只报 `exam: not_deployed`，不算失败**（Higress Hub 上的招考工具在发版前会拿到 404，属预期）。
- 生效前置（缺任一即回落匿名档，功能与审核都不受影响）：
  1. backend `.env.prod` + 服务器 compose 分叉副本加 `JOBS_QUOTA_CHANNEL_KEYS=higress:<secret>`（≥16 位随机），重启 backend 容器；
  2. nginx 双边（仓库 `frontend/nginx.conf` 与服务器 `~/nginx.conf`）把 `location /api/` 现有的两行 `proxy_set_header X-Ruyuejian-Channel* "";` 改成**按 Hub 出口 IP 条件放行**：`geo $hub_egress { ... }` + `map` 出通道名/密钥两个变量，非 Hub 来源仍置空。这样外部伪造照旧被剥，密钥即便随公开仓库外泄也只在 Hub 出口生效；
  3. 把 `<secret>` 交给 Higress 维护者填进平台侧配置（PR 正文注明「`config.channelKey` 由如约见提供，用户无需填写」）；若他们只读仓库 YAML，则合并后追加一次小 PR 补值。
- **顺序**：PR 先以 `channelKey: ""` 提交（合并即上线，回落匿名档不影响试用）→ 上线后从 nginx 访问日志取 Hub 真实出口 IP（网关 UA 实测 `envoy` / 空 UA / `curl` 均返回 200，不被现有 UA 拒绝名单挡）→ 再做上面 1–3。**第 1、2 步属生产改动，必须等用户下达含「请将最新项目部署到腾讯云服务器」的完整发版指令**，nginx 侧另按双边分叉规范最小增量 + `nginx -t` + reload。
- 兜底：若 Higress 侧无法承载密钥，退回「Hub 出口 IP 写入 Redis `jobs:quota:engine_ips`」豁免（秒级生效与回滚，代价是这些 IP 对本接口无限额，须先确认出口 IP 固定且不与其他租户共享）。
- 验证：backend 日志出现 `[JobsQuota] ... tier=channel channel=higress subject=ch:higress`；若仍是 `tier=anon` + 网关 IP，说明头被 nginx 剥离或两侧密钥不一致。额度耗尽返回 `JOBS_CHANNEL_QUOTA_EXCEEDED`（不带注册引导），渲染文本的 `errorResponseTemplate` 已能原样转述。

**生成与收口**：本机无 Go，走 Docker（`MSYS_NO_PATHCONV=1` 必带）：

```bash
MSYS_NO_PATHCONV=1 docker run --rm \
  -v "C:/Users/yangl/Documents/ruyuejian/mcp/higress:/work" \
  -e GOPROXY=https://goproxy.cn,direct golang:1.24-alpine \
  sh -c "go install github.com/higress-group/openapi-to-mcpserver/cmd/openapi-to-mcp@latest \
    && /go/bin/openapi-to-mcp --input /work/mcp-ruyuejian-jobs/api.json \
       --output /work/openapi-to-mcp.generated.yaml --server-name ruyuejian-jobs --validate"
```

生成物 `mcp/higress/openapi-to-mcp.generated.yaml` 保留作对照，**不随 PR 提交**：它用 `responseTemplate.prependBody` 直出原始 JSON，会把内部字段（`source: "crawler"`、`view_count`、门店级 `locations` 数组）整包喂给模型，且 `outputSchema` 会让 Higress 把原始 JSON 当 `structuredContent` 原样回传。收口版一律改成受控 `responseTemplate.body` 渲染并删掉 `outputSchema`，同时补 `errorResponseTemplate`（非 2xx 走它，否则 Hub 会把整段 429 body 丢给模型）。

**改 YAML 必须过渲染校验**：模板只在运行时报错，且 `prependBody`→`body` 属结构性改动。用 Higress 同款 `github.com/higress-group/gjson_template` 对真实响应离线渲染（临时 Go 模块，yaml → 每个 tool 的 `responseTemplate.body` / `errorResponseTemplate` 逐一 Execute），断言零 PARSE/EXECUTE 错误，并覆盖空结果、429、时间线未收录三条分支（2026-12-05 首轮：4 工具 × 8 组样本全通过，611KB 原始响应渲染成 2.5KB 文本；2026-12-17 招考两工具补录：列表正常/空/429、详情全文/节选/link_only/下架/404 共 8 组样本全通过；2026-12-19 `match_exam_positions` 补录：正常分组/专业未解析/空结果/空分组/truncated+OCR/400 EMPTY_CRITERIA/429/渠道额度共 8 组样本全通过；2026-12-22 `recruitCountSource` 渲染收口：列表混源/空/429 + 详情 positions_sum/llm/404 共 6 组全通过，四种来源分支（positions_sum 带汇总标注、llm 带模型抽取标注、body 不加标注、null 显「未公布」）均与生产 `/api/exams/notices*` 真实响应核对一致）。**离线渲染两个实操坑**：① 校验样本必须带顶层 `success: true`，否则模板走错误分支、渲染结果与空结果等长，看似通过实则没测到目标行；② `gjson_template.Template.Execute` 的 data 形参是 `[]byte` 原始 JSON（无 ParseJson 之类助手），Git Bash 下挂载临时目录须用 `cygpath -m` 转成 Windows 路径再 `-v`，否则容器内找不到文件；Go 依赖拉取须带 `GOPROXY=https://goproxy.cn,direct`（默认 proxy.golang.org 本机不可达）。

**提交前已生产实证的接口事实（勿再猜）**：

- 空字符串参数无害：`job_title=` / `location=` / `company_name=` / `recruitment_type=` 在后端按 falsy 忽略，模型传空不会把结果打成 0（实测同条件带空参与不带均为 10162 条）。
- `recruitment_type` 在 REST 侧是**原值等值查询**，库里只有 `social|campus`；`intern→campus` 映射只发生在我方 MCP 包内，**Hub 工具面不得出现 `intern` 取值**。
- `/jobs/companies` 无 `limit`（全量返回，实测 1059 家 / 611KB，瑞幸单家 `locations` 6974 项），渲染侧截前 15 家、每企业地点截 8 处并注「等 N 处」；**不要退回直出 JSON**。
- `/jobs/list` 的 `total` 是全量命中数（无筛选时 ≈29.7 万），渲染文本已区分「total」与「本页条数」。
- `campus-timeline` 的 `timeline` 当前 0 行（`campus_recruit_timelines` 按 `recruit_year` 取当年，2027 届批次尚未录入），工具描述与渲染已按「暂未收录 + 回落到近期校招岗位」处理，勿当接口故障。
- 匿名档 `jobs_quota_mode` 生产为 `enforce`（2026-11-25 起），Hub 上线后出现 429 属预期。

**PR 与后续**：Fork `higress-group/higress` → 分支加目录 `plugins/wasm-go/mcp-servers/mcp-ruyuejian-jobs/`（四个文件）→ 向 `main` 发 PR。标题 `Add ruyuejian-jobs MCP server`；正文写明只读、无 API key、七个工具（4 职位 + 3 招考：search_exam_notices / get_exam_notice / match_exam_positions）、数据来源与按日刷新口径、`config.channel/channelKey` 是如约见自配的渠道标识（用户无需填写）、`api.json` 为底层接口文档、`mcp-server.yaml` 由 openapi-to-mcp 生成后按官方文档做了渲染收口。**Hub 上线前不要往 `mcp/README.md` 的 Links 加地址**（与 4b 节同规矩：未生效不外露）；上线后再补一行 `Higress Hub: https://mcp.higress.ai/`。

**上线后验收**：① 在 mcp.higress.ai 取接入地址，用真实客户端跑 `search_jobs(job_title=算法, location=上海)`，确认拿到渲染文本而非原始 JSON、链接带 `utm_source=mcp_higress`；② 跑一次空结果与一次超额度场景，确认模型转述的是「无匹配岗位 / 额度用尽可注册」而不是改用其他来源；③ 招考工具在 `/api/exams/*` 发版后再验：`search_exam_notices(province=广东)` 拿到公告与 `https://www.ruyuejian.com/exams/{id}?utm_source=mcp_higress` 链接，`get_exam_notice` 对已下架/不存在 id 返回 `NOT_FOUND` 文案而非重构内容，`match_exam_positions(education=本科)` 拿到分组、免责声明与带 `utm_source=mcp_higress` 的公告链接，不传任何条件返回 `EMPTY_CRITERIA` 文案并提示补问条件；④ 驾驶舱渠道矩阵看 `utm:mcp_higress` 落地（小样本，弱信号，量小不代表失败）。

## 4. 上线站内入口

本地 `/mcp` 页面、发现页入口和 `llms-full.txt` 已实现。上线属于生产发版，必须走项目既有门禁，不能由本手册绕过。

如需交给 Agent 执行生产部署，请另行明确发送完整指令：**「请将最新项目部署到腾讯云服务器」**。部署后验收：

1. `https://www.ruyuejian.com/mcp` 可直达且刷新不 404。
2. `/ai-tools` 工具栏出现「MCP 接入」并能跳转。
3. 页面复制按钮在 HTTPS 下可用，复制内容与 README 配置一致。
4. `https://www.ruyuejian.com/llms-full.txt` 包含 MCP 段落。
5. 移动端与桌面端各检查一次，确认无横向溢出。

## 4b. 部署远程 Streamable HTTP 端点（受发版门禁约束）

远程优先策略的托管端点 **`https://www.ruyuejian.com/api/mcp`** 由本包的 HTTP 入口（`dist/http.js`，bin `ruyuejian-jobs-mcp-http`）提供，与 stdio 共用 `createJobsMcpServer()` 工厂，工具与数据契约不分叉。**当前状态（2026-12-01 实测）：端点已在生产运行**（`initialize` 返回 200）。**对它的任何变更（镜像重建、compose/nginx 改动）仍属生产发版动作**，必须等待用户明确下达包含「请将最新项目部署到腾讯云服务器」的指令，本手册不得绕过门禁；下文部署形态既是首次上线清单，也是每次变更的核对清单。

**为什么是这个 URL（2026-11-25 只读探测定案，勿改回 `/mcp`）**：主域 `/mcp` 已被站内落地页占用（`www.ruyuejian.com/mcp` 返 200 HTML），apex `ruyuejian.com` 全路径 301 到 www——所以 `ruyuejian.com/mcp` 会被 301 到落地页，MCP 客户端拿不到端点。`/api/mcp` 走站点既有动态 `/api` 前缀（POST 过 EdgeOne 已验证），零新增 DNS/证书，只差一条 nginx location。

部署形态（已在生产运行；后续变更随发版生效）：

1. **独立容器**：`docker-compose.prod.yml` 的 `mcp` 服务（镜像 `ruyuejian_container/mcp`，随 `build-images.bat`/`push-images.bat` 同 TAG 构建推送）。容器内监听 `0.0.0.0:8080`，MCP 路径对齐公网路径 `/api/mcp`，不发布宿主端口，仅内网可达。
2. **nginx 反代（服务器 `~/nginx.conf`，分叉维护规范：先 diff 再最小增量，严禁整文件覆盖）**——最长前缀匹配自动优先于既有 `/api/` 段，放在哪都生效：
   ```nginx
   location /api/mcp {
       proxy_pass http://mcp:8080;   # 不带 URI，路径原样透传（容器路径=公网路径）
       proxy_http_version 1.1;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Real-IP $remote_addr;   # 限流键来源（覆盖语义，客户端自带值被丢弃）
       proxy_read_timeout 300s;      # SSE 长连接余量
   }
   ```
   改完 `docker exec ruyuejian-frontend nginx -t && docker exec ruyuejian-frontend nginx -s reload`；仓库 `frontend/nginx.conf` 同步加同段保持基线一致。
3. **限流 IP 来源**：生产**必须** `RUYUEJIAN_MCP_TRUST_PROXY=1`（compose 已设）——容器内 `req.socket.remoteAddress` 是 nginx 容器 IP，不开 trust proxy 等于**全体用户共用一个 60/min 桶**。开启后 `clientIp()` 优先取 nginx 写入的 `X-Real-IP`（`proxy_set_header` 覆盖语义，客户端自带的同名头被丢弃；www 自 2026-12-12 起经 EdgeOne 回源，`$remote_addr` 由 nginx realip 按 `EO-Connecting-IP` 还原为真实客户端），其次取 XFF **右段**（最近一跳代理追加值）；客户端可控的 XFF **左段永不采信**（2026-11-30 修复：此前取左段，客户端每次随机改左段即得新 key，按 IP 60/min 形同虚设）。**部署约束**：前置代理必须覆盖 `X-Real-IP` 或在 XFF 右侧追加，不得透传客户端原值；若 `www` 日后迁入 EdgeOne，`$remote_addr` 变 EO 节点 IP、同节点用户共桶，须在 nginx 该 location 加 `set_real_ip_from <EO 回源网段>` + `real_ip_header`。进程级硬上限仍靠共享上游桶（30 req/min）+ 可选 Bearer（`MCP_HTTP_TOKEN`，.env.prod 注入）。**上游配额归属（2026-11-30 本地已实现待发版）**：`trustProxy` 开启时 `http.ts` 把同一已验证 IP（须 `net.isIP` 字面地址）经 `withClientIp` 绑成每请求 gateway 视图（共享实例的 30/min 预算不变），`api.ts` 以 `X-Forwarded-For: <该 IP>` **单条**写入上游请求、不转发客户端自带 XFF 链；backend `trust proxy=1`、socket 对端是 mcp 容器、恰一跳可信，配额主体由 `ip:172.20.0.7` 共享桶变为逐调用方 `ip:<真实 IP>`（上游不带 Authorization，仍为 anon 档，与 stdio 同口径）。`trustProxy` 关闭或头值非字面 IP 时不带 XFF、backend 回落 socket 地址。回滚无独立开关，随 mcp 镜像回退上一 TAG。
4. **上游走内网**：compose 已设 `RUYUEJIAN_API_BASE_URL=http://backend:3000/api`，免绕 EdgeOne/公网回环，省出口带宽。
5. 多副本时进程内 limiter 失去全局语义，须在 nginx/Redis 层做共享限流（当前单副本，暂不涉及）。缓存放心：SDK 响应自带 `Cache-Control: no-cache, no-transform`，边缘 JSON（healthz/401/429）自带 `no-store`，EdgeOne 跟随源站。

发版后验收（只读）：

1. `docker compose ps` mcp 容器 healthy（healthcheck 打容器内 `/healthz`）；`docker exec ruyuejian-mcp wget -qO- http://127.0.0.1:8080/healthz` 返回 `{"status":"ok"}`。
2. `curl -s -X POST https://www.ruyuejian.com/api/mcp -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"initialize",...}'` 返回 JSON-RPC result；再用真实 MCP 客户端 `claude mcp add --transport http ruyuejian-jobs https://www.ruyuejian.com/api/mcp` 跑 `listTools`/`search_jobs`，验 `contractVersion` 与 `src/contract.ts` 的 `CONTRACT_VERSION` 一致（本地源码当前 `2.7.0`；旧镜像返回 `1.x` 属预期，说明新镜像尚未发版），且带 `source.officialUrl` 与 `siteUrl`。**npm 发布只更新 stdio/npx 用户；远程端点必须随生产发版重建 MCP 镜像后才生效；魔搭广场另有两条独立链路（listing 元数据靠编辑保存触发检测、托管试用实例靠删除重建拉新包），见第 3b 节「工具快照与托管实例的刷新机制」。**
3. 连续打满限流后出现 429 + `Retry-After`；若启用 Bearer，无 token 返 401。
4. `server.json` 的 `remotes[0].url`（`https://www.ruyuejian.com/api/mcp`）与实际一致；npm/Registry 发布时回读确认远程条目生效。
5. 站内 `/mcp` 页的接入口径已随前端改动切远程优先（含 stdio 兜底 tab）——须与 nginx location 同一次发版生效，勿在 location 未加时单独放前端页面（会宣传一个 404 端点）。`llms.txt`/`llms-full.txt` 的 MCP 段落应补远程端点口径：端点已上线，发版时核对线上文件是否已带远程 URL，未带则随该次发版补齐（此前「端点未上线前不改」的约束已解除）。
6. backend `[JobsQuota]` 日志中 `ua=ruyuejian-jobs-mcp/<镜像构建时的 mcp/ 版本>`（功能口径自 0.2.2 起；旧客户端仍报自己的版本，如 0.1.4）的行 `subject=ip:<调用方真实 IP>`，托管调用不再出现 `subject=ip:172.20.0.7`（重现 = 透传未生效：旧镜像或 `RUYUEJIAN_MCP_TRUST_PROXY` 未开）。
7. 曝光与配额口径（自 0.2.2 起，随 mcp 镜像发版生效）：返回的 `siteUrl` 带 `?utm_source=mcp_hosted`；匿名额度用尽时 `error.code=REGISTRATION_REQUIRED` 且带 `error.registerUrl`，拒绝名单命中为 `ACCESS_DENIED`（`retryable:false`）；`initialize` 返回的 `instructions` 含 Ruyuejian 品牌与来源口径。nginx/DSN 无需改动。

**灰度纪律**：先小范围验证滥用面与限流有效性（盯 `/api/mcp` 的 429 率与上游桶命中），再对外推广远程 URL；宁可暂缓放量，也不要让一个随时可能因滥用被迫下线的端点损伤已接入用户的信任。回滚：nginx 删 location 即断外路（容器可留），server.json `remotes` 随下次 npm 发布移除。

## 5. 集中曝光文案

前提：npm、官方 Registry、真实客户端安装均已验收，再安排发布。HN/Reddit 选择周二至周四；使用有真实历史的账号，并在评论区回答数据覆盖、刷新、爬取方式和隐私问题。

### Show HN

标题：

```text
Show HN: Ruyuejian MCP – Search China tech jobs from official career pages
```

正文：

```text
Finding relevant openings often means jumping between company career pages, filters and pagination. Ruyuejian Jobs MCP lets Claude, Cursor and other MCP clients query active China tech jobs directly.

The data is collected from public company career pages rather than third-party job-board aggregators. Results preserve the official source URL when available, official publication time and first-seen time. It is refreshed daily, not in real time; unavailable fields remain null.

There are seven read-only tools: search_jobs, get_job_detail, list_companies, get_campus_timeline, search_exam_notices (official government recruitment notices, 公务员 / 事业单位招考), get_exam_notice and match_exam_positions (an anonymous pre-screen of official exam position tables against the criteria the user provides; it is not eligibility advice). Empty results, partial date-window coverage and upstream failures are explicit so the agent should not fill gaps from memory.

Install:
{
  "mcpServers": {
    "ruyuejian-jobs": {
      "command": "npx",
      "args": ["-y", "ruyuejian-jobs-mcp"]
    }
  }
}

Source: <独立公开仓库地址>
Registry: com.ruyuejian/ruyuejian-jobs-mcp
```

### r/ClaudeAI 与 r/mcp

标题：`A read-only MCP for searching China tech jobs from official career pages`

正文采用 Show HN 的痛点和安装段，但去掉发布式宣传，补充一句：`I built this to make agent-based job search traceable back to official postings. Feedback on tool schemas, empty-result behavior and date filtering is especially welcome.` 不要在多个子区逐字刷屏。

### V2EX / 掘金 / 即刻

标题：`把如约见岗位库做成了 MCP：在 Claude/Cursor 里直接查公司官网岗位`

正文：

```text
如约见岗位库现在可以通过 MCP 接入 Claude、Cursor 等客户端。你可以直接说「帮我找北京最近三天发布的 AI 产品经理岗位，给出官网链接」。

数据由企业官方招聘页直接采集，非第三方岗位聚合；保留官网来源、官网发布时间和首次收录时间，按日刷新，不是实时接口。工具只读、无需 API key。空结果、部分日期覆盖和上游故障会明确返回，避免让模型补编岗位。

安装配置：
{
  "mcpServers": {
    "ruyuejian-jobs": {
      "command": "npx",
      "args": ["-y", "ruyuejian-jobs-mcp"]
    }
  }
}

代码：<独立公开仓库地址>
```

## 6. 发布后的质量闭环

每周以及每次修改 Schema 后执行 `npm run eval:live`。重点看：

- 工具调用成功率、上游错误率和耗时；
- `no_results` 比例及日期过滤 `partial` 比例；
- 有结果但 `officialUrl=null` 的比例；
- 有结果但 `siteUrl` 缺失的比例（仅在上游 id / slug 非规范形态时才会缺失，应接近 0；升高说明上游主键形态变了，先查上游再谈契约）；
- Agent 回答是否把 `siteUrl` 与 `officialUrl` 并列展示（抽查对话记录；只给官网链接说明客户端忽略了 `agentInstructions`，考虑加强工具描述而非改契约）；
- 是否出现模型补造岗位、日期或官网链接的反馈。

本地排障可设置 `RUYUEJIAN_MCP_TELEMETRY=1`，事件只写 stderr，不含原始查询词、岗位 ID、描述或 URL。若遥测显示某类查询持续空结果，先改工具 Schema/描述或补 eval，再考虑扩大推广，不用新增目录掩盖质量问题。
