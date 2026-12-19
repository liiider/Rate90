# Rate90 部署与运维

本指南以仓库根目录为命令执行位置。静态站可独立使用，持续更新由采集端生成并发布数据快照。

## 静态站

使用 Python 3.9 或以上版本从公开快照生成双语网站，静态托管目录为 `dist/search-site/`。Vercel 项目关联自己的 GitHub 仓库，根目录选择仓库根目录，由 [vercel.json](../vercel.json) 指定输出目录、部署规则和缓存策略。

本地 HTTP 服务需要 Node.js 22.9 或更高版本。

```sh
npm start
```

直接打开 `public/index.html` 也可离线浏览。需要分发离线版时运行 `python3 scripts/package-static.py`（Windows 可用 `py -3`），解压 `dist/Rate90-static.zip` 后打开 `index.html`。

## 采集器初始化

1. 在项目根目录创建 `.env.local`，写入 `BSD_API_TOKEN=<你的 BSD API 密钥>`，或通过进程环境提供同名变量。
2. 新安装且没有原始样本时，创建 `data/bsd-sample.json`，文件内容为 `{"matches":[]}`。已有样本的安装沿用原文件。
3. 执行一次采集，或启动常驻采集器。

```sh
npm run collect
npm run collect:watch
```

比赛记录与任务队列保存在 `data/collector/rate90.sqlite`，重启后接续进度。采集调度、重试机制、Linux systemd 用户服务及接口说明见[比赛接口文档](matches-api.md#按赛程自动采集)。macOS 可在安装 Python 3 后运行 `npm run collect:install`，将采集器配置为随用户登录启动。

## AI 赛前推荐与战术复盘

在采集端现有 `.env.local` 添加 `RATE90_AI_KEY=<OpenAI 项目密钥>`。也可通过 `OPENAI_API_KEY` 环境变量提供密钥。当前模型与提示词由 `server/prematch-ai.mjs` 和 `server/tactical-review.mjs` 管理。

默认通过 OpenAI Responses API 生成赛前推荐和主客队战术复盘。兼容网关可使用 `RATE90_AI_BASE_URL` 指定包含版本号的 API 根地址。浏览静态站时，页面直接加载已经发布的分析结果。

Linux 上已运行 systemd 用户采集服务时，可执行以下工具，按提示输入密钥。工具验证网络和接口后保存设置并重启服务。

```sh
python3 deploy/configure-openai.py
```

如果 OpenAI 仅可通过 Docker 桥接网络访问，可复用一个已验证联网、包含 Python 3.8+ 和 curl 的容器镜像及桥接网络。将 `existing-container` 替换为实际容器名。

```sh
socket=$(python3 deploy/openai-network.py existing-container) &&
  python3 deploy/configure-openai.py --socket "$socket"
```

手动编辑配置后，执行以下命令载入设置与查看日志：

```sh
systemctl --user restart rate90-collector.service
journalctl --user -u rate90-collector.service -f
```

赛前评估结合双方同赛事近期射门、非点球 xG、分时段机会和可用的积分形势、休息、伤停等资料，按整轮或日期范围推荐比赛。每组取得可用数据时首次评估，并在首场开赛前复查。SQLite 记录实际输入、提示词版本、模型、生成时间及结果，业务数据变化时才重新调用模型。战术复盘在符合条件的比赛完赛、数据就绪后按主客队生成，已有结果可复用。

## 数据快照与正式站发布

采集器先生成比赛日详情文件，再更新 `public/ui/data/collected-index.js`。自托管发布任务应同时同步索引、其引用的比赛日文件和赛前推荐文件。原始数据、SQLite 与凭据保存在采集端。

正式站的发布器通过 `deploy/publish-home.py` 将有实际业务变化的静态快照和英文 SEO 页面提交到 GitHub 的 `main` 分支。当前正式站按北京时间每日 09:45 增量归档 BSD 数据，10:30 和 18:30 集中检查是否需要发布。历史生成文件随发布清理，部署验证失败时复查上线状态。具体调度以运行配置和代码为准。

自托管时，根据自己的仓库和目录调整发布配置。已安装 Rate90 正式站发布器的 Linux 主机可即时发布一次。

```sh
python3 ~/.local/share/rate90-publish/publish.py
```

### 双语网站与搜索收录

Linux 发布器负责比赛数据与基础英文目录。网站构建读取 `public/ui/data/` 的已发布索引、球队和赛前资料，无需数据库、API 密钥或外部请求。只对已结束且六项评分完整的场次生成单场详情。

正式站的[中文赛程](https://r90.liderrr.cc/zh/today/)按北京时间排列，[英文赛程](https://r90.liderrr.cc/en/today/)使用 UTC。每次构建时列出当天余下场次和次日赛程，使用明确的日期，覆盖晚间发布后跨过午夜的比赛。浏览器按已知的开球时间标记下次开球，时间待定的场次不参与。赛程变动和评分随下一次数据发布更新。

```sh
python3 deploy/search_site.py --live
python3 deploy/check_search.py
python3 -m http.server --bind 127.0.0.1 --directory dist/search-site 8000
```

访问 <http://127.0.0.1:8000/>。省略 `--live` 可以按快照时间复现结果。需要离线预览新页面时，可在工作副本运行 `python3 deploy/search_site.py --out public`。不要将生成的整站目录提交到主分支。

发布器仍用 `deploy/seo_pages.py` 生成输入。构建保留兼容的基础 `sitemap.xml` 和两个英文页的 `rate90-content` 数据标识，另用 `rate90-render` 校验最终 HTML。每次数据发布都会重新生成导航、比赛页和互不重复的子地图。全量验证会检查站内链接可达性、双向语言链接、标题、描述、结构化数据、社交图片和公开资源。

使用自有域名时先修改 `BASE`、前端中的绝对网址和站点所有权文件。将 [站点地图索引](https://r90.liderrr.cc/sitemap-index.xml) 提交给已验证的站长平台。检查读取结果和已发现网址数，之后单独查看实际编入索引和搜索表现。

[中文 RSS](https://r90.liderrr.cc/feed-zh.xml) 和 [英文 RSS](https://r90.liderrr.cc/feed-en.xml) 各提供最新 60 场已评分比赛，使用比赛页的固定地址作为标识，跟随公开数据更新。可在 RSS 阅读器中订阅，也可向支持 RSS 2.0 的搜索引擎提交近期更新。完整归档仍由站点地图索引提供。

[赛季榜](https://r90.liderrr.cc/zh/best-matches/)按六维齐全的完赛样本比较全场推荐占比。列表和导航优先使用小尺寸图标。原图变更后旧缩略图会自动停用，仍可使用原图。可在安装了 libwebp 的本地运行 `node scripts/build-badges.mjs` 更新缩略图，再将 `public/ui/small/` 中新生成的 WebP 随源图一起发布。线上构建和采集端均无需安装 libwebp。

IndexNow 验证文件是公开的域名证明。通知脚本使用 Bing 的 IndexNow 免费入口，参与协议的搜索引擎会共享提交内容。正式网站发布后可运行下列检查，默认只读。脚本会核对正式域名上的地图和样本页面，确保与待提交版本一致。用标题、摘要和主体文本识别更新，换图或样式变化不会单独触发提交。旧版按文件字节生成的回执需要通过 `--previous-build 旧版站点目录` 一次性校验迁移。首次通知使用 `--initial --send`，之后用 `--send` 仅发送内容发生变化的页面。保留 `dist/indexnow-receipt.json` 供增量比较，回执不随网站发布。HTTP 200 表示已接收，202 表示仍待验证，两者都不代表页面已收录。

```sh
python3 deploy/submit_indexnow.py
```

### 更新家中主机

已有受管 Linux 采集器可从 Mac 执行代码升级，保留服务器上的数据库、配置和采集进度。将 `user@host` 替换为实际 SSH 目标。

```sh
./deploy/update-linux.command --code-only user@host
./deploy/update-publisher.command user@host
```

## 开发与回归验证

| 命令 | 用途 |
| --- | --- |
| `npm test` | Node.js 后端及数据回归测试。完整复现需要固定样本和相应轮次原始数据 |
| `npm run test:ui` | 页面交互测试。首次运行可执行 `npm install --no-save --package-lock=false jsdom@26` |
| `python3 -m unittest discover -s deploy -p 'test_*.py'` | 发布器和双语页面测试 |
| `npm run fetch:round` | 使用 BSD 密钥抓取测试轮次 |
| `npm run verify:round` | 使用对应轮次归档中的 `manifest.json` 和 `events/` 离线复算 |
| `npm run build:snapshot` | 基于固定样本和轮次归档重建静态快照 |
| `npm run collect -- --publish-only` | 从已有 SQLite 记录重新生成采集快照 |
| `npm run collect:season` | 扫描本赛季并按任务进度回填已完赛比赛 |

[项目主页](../README.md) · [比赛接口与评分算法](matches-api.md) · [前端与展示快照](frontend.md)
