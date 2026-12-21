# 维护指南

## 本地验证

使用 Node.js 24 或更新版本，从仓库根目录运行以下命令。首次安装需要 npm 注册表访问权限。浏览器用例需要本机 Chrome 和 Playwright WebKit。

```sh
npm ci
npm run check
npm run build
npx playwright install webkit
npm run test:access
```

调试写作台时使用独立的浏览器配置。在一个终端运行 `OCERA_DB=:memory: node serve.mjs --port 42718`。在另一个终端运行以下命令。服务退出时会丢弃临时账号。

```sh
export OCERA_URL=http://127.0.0.1:42718/
npm run test:layout -- chromium webkit
npm run test:studio
npm run test:space
```

## 按改动选择回归范围

| 改动 | 重点检查 |
| --- | --- |
| 输入和排版 | `test:studio`、`test:writing`、`test:repeat`，实机确认候选词、长按删除、选择和撤销 |
| 本机存储 | `test:browser`，验证重启、并发窗口、恢复旧项目和超额写入 |
| 同步和账号 | `test:server`、`test:access`、`test:space`，覆盖冲突、撤回、过期、重启和恢复 |
| 世界观 | `test:world`、`test:planet`、`test:adaptation`，关注章节边界、分支隔离和地图持久化 |
| 导航与多语言 | `test:layout`、`test:space`，复核 320 像素窄屏、键盘焦点和深浅主题 |

表中脚本用 `npm run` 执行。界面文案变更要同步检查 `src/locales` 中的四份译文。性能记录请附设备、刷新率、稿件规模和采样方法。

## 提交与发布

每个分支围绕一个问题。提交说明写明影响范围和行为变化。数据格式变更需要旧版样本、失败路径和回退步骤。提审时列出已运行的命令、未覆盖的设备和实际结果。

发布前对齐版本号，更新变更记录与运行时许可。从干净目录构建，核对网页离线清单、[平台包](native/README.md)及 SHA-256 校验值。只用示例项目截图，密钥和作者资料按[安全说明](SECURITY.md)处理。
