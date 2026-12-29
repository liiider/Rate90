# Rate90

作者 [liiider](https://github.com/liiider) · [原始仓库](https://github.com/liiider/Rate90) · [MIT](LICENSE)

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

将 `public/` 发布到静态托管服务即可。仓库已提供 [Vercel 配置](vercel.json)。离线版本也可通过以下命令打包，解压后打开 `index.html`。

Deploy the `public/` directory to any compatible static host, or package it for offline use:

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

## 代码许可 / License

Rate90 的原创代码采用 [MIT 许可证](LICENSE)。独立文档、品牌标识、比赛数据与分析快照、队徽（`public/ui/crests/`）和赛事标识（`public/ui/leagues/`）不在代码授权范围内。第三方内容遵循各自的条款，[Morphicons](public/ui/vendor/morphicons-dom.js) 保留原作者的 MIT 声明。

The [MIT License](LICENSE) covers Rate90’s original code. It excludes standalone documents, branding, match data, analysis snapshots, team crests and league logos. Third-party materials retain their own terms.
