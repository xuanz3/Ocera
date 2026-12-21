# 托管、升级与恢复

## 单机部署

使用 Node.js 24 或更新版本，执行 `npm ci` 与 `npm run build`。下载已构建的网页发行包可以跳过这两步。运行 `node serve.mjs --hub` 后访问 [本机网页](http://127.0.0.1:4178/)。仅运行 `node serve.mjs` 时使用本机编辑模式。设置 `OCERA_DB` 也会开启账号功能。

本机账号库默认为 macOS 的 `~/Library/Application Support/Ocera/hub.sqlite`、Windows 的本地应用数据目录或 Linux 的 XDG 数据目录下的 `Ocera/hub.sqlite`。浏览器稿件和账号库分开保存。升级之前先确认站点地址、浏览器用户配置、数据库文件和备份均正确。

## 在自己的服务器上使用

部署示例面向一台 Linux 服务器和一个服务实例。需要已有域名、可写的持久磁盘及同机 HTTPS 反向代理。仓库不代管任何账号。应用始终监听回环地址，外部流量由代理接收。

1. 将构建完成的应用放入 `/opt/ocera`。创建无登录权限的 `ocera` 系统用户和同名组。将运行目录设为只读，另建 `/etc/ocera` 和 `/var/lib/ocera`。后者由服务用户独占。
2. 复制 [运行配置样例](../deploy/runtime.env.example) 到 `/etc/ocera/runtime.env`。配置完整的 HTTPS 源，末尾不加斜线。用密码管理器生成独立随机邀请码，至少 16 位。此文件仅由系统管理员读取。更换邀请码只影响新注册。
3. 对于新库，执行 `node server/maintenance.mjs keygen /etc/ocera/storage.key`。将文件所有者设为服务用户，权限设为 0600，并单独离线保管一份。密钥文件一旦丢失，加密副本无法恢复。已有库按下一节操作。
4. 安装 [服务单元](../deploy/ocera.service) 并核对 Node 的绝对路径。用 [Caddy 示例](../deploy/Caddyfile) 配置实际域名，代理必须重写客户端地址头。配置文件不要放进 `dist` 或 Git。
5. 启动服务，用 `GET /healthz` 检查进程，`GET /readyz` 检查首页和数据库连接。监控磁盘可用空间、失败请求和备份时间。代理及诊断日志不要记录授权头、请求体或邀请码。

账号容量以项目原始 JSON 字节数计算，默认每个账号 64 MiB。单次请求上限 70 MiB。默认允许 200 个账号，每个账号最多有 500 条项目记录，包括撤回标记。上线前按磁盘和备份容量调整。服务端能解密账号资料与项目，设备名称、时间、编号及大小等元数据可见。服务端数据保护不覆盖浏览器存储或作者导出的文件。

## 快照、转换与恢复

下列命令均在应用目录执行，目标目录须存在。输出必须是新文件。常规备份可以在线执行。转换和恢复前先停止写入，保留原库和旧版应用。

```sh
export OCERA_KEY_FILE=/etc/ocera/storage.key
node server/maintenance.mjs backup /var/lib/ocera/hub.sqlite /backups/hourly.sqlite
node server/maintenance.mjs verify /backups/hourly.sqlite
node server/maintenance.mjs restore /backups/hourly.sqlite /var/lib/ocera/restored.sqlite
node server/maintenance.mjs verify /var/lib/ocera/restored.sqlite
```

- 明文库备份和校验时不设置 `OCERA_KEY_FILE`。转换明文库时设好密钥，运行 `node server/maintenance.mjs encrypt /backups/plain.sqlite /var/lib/ocera/sealed.sqlite`，核验输出后再切换 `OCERA_DB`。原始明文快照仍需单独保护。
- 恢复会清除快照中的设备会话及待确认的密钥轮换。快照内的主密钥摘要和项目状态会恢复到快照时间。开放访问前应重新核对撤回、注销和密钥变更记录，避免恢复已删除的数据。重新登录时先核对项目，保留各端未上传的新稿。
- 备份只包含已同步项目。私密作品和设备本地的手记不在其中。建议在宿主机上安排定时备份、异机保管、过期清理和定期恢复演练。
- 服务切换先核验新库，修改配置并启动，确认就绪、登录、读取和测试项目保存。需要回退时停止服务，恢复原版本和配套快照。切换后的新写入要先另行保留。

## 运行边界

本版本适合单机与邀请制小范围使用。未配置多实例协调、外部身份提供商或邮件找回。对外开放前请在目标环境验证网络、负载、备份恢复、保留期限和访问策略。
