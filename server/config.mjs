import { homedir } from 'node:os'
import { join, resolve, isAbsolute } from 'node:path'
import { readFileSync, statSync } from 'node:fs'

export const MiB = 1024 * 1024

export function numberOption(raw, fallback, max) {
  if (raw === undefined) return fallback
  if (!/^\d+$/.test(raw) || +raw < 1 || +raw > max) throw Error('服务配置中的整数超出范围')
  return +raw
}

export function readKey(path) {
  if (!path) return
  const info = statSync(path)
  if (!info.isFile() || info.size > 128 || (process.platform !== 'win32' && info.mode & 0o077))
    throw Error('密钥文件需为仅所有者可读的普通文件')
  const data = readFileSync(path, 'utf8').trim()
  if (!/^[a-f0-9]{64}$/i.test(data)) throw Error('密钥文件格式错误')
  return Buffer.from(data, 'hex')
}

export function settings(args = process.argv.slice(2), env = process.env) {
  const hasPort = args.includes('--port')
  const port = numberOption(hasPort ? (args[args.indexOf('--port') + 1] ?? '') : env.OCERA_PORT, 4178, 65535)
  const local = new URL('http://127.0.0.1:' + port)
  const remote = env.OCERA_PUBLIC_ORIGIN
  const site = remote ? new URL(remote) : local
  if (remote && (site.protocol !== 'https:' || site.origin !== remote))
    throw Error('外部入口必须是完整的 HTTPS 源，不含路径')
  const folder = join(
    env.LOCALAPPDATA ||
      env.XDG_DATA_HOME ||
      join(
        homedir(),
        ...(process.platform === 'darwin' ? ['Library', 'Application Support'] : ['.local', 'share']),
      ),
    'Ocera',
  )
  const file = env.OCERA_DB || join(folder, 'hub.sqlite')
  const hub = args.includes('--hub') || !!env.OCERA_DB
  if (
    remote &&
    (!hub ||
      !env.OCERA_DB ||
      !isAbsolute(file) ||
      !env.OCERA_KEY_FILE ||
      !env.OCERA_INVITE?.trim() ||
      env.OCERA_INVITE.length < 16)
  )
    throw Error('外部入口需要账号服务、持久数据库、密钥文件及至少 16 位邀请码')
  return {
    site,
    local,
    hub,
    port,
    launch: args.includes('--open'),
    database: file === ':memory:' ? file : resolve(file),
    options: {
      origin: site.origin,
      quota: numberOption(env.OCERA_QUOTA_MIB, 64, 4096) * MiB,
      maxAccounts: numberOption(env.OCERA_MAX_ACCOUNTS, 200, 100000),
      maxProjects: numberOption(env.OCERA_MAX_PROJECTS, 500, 5000),
      joinCode: env.OCERA_INVITE || '',
      creatorCode: env.OCERA_CREATOR_CODE?.trim() || '',
      encryptionKey: readKey(env.OCERA_KEY_FILE),
    },
  }
}
