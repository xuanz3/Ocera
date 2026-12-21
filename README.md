<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/brand/header-dark-3x.png">
  <img src="public/brand/header-light-3x.png" width="182" alt="Ocera">
</picture>

# 小说写作与世界观创作

写到第四章时，主角已经知道寄信人是谁了吗？在 Ocera 里，可以从当前段落回看角色经历、伏笔和出处，再回到原句续写。同一世界可以承载多部作品，也可以从某一章分出另一条故事线。

[下载发行包](https://github.com/xuanz3/Ocera/releases/latest) · [Cloudflare 部署](docs/cloudflare.md) · [部署与恢复](docs/operations.md) · [账号与同步](docs/sync.md) · [平台构建](native/README.md)

![《雾港来信》的写作台，左侧为章节目录，右侧显示本章相关人物、地点和伏笔](docs/screenshots/writing.jpg)

## 通过 GitHub 部署

在 Cloudflare Workers 连接本仓库的 `cloudflare` 分支。项目名称填 `ocera`，构建命令填 `npm run build`，部署命令填 `npx wrangler deploy`。首次部署后请按[配置说明](docs/cloudflare.md)添加两个运行时密钥。网页入口为 `/`，下载中心为 `/download/`，账号服务检查地址为 `/readyz`。

## 从示例作品开始

1. 打开「写作」，在左侧切换章节。点击右侧资料查看人物和地点，选中原文可以记录剧情变化。日后修改原句，已经确认的设定会保留，并提示复核出处。
2. 切到「世界观 → 时间线」，按故事时间或章节顺序回看变化。在角色档案中检查人物关系、目标和知情范围。
3. 打开「世界地图」，从星球逐步放大到街区和建筑。用「绘制」勾勒陆地、添加地点，点「保存绘制」保留修改。
4. 要尝试不同的结局，从章节列表打开「故事分支」，选定分叉章节。点左上角的 Ocera 回到书架。

| 世界地图 | 角色档案 |
| --- | --- |
| ![从整颗星球定位到雾港码头](docs/screenshots/planet.jpg) | ![按章节核对角色设定和出处](docs/screenshots/people.jpg) |

写作台支持双栏对照、跨章查找与替换预览、版本对比和局部恢复。字体、行距、正文宽度、段落聚焦和动效强度可单独调整。界面提供简体中文、繁体中文、英语、日语和韩语。

## 运行网页版

需要 Node.js 24 或更新版本。从发行页下载 `Ocera-0.9.0-Web.zip`，解压并在包含 `serve.mjs` 的目录中运行以下命令。

```sh
node serve.mjs --hub --open
```

默认入口为 [http://127.0.0.1:4178/](http://127.0.0.1:4178/)。服务只监听本机。无需账号即可写作。只用本机编辑时可在未设置 `OCERA_DB` 的环境中省略 `--hub`。首次加载并完成离线缓存后，可在支持的浏览器中安装网页应用。

从源码构建时，先执行以下命令。

```sh
npm ci
npm run build
npm start
```

开发界面可用 `npm run dev`。该入口独立于账号服务。运行 `npm run check` 检查格式、类型和自动化测试。浏览器回归步骤见[维护指南](CONTRIBUTING.md)。

## 稿件存在哪里

**请固定使用同一浏览器、用户配置和地址。** 浏览器将本机书架保存在 IndexedDB 中。改变端口、主机名或浏览器配置会打开不同的书架。遇到空书架时请先检查原入口，保留网站数据。

| 场景 | 做法 |
| --- | --- |
| 日常备份 | 在「导入与备份」导出普通项目的 `.ocera` 文件。导入时会建立副本。 |
| 跨设备续写 | 两台设备访问同一台[已部署的服务](docs/operations.md)。在「账号与同步」保存登录密钥，核对项目范围后开启自动同步。 |
| 本地私密项目 | 使用「设备直连迁移」。核对目标设备上的章节与素材后，由作者决定是否删除旧设备原稿。 |
| 两端同时改稿 | 版本冲突时保留本机私密副本，便于逐章对照。账号服务可以读取已同步内容。 |
| 设备本地记录 | 模拟、手记和灵感箱保留在当前资料库。需要长期保留的内容可先整理到设定集。 |

独立应用包提供本机编辑，账号服务随网页发行包提供。桌面与移动端的签名状态、安装限制见发行说明。升级或迁移前请核对备份，并阅读[安全与隐私](SECURITY.md)。

## 工程目录

| 位置 | 职责 |
| --- | --- |
| [src](src) | React 写作台、ProseMirror 编辑器、世界模型、本机存储与工作线程 |
| [server](server) | SQLite 账号库、设备会话、项目版本、存储加密与恢复工具 |
| [deploy](deploy) | 单实例部署配置、HTTPS 代理与系统服务 |
| [native](native) | Apple、Android、Windows 和 Linux 的应用入口与构建脚本 |
| [tests](tests) | 数据格式、输入行为、同步冲突、布局和浏览器回归测试 |

本仓库为私有项目。Ocera 源码、品牌及示例素材保留相关权利。第三方运行时组件按各自的[许可声明](NOTICE.txt)分发。
