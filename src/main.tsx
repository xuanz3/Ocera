import { createRoot } from 'react-dom/client'
import { translations } from './i18n'
import { init, local } from './library'
import { App } from './App'
import './style.css'
import './atelier.css'

const root = createRoot(document.getElementById('root')!)
if (location.search === '?desktop=1') {
  const pulse = () => void fetch('/desktop-alive', { cache: 'no-store' }).catch(() => {})
  pulse()
  window.setInterval(pulse, 60000)
}
if (new URLSearchParams(location.search).has('native') || location.hostname === 'appassets.androidplatform.net')
  document.documentElement.dataset.native = 'true'
Promise.all([
  init(),
  translations().catch(() => {
    document.documentElement.lang = 'zh-CN'
  }),
])
  .then(() => {
    root.render(<App />)
    if (local.read('cloud-on') === '1') void import('./cloud').then((m) => m.startSync())
    if (import.meta.env.PROD && 'serviceWorker' in navigator && !document.documentElement.dataset.native) {
      navigator.serviceWorker
        .register('/sw.js')
        .catch(() => (document.documentElement.dataset.offline = 'unavailable'))
    }
  })
  .catch(() => {
    root.render(
      <main style={{ padding: '12vw', fontFamily: 'system-ui' }}>
        <h1>Ocera</h1>
        <p>无法打开本机资料库。请检查浏览器存储权限和剩余空间，并关闭其他旧版窗口。请保留现有网站数据。</p>
        <button className="primary" onClick={() => location.reload()}>
          重新打开
        </button>
      </main>,
    )
  })
import './motion.css'
import './studio.css'
