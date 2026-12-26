# Rate90 部署与运维

本指南以仓库根目录为命令执行位置。静态站可独立使用，持续更新由采集端生成并发布数据快照。

## 静态站

使用任意兼容的静态托管服务发布 `public/`。Vercel 项目关联自己的 GitHub 仓库，根目录选择仓库根目录，由 [vercel.json](../vercel.json) 指定输出目录、部署规则和缓存策略。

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

本地重建英文静态页面、站点地图和抓取规则。

```sh
python3 deploy/seo_pages.py
```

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
| `python3 -m unittest discover -s deploy -p 'test_publish_home.py'` | 发布器测试 |
| `npm run fetch:round` | 使用 BSD 密钥抓取测试轮次 |
| `npm run verify:round` | 使用对应轮次归档中的 `manifest.json` 和 `events/` 离线复算 |
| `npm run build:snapshot` | 基于固定样本和轮次归档重建静态快照 |
| `npm run collect -- --publish-only` | 从已有 SQLite 记录重新生成采集快照 |
| `npm run collect:season` | 扫描本赛季并按任务进度回填已完赛比赛 |

[项目主页](../README.md) · [比赛接口与评分算法](matches-api.md) · [前端与展示快照](frontend.md)
