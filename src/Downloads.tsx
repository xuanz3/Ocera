import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import {
  ArrowUpRight,
  ArrowUp,
  Check,
  ChevronDown,
  Download,
  Globe2,
  Moon,
  Sun,
  TabletSmartphone,
} from 'lucide-react'
import { faApple } from '@fortawesome/free-brands-svg-icons/faApple'
import { faWindows } from '@fortawesome/free-brands-svg-icons/faWindows'
import { faLinux } from '@fortawesome/free-brands-svg-icons/faLinux'
import { faAndroid } from '@fortawesome/free-brands-svg-icons/faAndroid'
import { t, translations } from './i18n'
import catalog from '../download/catalog.json'
import writing from '../docs/screenshots/writing.jpg'
import planet from '../docs/screenshots/planet.jpg'
import people from '../docs/screenshots/people.jpg'
import writingDark from '../docs/screenshots/writing-dark.jpg'
import planetDark from '../docs/screenshots/planet-dark.jpg'
import peopleDark from '../docs/screenshots/people-dark.jpg'
import './downloads.css'

const path = '/downloads/' + catalog.version + '/'
const platforms = {
  mac: {
    name: 'macOS',
    icon: faApple,
    details: 'macOS 13+ · Apple Silicon / Intel',
    note: '通用版 · 本机临时签名',
  },
  windows: { name: 'Windows', icon: faWindows, details: 'Windows · x64 / ARM64', note: '解压后运行对应的 EXE' },
  android: { name: 'Android', icon: faAndroid, details: 'Android 8.0+ · APK', note: '手机与平板 · 测试签名' },
  linux: { name: 'Linux', icon: faLinux, details: 'Linux · x64 / ARM64', note: '解压后选择对应架构' },
  ios: { name: 'iPhone / iPad', icon: null, details: 'Safari · Web App', note: '通过 Safari 添加到主屏幕' },
}
type Platform = keyof typeof platforms
type FileKey = keyof typeof catalog.files
const files = Object.keys(catalog.files) as FileKey[]
const url = (key: FileKey) => path + catalog.files[key].name
function detect(): Platform | undefined {
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
    return 'ios'
  if (/android/i.test(ua)) return 'android'
  if (/Win(dows|32|64)/i.test(ua)) return 'windows'
  if (/Macintosh|Mac OS X/i.test(ua)) return 'mac'
  if (/Linux/i.test(ua) && !/CrOS/i.test(ua)) return 'linux'
}
const device = detect()
const darkPreviews = [writingDark, planetDark, peopleDark]
const previews = [
  ['写作台', writing, '在章节之间切换，边写边查阅人物与伏笔。'],
  ['世界地图', planet, '从大陆放大到街区，标记故事发生的地方。'],
  ['角色档案', people, '回看角色的目标、经历和对应原文。'],
]
const questions = [
  [
    '安装后，原来的稿件在哪里？',
    '网页版书架保存在原浏览器和原网址下。普通项目可导出后再导入，私密项目请使用设备直连迁移。',
  ],
  [
    '应用和网页版可以同步吗？',
    '当前独立应用提供本机写作。跨设备自动同步请在各台设备上打开同一网页版，登录并开启同步。',
  ],
  [
    '如何在 iPhone 或 iPad 上安装？',
    '用 Safari 打开网页版，轻点分享，选择“添加到主屏幕”。目前没有可直接安装的 iOS 签名包。',
  ],
  [
    '为什么系统提示无法验证开发者？',
    'macOS 版尚未公证，Windows 版未签名，Android 使用测试签名。若设备限制安装，请使用网页版。',
  ],
  ['如何核对下载文件？', '下载 SHA-256 清单，将安装包的校验值与清单中同名文件进行比对。若不一致，请勿运行。'],
]
function symbol(key: Platform) {
  const icon = platforms[key].icon
  if (!icon) return <TabletSmartphone size={29} strokeWidth={1.7} />
  const [width, height, , , d] = icon.icon
  return (
    <svg aria-hidden="true" width="29" height="29" viewBox={'0 0 ' + width + ' ' + height} fill="currentColor">
      <path d={String(d)} />
    </svg>
  )
}
function preferredDark() {
  try {
    const choice = localStorage.getItem('ocera:download-theme')
    if (choice) return choice === 'dark'
    return JSON.parse(localStorage.getItem('ocera:style') || '{}').dark ?? true
  } catch {
    return true
  }
}
function useAvailability() {
  const [available, set] = useState<Set<FileKey>>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const again = () => retry((n) => n + 1)
    window.addEventListener('online', again)
    set(undefined)
    void Promise.all(
      files.map(async (key) => {
        try {
          const result = await fetch(url(key), {
            method: 'HEAD',
            cache: 'no-store',
            redirect: 'error',
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
          })
          // Some CDNs omit Content-Length on HEAD. The release build verifies the bytes before upload.
          const length = result.headers.get('content-length')
          const type = result.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
          if (
            result.status === 200 &&
            type &&
            [
              'application/zip',
              'application/x-zip-compressed',
              'application/vnd.android.package-archive',
              'application/octet-stream',
            ].includes(type) &&
            (length === null || Number(length) === catalog.files[key].bytes)
          )
            return key
        } catch {
          /* An unpublished asset must never lead to a broken download. */
        }
      }),
    ).then((values) => {
      if (!controller.signal.aborted) set(new Set(values.filter((k) => k !== undefined)))
    })
    return () => {
      controller.abort()
      window.removeEventListener('online', again)
    }
  }, [attempt])
  return { available, retry: () => retry((n) => n + 1) }
}
function Downloads() {
  const { available, retry } = useAvailability()
  const [current, select] = useState(0)
  const [dark, theme] = useState<boolean>(preferredDark)
  useEffect(() => {
    document.title = t('下载 Ocera')
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#09191b' : '#f4f8f7')
  }, [dark])
  useEffect(() => {
    openHelp()
    window.addEventListener('hashchange', openHelp)
    return () => window.removeEventListener('hashchange', openHelp)
  }, [])
  const auto = device && device !== 'ios' && available?.has(device) ? device : undefined
  const logo = (
    <img src={'/brand/header-' + (dark ? 'dark' : 'light') + '-3x.png'} width="119" height="34" alt="Ocera" />
  )
  return (
    <>
      <header className="site-bar">
        <div className="wrap">
          <a href="#top">{logo}</a>
          <nav>
            <a href="#platforms">平台下载</a>
            <a href="#preview">功能预览</a>
            <a href="#support">安装帮助</a>
          </nav>
          <div className="right">
            <button
              className="theme"
              aria-label={dark ? '浅色模式' : '深色模式'}
              onClick={() => {
                theme(!dark)
                try {
                  localStorage.setItem('ocera:download-theme', dark ? 'light' : 'dark')
                } catch {
                  /* Session only. */
                }
              }}
            >
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <a className="btn line" href="/#/write">
              打开网页版
              <ArrowUpRight size={16} />
            </a>
          </div>
        </div>
      </header>
      <main id="top">
        <section className="hero">
          <div className="wrap hero-layout">
            <div className="hero-copy">
              <h1>
                写下故事，
                <br />
                <em>构筑世界。</em>
              </h1>
              <p>用 Ocera 写小说、绘制地图、梳理人物关系。离线也能专心写作。</p>
              <div className="ctas">
                {auto ? (
                  <a className="btn solid" href={url(auto)} download={catalog.files[auto].name}>
                    <Download size={19} />
                    {t('下载')} {platforms[auto].name} {t('测试版')}
                  </a>
                ) : device === 'ios' ? (
                  <a className="btn solid" href="#ios" onClick={openHelp}>
                    <TabletSmartphone size={19} />
                    安装网页版
                  </a>
                ) : (
                  <a className="btn solid" href="#platforms">
                    <Download size={19} />
                    下载 Ocera
                  </a>
                )}
                {auto || device === 'ios' ? (
                  <a className="btn line" href="#platforms">
                    其他平台
                    <ChevronDown size={16} />
                  </a>
                ) : (
                  <a className="btn line" href="#preview">
                    功能预览
                    <ChevronDown size={16} />
                  </a>
                )}
              </div>
            </div>
            <div className="icon-stage" aria-hidden="true">
              <div className="app-tile">
                <img src="/mark.svg" width="320" height="320" alt="" />
              </div>
            </div>
          </div>
        </section>
        <section id="platforms" className="wrap platforms">
          <div className="distribution">
            <h2>选择你的设备</h2>
            <span>
              Ocera {catalog.version} · {t('测试版')}
            </span>
          </div>
          <div className="platform-list">
            {(Object.keys(platforms) as Platform[]).map((key) => {
              const item = platforms[key]
              return (
                <article key={key} data-platform={key} className={key === device ? 'current' : ''}>
                  <div className="os">
                    {symbol(key)}
                    {device === key && (
                      <small>
                        <Check size={12} />
                        当前设备
                      </small>
                    )}
                  </div>
                  <h3>{item.name}</h3>
                  <p>
                    {item.icon ? (
                      item.details
                    ) : (
                      <>
                        <Globe2 size={13} /> Safari · Web App
                      </>
                    )}
                  </p>
                  <p>{t(item.note)}</p>
                  {key === 'ios' ? (
                    <a className="btn line" href="#ios" onClick={openHelp}>
                      安装说明
                      <ArrowUpRight size={15} />
                    </a>
                  ) : available?.has(key) ? (
                    <a className="btn line" download={catalog.files[key].name} href={url(key)}>
                      <Download size={15} />
                      {key === 'android' ? 'APK' : 'ZIP'} · {(catalog.files[key].bytes / 1048576).toFixed(1)}{' '}
                      MiB
                    </a>
                  ) : (
                    <button className="btn line" disabled={!available} onClick={retry}>
                      {available ? '暂不可用，重试' : '正在检查…'}
                    </button>
                  )}
                </article>
              )
            })}
          </div>
          <div className="resources">
            {available?.size ? (
              <>
                <a href={path + 'SHA256SUMS.txt'} download>
                  <Download size={14} />
                  SHA-256
                </a>
                <a href={path + 'NOTICE.txt'} download>
                  第三方许可
                </a>
              </>
            ) : null}
          </div>
        </section>
        <section className="wrap preview" id="preview">
          <div>
            <h2>在故事和设定之间切换</h2>
            <p aria-live="polite">{t(previews[current][2])}</p>
          </div>
          <div className="preview-switch" role="group" aria-label="功能预览">
            {previews.map(([label], i) => (
              <button key={label} aria-pressed={i === current} onClick={() => select(i)}>
                {t(label)}
              </button>
            ))}
          </div>
          <div className="screen">
            <img
              key={current}
              loading="lazy"
              width="1440"
              height="900"
              src={dark ? darkPreviews[current] : previews[current][1]}
              alt={t(previews[current][0])}
            />
          </div>
        </section>
        <section id="support" className="wrap help">
          <h2>安装帮助</h2>
          <div>
            {questions.map(([q, a], i) => (
              <details id={i === 2 ? 'ios' : undefined} key={q}>
                <summary>
                  {t(q)}
                  <ChevronDown size={18} />
                </summary>
                <p>{t(a)}</p>
                {i === 2 && (
                  <a className="text-link" href="/#/write">
                    打开网页版 <ArrowUpRight size={14} />
                  </a>
                )}
              </details>
            ))}
            {available?.has('ios') && available.has('simulator') && (
              <details>
                <summary>
                  iOS 开发测试包
                  <ChevronDown size={18} />
                </summary>
                <p>仅供开发测试。设备包需自行签名，模拟器包适用于 Apple 芯片 Mac。</p>
                <div className="dev-links">
                  <a href={url('simulator')} download>
                    模拟器包
                  </a>
                  <a href={url('ios')} download>
                    未签名设备包
                  </a>
                </div>
              </details>
            )}
          </div>
        </section>
      </main>
      <footer className="wrap">
        <a href="#top">{logo}</a>
        <a href="/#/account/cloud">
          账号与同步 <ArrowUpRight size={15} />
        </a>
        <a href="#top" aria-label="返回顶部">
          <ArrowUp size={18} />
        </a>
      </footer>
    </>
  )
}
function openHelp() {
  if (location.hash === '#ios') {
    const detail = document.querySelector<HTMLDetailsElement>('#ios')
    if (detail) {
      detail.open = true
      detail.scrollIntoView({ block: 'start' })
    }
  }
}
document.documentElement.dataset.theme = preferredDark() ? 'dark' : 'light'
void translations()
  .catch(() => {})
  .then(() => createRoot(document.getElementById('root')!).render(<Downloads />))
