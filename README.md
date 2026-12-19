# Rate90

**无剧透足球回看指南 · Spoiler-free football replay guide**

[在线使用](https://r90.liderrr.cc/) · [English guide](https://r90.liderrr.cc/en/) · [版本记录 / Releases](https://github.com/liiider/Rate90/releases)

Rate90 帮助球迷在不知道比分的情况下，找到值得回看的足球比赛。通过比赛观赏分、比赛风格、赛前推荐和赛后战术复盘，快速决定看全场、看集锦还是跳过。

Rate90 helps football fans discover which matches are worth watching without spoiling the result. Explore match ratings, viewing recommendations, pre-match analysis and post-match tactical reviews.

## 核心功能 / Features

| 功能 | Feature |
| --- | --- |
| 比赛观赏分、六维雷达图和比赛风格标签 | Watchability ratings, six-axis radar charts and match style tags |
| 周末精选、近期推荐及赛季榜单 | Weekend highlights, recent picks and season rankings |
| 按赛事、轮次、日期和球队查找比赛 | Browse by competition, round, date and team |
| AI 赛前推荐与具体观赛理由 | AI pre-match picks with match-specific reasons |
| 首发阵容、比赛动态、技术统计及主客队战术复盘 | Lineups, match events, statistics and tactical reviews for both teams |
| 无剧透保护、中英文、时区切换、深浅色主题 | Spoiler protection, Chinese and English, time zones and light/dark themes |

覆盖欧冠、英超、西甲、德甲、意甲和法甲。 / Covers the UEFA Champions League and Europe's top five leagues.

## 按观赛时间选场 / Find a match

想知道[昨晚哪场球值得补](https://r90.liderrr.cc/zh/last-night/)？也可以看[周末回看推荐](https://r90.liderrr.cc/zh/weekend/)，再按[英超](https://r90.liderrr.cc/zh/leagues/premier-league/)或[欧冠](https://r90.liderrr.cc/zh/leagues/champions-league/)查找轮次。想看直播可以从[今日赛程](https://r90.liderrr.cc/zh/today/)开始。

Compare [last night’s matches](https://r90.liderrr.cc/en/last-night/), the [best weekend replays](https://r90.liderrr.cc/en/weekend/) or [today’s fixtures](https://r90.liderrr.cc/en/today/). Browse [team rankings](https://r90.liderrr.cc/en/rankings/) and see [how the six ratings work](https://r90.liderrr.cc/en/method/). Rate90 helps you select a match without revealing the result. It does not host video.

[赛季回看榜](https://r90.liderrr.cc/zh/best-matches/)可按全场推荐占比、观赏分、悬念、攻防往返或节奏比较六项赛事。 [Compare competitions and find the best games of the season](https://r90.liderrr.cc/en/best-matches/).

订阅最近 60 场比赛的无剧透评分 · Subscribe in your RSS reader · [中文 RSS](https://r90.liderrr.cc/feed-zh.xml) · [English RSS](https://r90.liderrr.cc/feed-en.xml)

## 本地预览 / Quick start

克隆仓库后直接打开 `public/index.html`，即可使用自带的比赛快照离线浏览。启动本地 HTTP 服务需要 Node.js 22.9 或更高版本。

Open `public/index.html` for a standalone preview with the bundled match snapshots. To run the HTTP service, use Node.js 22.9 or later:

```sh
git clone https://github.com/liiider/Rate90.git
cd Rate90
npm start
```

访问 / Visit <http://127.0.0.1:3000>.

## 部署静态站 / Deploy

运行 `npm run build:search -- --live` 和 `npm run test:search`，将 `dist/search-site/` 发布到静态托管服务。仓库的 [Vercel 配置](vercel.json) 已包含构建步骤。[部署说明](docs/deployment.md) 介绍了站点地图、数据更新和验证流程。

如需离线版，可以用以下命令打包，解压后打开 `index.html`。

Use Python 3.9 or later to build and check the bilingual site, then publish `dist/search-site/`. To package the offline version, run the following command.

```sh
python3 scripts/package-static.py
```

## 自行采集和更新

采集端使用 Node.js 和 SQLite，获取赛程、比赛详情，计算观赏分并生成站点所需的静态快照。配置 BSD API 密钥后，可执行一次采集，或启动常驻采集器。

```sh
npm run collect
npm run collect:watch
```

首次采集的数据准备、可选 AI 配置、定时发布和服务器部署步骤见[部署与运维指南](docs/deployment.md)。

The collector uses Node.js and SQLite to fetch fixtures, rate matches and generate static snapshots. AI analysis is optional and runs on the collector. See the [deployment guide](docs/deployment.md) for setup and publishing.

## 项目结构 / Project structure

| 目录 | 内容 / Contents |
| --- | --- |
| `public/` | 静态前端、英文搜索落地页和评分展示快照 / Static site, English landing pages and published snapshots |
| `server/` | 数据接口、评分、标签、采集及 AI 分析 / Data API, rating engine, collection and AI analysis |
| `scripts/` | 本地服务、数据处理、快照构建和测试 / Local server, data processing, builds and tests |
| `deploy/` | 采集器部署、静态发布及 SEO 页面生成 / Collector deployment, publishing and SEO generation |
| `docs/` | 开发与部署文档 / Documentation |

比赛数据主要来自 [BSD 足球 v2 接口](https://sports.bzzoiro.com/docs/football/events/)，离线赛程可参考 [OpenFootball](https://github.com/openfootball/football.json)。原始比赛资料与 SQLite 保存在采集端，公开仓库携带计算后的展示快照。

## 开发与复核 / Development

```sh
npm test
npm install --no-save --package-lock=false jsdom@26
npm run test:ui
```

完整数据复算需准备相应的原始比赛样本。更多命令和数据口径见以下文档。

- [前端与展示快照 / Frontend](docs/frontend.md)
- [比赛接口与评分算法 / Match API and rating](docs/matches-api.md)
- [部署与运维 / Deployment and operations](docs/deployment.md)
- [贡献指南 / Contributing](CONTRIBUTING.md)
