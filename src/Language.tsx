import { Check } from 'lucide-react'
import { useState } from 'react'
import type { Surface } from './Studio'
import { local, flush } from './library'
import { languages, locale } from './i18n'
export function Language({ notify }: Surface) {
  const [lang, set] = useState(locale)
  const [lite, power] = useState(local.read('lite') === '1')
  const [dir, direction] = useState(local.read('text-direction', 'auto'))
  async function apply() {
    try {
      await flush()
      local.write('locale', lang)
      local.write('text-direction', dir)
      local.write('lite', lite ? '1' : '0')
      location.reload()
    } catch {
      notify('保存完成后再切换')
    }
  }
  return (
    <div className="sp-panel">
      <h2>界面语言</h2>
      <div className="sp-two">
        <section>
          {Object.entries(languages).map(([id, label]) => (
            <button
              className="sp-row"
              aria-pressed={lang === id}
              key={id}
              onClick={() => set(id as typeof locale)}
              lang={id}
            >
              {label}
              {lang === id && <Check size={16} />}
            </button>
          ))}
        </section>
        <section>
          <p className="hint">界面语言不会修改作品。扩展语言尚在测试，部分工具与错误信息仍显示简体中文。</p>
          <label>
            正文方向
            <select value={dir} onChange={(e) => direction(e.target.value)}>
              <option value="auto">自动</option>
              <option value="ltr">从左向右</option>
              <option value="rtl">从右向左</option>
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={lite} onChange={(e) => power(e.target.checked)} />
            轻量模式
          </label>
          <small>默认使用平面地图，减弱动效并关闭背景滤镜。</small>
          <button className="primary" onClick={() => void apply()}>
            应用并重新打开
          </button>
        </section>
      </div>
    </div>
  )
}
