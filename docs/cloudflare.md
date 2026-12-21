# Ocera 网页版部署

## 从 GitHub 发布

1. 在 [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) 点击 Create application，选择 GitHub。只需授权访问 Ocera 私有仓库。
2. 选择仓库，按下表填写 Workers 项目配置并点 Save and Deploy。网站和安装包将公开。初次部署尚未配置密钥时，账号接口返回 503，直到下一步完成。
3. 打开 Worker 的 Settings → Variables and Secrets → Add。类型选择 Secret，在同一份变更中分别填写下方两项，最后点 Deploy。构建环境中的变量仅在构建时可用。

| 项目 | 值 |
| --- | --- |
| Worker 名称 | `ocera` |
| Production branch | `cloudflare` |
| Root directory | 仓库根目录，保留默认值 |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| 非生产分支预览 | 建议关闭 |

| 运行时 Secret | 内容 |
| --- | --- |
| `OCERA_CREATOR_CODE` | 供受邀作者注册和兑换的邀请福利码 |
| `OCERA_STORAGE_KEY` | 32 字节随机数的 64 位十六进制字符串。更新时必须继续使用原值 |

若已有部署目录，直接从本机的 `.ocera-secrets.json` 复制同名值，不带引号。密钥只保存在本机安全位置及 Worker 的 Secret 中。不要写入源码、构建命令或公开页面。

仓库的 `download/packages` 已包含与 `download/catalog.json` 一一对应的发布文件。构建时自动校验哈希值和大小，全程无需 GitHub 下载令牌。连接后，推送至生产分支会触发自动部署。可在 Worker 的 Settings → Build 管理触发条件。详见 [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/)、[构建配置](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) 与 [运行时密钥](https://developers.cloudflare.com/workers/configuration/secrets/)。

## 通过本机部署包发布

1. 在访达打开 Ocera-Cloudflare-0.9.1 文件夹。确认 Cloudflare 账号中没有其他用途的同名 Worker。首次部署若需要改名，用纯文本编辑器修改 wrangler.jsonc 第一项 name。默认名为 ocera。
2. 双击「部署 Ocera.command」。浏览器打开 Cloudflare 后，登录自己的账号，允许 Wrangler 部署。若首次使用 Workers 提示设置 workers.dev 子域名，按提示选择一次即可。
3. 回到终端，核对账号和站点，输入 y 并回车。若有多个账号，按提示选择。等待出现 https://ocera.你的子域.workers.dev 形式的地址。使用该地址登录、同步，分享地址末尾加 /download/ 的链接供下载。

脚本需要 Node.js 24 或更新版本、网络及 Cloudflare 账号。它会先核对六份安装文件与静态网页清单。发布时由 [Wrangler](https://developers.cloudflare.com/workers/wrangler/commands/workers/#deploy) 将网页、账号服务和两个 Secret 一并配置。首次部署会自动创建 SQLite Durable Object。无需另建 Pages、D1、R2 或数据库表。详见 [Workers 静态资源](https://developers.cloudflare.com/workers/static-assets/) 和 [登录授权](https://developers.cloudflare.com/workers/wrangler/commands/general/#login)。

**私下保管部署目录中的 .ocera-secrets.json。** 按 Command + Shift + . 可在访达显示隐藏文件。请备份到密码管理器等安全位置，勿分享整个目录或上传到 GitHub，勿移入 dist。OCERA_STORAGE_KEY 用于读取已保存的资料，更换或遗失可能导致账号和作品无法读取。OCERA_CREATOR_CODE 是可以单独更换的邀请福利码。程序不会自动迁移这台 Mac 的账号或稿件。

## 验收

| 在站点地址后添加 | 预期结果 |
| --- | --- |
| /readyz | 显示 {"ok":true}，表示账号存储可用 |
| /#/account/cloud | 创建账号并妥善保存只显示一次的登录密钥，检查创始作者徽章和 128 MiB 配额 |
| /download/ | 测试当前设备的下载按钮，核对 SHA-256 清单 |
| / | 进入写作台。在另一台设备使用同一网址和登录密钥，开启同步后用测试作品验证 |

网页版为 0.9.1，公开下载的是 0.9.0 本机测试版。macOS 版尚未公证，Windows 版未签名，Android APK 使用测试签名。iPhone 和 iPad 请在 Safari 打开网页版并选择「分享 → 添加到主屏幕」。iOS 开发包仅供测试。普通项目可从原网站导出后，在新网址导入。私密项目仅支持设备直连迁移。自动同步适用于同一站点的网页版，需作者开启。服务器可读取同步的作品，建议保留本地备份。

## 邀请和容量

默认仅凭邀请注册，受邀作者自动领取徽章和双倍个人配额。若要开放普通注册，把 wrangler.jsonc 的 OCERA_REQUIRE_INVITE 从字符串 "true" 改成 "false" 后重新部署。普通账号有 64 MiB，在「账号与同步 → 兑换邀请码」也可升级为 128 MiB。同一账号不能叠加，改码不会收回已领取的权益。邀请码供多位作者注册，不能作为登录密钥。

此配置面向小范围测试，最多 100 个账号，每个同步项目最多 6 MiB，全站项目合计上限 512 MiB。个人配额是使用上限，所有账号共享站点余量。静态安装包不计入同步空间。接近限制时请在 Cloudflare 控制台检查实际用量和错误。免费方案仍有请求数、计算时间和存储限制，详见 [Workers 限制](https://developers.cloudflare.com/workers/platform/limits/) 与 [Durable Objects 用量](https://developers.cloudflare.com/durable-objects/platform/pricing/)。

## 维护

- 同一版本重新部署时再次双击启动脚本。保持同一账号、Worker 名、域名和存储密钥。换版本时请把原 .ocera-secrets.json 安全复制到新部署目录，保留仅所有者可读写的权限。
- 只在本机检查时，在部署目录的终端执行 `./部署\ Ocera.command --check`。此选项不发布，也不登录。
- 只有 dist 内的资源会公开。单独将 dist 拖进 Pages 只能提供静态页面，账号与同步需要运行 Worker。
- 若要从源码重新打包，请在 Ocera 源码目录运行 `npm ci`。仓库已包含六个原生包，如需替换来源可设置 OCERA_RELEASE_DIR。随后运行 `npm run build`、`npm run bundle:cloudflare -- ../新的部署目录`。打包工具拒绝覆盖已有目录，也不会复制生产密钥。已有站点使用原密钥文件。全新站点才可新建该 JSON 文件，包含 OCERA_STORAGE_KEY（32 字节随机数的 64 位十六进制字符串）及 OCERA_CREATOR_CODE（8 至 128 字符），并设权限 600。
