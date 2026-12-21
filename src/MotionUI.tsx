import { t as uiText } from './i18n'
import {
  useState,
  useEffect,
  useRef,
  useLayoutEffect,
  type ReactNode,
  type RefObject,
  type PointerEvent,
} from 'react'
import {
  Activity,
  AlignCenter,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  CircleCheck,
  Keyboard,
  Lightbulb,
  LockKeyhole,
  PenLine,
  PanelsTopLeft,
  Redo2,
  Settings2,
  ShieldAlert,
  Undo2,
  Waves,
} from 'lucide-react'
import type { EditorAPI } from './Manuscript'
import {
  curves,
  defaultMotion,
  feedback,
  setMotion,
  spring,
  strength,
  subscribeMotion,
  systemReduce,
  useMotion,
  type Motion,
} from './motion'
import { Dialog } from './ui'
import { usePending } from './draft'
export function Drawer({
  shown,
  side,
  close,
  children,
}: {
  shown: boolean
  side: 'left' | 'right'
  close: () => void
  children: ReactNode
}) {
  const [kept, keep] = useState(shown)
  const ref = useRef<HTMLElement>(null)
  const first = useRef(true)
  const initial = useRef(shown ? 1 : 0)
  const offset = useRef<ReturnType<typeof spring> | null>(null)
  const touch = useRef<{
    x: number
    y: number
    start: number
    last: number
    time: number
    v: number
    tracking: boolean
  } | null>(null)
  if (!offset.current)
    offset.current = spring(
      (x) => {
        const el = ref.current
        if (!el) return
        const level = strength(),
          gap = (1 - x) * (side === 'left' ? -1 : 1)
        el.style.transform =
          Math.abs(gap) < 0.0001
            ? ''
            : 'translate3d(' + gap * (innerWidth < 1030 ? 100 : 35 + level * 65) + '%,0,0)'
        el.style.opacity = x === 1 ? '' : String(Math.max(0, Math.min(1, x * 1.8)))
      },
      initial.current,
      24,
      0.89,
    )
  useLayoutEffect(() => {
    const slide = offset.current!
    if (first.current) {
      first.current = false
      return
    }
    if (shown) {
      keep(true)
      if (!slide.active) slide.jump(slide.position)
      slide.to(1)
      if (ref.current) flowChildren(ref.current, '.chapter-row,.context-scroll>section', 1)
    } else {
      slide.to(0, () => keep(false))
    }
  }, [shown])
  useEffect(() => {
    const off = subscribeMotion(() => {
      if (!strength()) {
        offset.current?.jump(shown ? 1 : 0)
        keep(shown)
      }
    })
    return off
  }, [shown])
  useLayoutEffect(() => () => offset.current?.stop(), [])
  function start(e: PointerEvent<HTMLElement>) {
    if (!shown || e.pointerType !== 'touch' || innerWidth >= 1030 || !e.isPrimary) return
    touch.current = {
      x: e.clientX,
      y: e.clientY,
      last: e.clientX,
      start: offset.current!.position,
      v: 0,
      time: e.timeStamp,
      tracking: false,
    }
  }
  function move(e: PointerEvent<HTMLElement>) {
    const t = touch.current,
      el = ref.current
    if (!t || !el) return
    const dx = e.clientX - t.x,
      dy = e.clientY - t.y
    if (!t.tracking) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 4) {
        touch.current = null
        return
      }
      if (Math.abs(dx) < 9) return
      t.tracking = true
      el.setPointerCapture(e.pointerId)
    }
    const sign = side === 'left' ? 1 : -1
    const x = t.start + (sign * dx) / el.offsetWidth
    t.v = ((e.clientX - t.last) * sign * 1000) / (Math.max(8, e.timeStamp - t.time) * el.offsetWidth)
    t.last = e.clientX
    t.time = e.timeStamp
    offset.current?.jump(Math.max(0, x < 1 ? x : 1 + Math.min(0.035, (x - 1) * 0.1)))
  }
  function end(e: PointerEvent<HTMLElement>) {
    const t = touch.current
    touch.current = null
    if (!t?.tracking) return
    const slide = offset.current!
    if (e.type !== 'pointercancel' && (slide.position < 0.68 || t.v < -1.4)) {
      close()
    } else slide.to(1, undefined, Math.min(2, Math.max(-2, t.v)))
  }
  return shown || kept ? (
    <aside
      aria-hidden={!shown}
      inert={!shown}
      ref={ref}
      className={side + '-pane motion-pane' + (!shown ? ' leaving' : '')}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {children}
    </aside>
  ) : null
}

const active = new WeakMap<Element, Animation>()
function animate(el: Element, frames: Keyframe[], duration: number, delay = 0) {
  active.get(el)?.cancel()
  if (!strength() || !el.animate) return
  active.set(el, el.animate(frames, { duration, delay, fill: 'backwards', easing: curves.ease }))
}
function flowChildren(parent: Element, selector: string, dir = 1) {
  const l = strength()
  if (!l) return
  for (const [i, el] of [...parent.querySelectorAll(selector)].slice(0, 10).entries()) {
    animate(
      el,
      [
        { opacity: 0.5, transform: 'translateY(' + dir * l * 6 + 'px)' },
        { opacity: 1, transform: 'none' },
      ],
      160 + 70 * l,
      i * 13 * l,
    )
  }
}
export function useTransitions(mode: string, chapter?: string) {
  const last = useRef({ mode, chapter })
  useLayoutEffect(() => {
    const visible = document.querySelector('.desk,.oa-root')
    if (!visible) return
    if (last.current.mode !== mode) {
      flowChildren(
        visible,
        '.oa-header,.oa-tabs,.oa-tools,.oa-card,.oa-entry,.oa-map,.page,.context-scroll>section',
      )
    } else if (last.current.chapter !== chapter && mode === 'write') {
      flowChildren(visible, '.chapter-label,.page-title,.context-scroll>section')
    }
    last.current = { mode, chapter }
  }, [mode, chapter])
  useEffect(() => {
    const click = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element)) return
      const button = target.closest<HTMLButtonElement>('button')
      if (button && !button.disabled && button.closest('.toolbar,.punctuation,dialog,.right-foot,.utilities'))
        feedback()
    }
    document.addEventListener('click', click, true)
    return () => document.removeEventListener('click', click, true)
  }, [])
}

// A single indicator moves between destinations; an interrupted spring keeps its velocity.
export function RailIndicator({ selected }: { selected: string }) {
  const bar = useRef<HTMLElement>(null)
  const base = useRef(1)
  const x = useRef(0),
    w = useRef(1),
    ready = useRef(false)
  function apply() {
    if (bar.current)
      bar.current.style.transform =
        'translate3d(' + x.current + 'px,0,0) scaleX(' + w.current / base.current + ')'
  }
  const [left] = useState(() =>
    spring(
      (n) => {
        x.current = n
        apply()
      },
      0,
      29,
      0.87,
    ),
  )
  const [width] = useState(() =>
    spring(
      (n) => {
        w.current = n
        apply()
      },
      1,
      31,
      0.9,
    ),
  )
  useLayoutEffect(() => {
    const parent = bar.current!.parentElement!
    const measure = (instant = false) => {
      const current = parent.querySelector<HTMLElement>('.chosen,.current')
      if (!current?.offsetWidth) return
      if (!ready.current || instant) {
        if (parent.matches('.top nav')) {
          base.current = Math.max(1, current.offsetWidth)
          bar.current?.style.setProperty('--segment-base', base.current + 'px')
          apply()
        }
        left.jump(current.offsetLeft)
        width.jump(current.offsetWidth)
        ready.current = true
      } else {
        left.to(current.offsetLeft)
        width.to(current.offsetWidth)
      }
    }
    measure()
    const resize = () => measure(true)
    // Re-measure on rail width and locale changes, even without a window resize.
    // Ignore the initial observer callback so switching tabs keeps its spring.
    const buttons = Array.from(parent.querySelectorAll('button'))
    const dimensions = () => [parent.offsetWidth, ...buttons.map((button) => button.offsetWidth)].join(',')
    let previous = dimensions()
    const observer = new ResizeObserver(() => {
      const next = dimensions()
      if (next === previous) return
      previous = next
      resize()
    })
    observer.observe(parent)
    buttons.forEach((button) => observer.observe(button))
    window.addEventListener('resize', resize)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', resize)
    }
  }, [selected, left, width])
  useLayoutEffect(
    () => () => {
      left.stop()
      width.stop()
    },
    [left, width],
  )
  return <i className="active-rail" aria-hidden ref={bar} />
}

export function useViewport() {
  useLayoutEffect(() => {
    const root = document.documentElement,
      v = window.visualViewport
    let frame = 0
    function apply() {
      frame = 0
      if (!v || Math.abs(v.scale - 1) > 0.05 || !matchMedia('(pointer: coarse), (max-width:1029px)').matches) {
        root.style.removeProperty('--visible-height')
        root.style.removeProperty('--visible-top')
        delete root.dataset.keyboard
        delete root.dataset.short
        return
      }
      const height = Math.round(v.height)
      root.style.setProperty('--visible-height', height + 'px')
      root.style.setProperty('--visible-top', Math.round(v.offsetTop) + 'px')
      root.dataset.keyboard = innerHeight - height > 115 ? 'true' : 'false'
      root.dataset.short = height < 245 ? 'true' : 'false'
    }
    function refresh() {
      if (!frame) frame = requestAnimationFrame(apply)
    }
    apply()
    window.addEventListener('resize', refresh)
    window.addEventListener('orientationchange', refresh)
    v?.addEventListener('resize', refresh)
    v?.addEventListener('scroll', refresh)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', refresh)
      window.removeEventListener('orientationchange', refresh)
      v?.removeEventListener('resize', refresh)
      v?.removeEventListener('scroll', refresh)
    }
  }, [])
}
// WebKit may omit the compatibility click after a cancelled touch pointerdown.
// Dispatch once on release, retain native key activation, and leave horizontal swipes alone.
function useWritingButtons() {
  const active = useRef<{ id: number; button: HTMLButtonElement; x: number; y: number } | null>(null)
  const sent = useRef<{ button: HTMLButtonElement; time: number } | null>(null)
  return {
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      if (!e.isPrimary || e.button !== 0) return
      const b = (e.target as Element).closest('button')
      if (!b) return
      e.preventDefault()
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        active.current = { id: e.pointerId, button: b, x: e.clientX, y: e.clientY }
      } else sent.current = null
    },
    onPointerUp(e: PointerEvent<HTMLDivElement>) {
      const touch = active.current
      if (!touch || touch.id !== e.pointerId) return
      active.current = null
      if (Math.hypot(touch.x - e.clientX, touch.y - e.clientY) > 10) return
      e.preventDefault()
      sent.current = { button: touch.button, time: performance.now() }
      touch.button.click()
    },
    onPointerCancel() {
      active.current = null
    },
    onClickCapture(e: React.MouseEvent<HTMLDivElement>) {
      if (
        e.isTrusted &&
        e.detail &&
        sent.current &&
        performance.now() - sent.current.time < 700 &&
        sent.current.button.contains(e.target as Node)
      ) {
        e.preventDefault()
        e.stopPropagation()
      }
    },
  }
}
export function KeyboardBar({
  editor,
  settings,
}: {
  editor: RefObject<EditorAPI | null>
  settings: () => void
}) {
  const pref = useMotion()
  const marks = pref.shortcut.trim().split(/\s+/).filter(Boolean).slice(0, 24)
  return (
    <div className="punctuation" role="toolbar" aria-label="移动输入栏" {...useWritingButtons()}>
      <button aria-label="输入栏撤销" onClick={() => editor.current?.undo()}>
        <Undo2 size={16} />
      </button>
      <button aria-label="输入栏重做" onClick={() => editor.current?.redo()}>
        <Redo2 size={16} />
      </button>
      <div className="marks">
        {marks.map((t, i) => (
          <button
            key={i}
            onClick={() =>
              t === '缩进'
                ? editor.current?.command('indent')
                : t === '选词'
                  ? editor.current?.quickWords()
                  : editor.current?.insert(t)
            }
          >
            {t}
          </button>
        ))}
      </div>
      <button aria-label="光标左移" onClick={() => editor.current?.move(-1)}>
        <ArrowLeft size={16} />
      </button>
      <button aria-label="光标右移" onClick={() => editor.current?.move(1)}>
        <ArrowRight size={16} />
      </button>
      <button aria-label="自定义快捷栏" onClick={settings}>
        <Settings2 size={15} />
      </button>
    </div>
  )
}
export function SelectionBar({
  action,
  boards,
}: {
  action: (kind: 'event' | 'clue') => void
  boards: () => void
}) {
  return (
    <div className="selection-tools" role="toolbar" aria-label="选文工具" hidden {...useWritingButtons()}>
      <button onClick={() => action('event')}>
        <PenLine size={14} />
        记事件
      </button>
      <button onClick={() => action('clue')}>
        <Lightbulb size={14} />
        埋伏笔
      </button>
      <button onClick={boards}>
        <PanelsTopLeft size={14} />
        分镜
      </button>
    </div>
  )
}
export function Saving({ saving, error, secret }: { saving: boolean; error: string; secret?: boolean }) {
  const pending = usePending()
  const busy = pending || saving
  const label = uiText(error ? '未保存' : busy ? '保存中…' : secret ? '本地私密' : '已保存到本机')
  return (
    <div
      className={
        'saving' + (busy && !error ? ' busy' : '') + (pending ? ' drafting' : '') + (error ? ' failed' : '')
      }
      title={error || '本机版 · 仅保存于当前浏览器'}
      aria-label={uiText(label)}
    >
      <i aria-hidden>
        {error ? <ShieldAlert size={16} /> : secret ? <LockKeyhole size={15} /> : <CircleCheck size={16} />}
      </i>
      <span>{label}</span>
    </div>
  )
}
function Digit({ value }: { value: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const prev = useRef(value)
  useLayoutEffect(() => {
    const from = prev.current
    prev.current = value
    if (from === value || value === ',' || ref.current?.closest('.input-priority')) return
    const y = (Number(value) - Number(from) + 10) % 10 <= 5 ? 1 : -1
    animate(
      ref.current!,
      [
        { opacity: 0.58, transform: 'translateY(' + y * strength() * 55 + '%)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      120 + 65 * strength(),
    )
  }, [value])
  return <span ref={ref}>{value}</span>
}
export function Rolling({ value }: { value: number }) {
  const digits = value.toLocaleString('zh-CN').split('')
  return (
    <span className="rolling">
      {digits.map((n, i) => (
        <Digit value={n} key={digits.length - i} />
      ))}
    </span>
  )
}
export function Progress({ count, goal }: { count: number; goal: number }) {
  const prev = useRef(count)
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const previous = prev.current
    if (
      count > previous &&
      ((previous < goal && count >= goal) || Math.floor(count / 500) > Math.floor(previous / 500))
    ) {
      animate(
        ref.current!.lastElementChild!,
        [
          { opacity: 0, transform: 'translateX(-98%)' },
          { opacity: 0.9, offset: 0.43 },
          { opacity: 0, transform: 'translateX(100%)' },
        ],
        650,
      )
    }
    prev.current = count
  }, [count, goal])
  return (
    <i ref={ref}>
      <span style={{ transform: 'scaleX(' + Math.min(1, count / goal) + ')' }} />
      <em />
    </i>
  )
}

const groups = [
  {
    name: '书写',
    icon: PenLine,
    rows: [
      ['smooth', '平滑光标', '根据速度调整到 45–70 毫秒，组词时使用原生光标'],
      ['appear', '轻微文字浮现', '只改变新字的明暗，删除时短暂提示位置'],
      ['pairs', '智能标点配对', '配对引号与括号，跳过已有的闭合符号'],
      ['autoIndent', '延续手动缩进', '换行保留段首的空格与制表符'],
      ['suggestions', '专名自动提示', '停笔后在光标旁显示候选词。点击插入，回车照常换行'],
    ],
  },
  {
    name: '专注',
    icon: AlignCenter,
    rows: [
      ['typewriter', '打字机模式', '输入时让当前行保持在视野中部'],
      ['focus', '段落聚焦', '邻近两段渐次变淡，选文时恢复'],
      ['magnet', '磁性跟随', '为下文预留阅读空间，手动滚动优先'],
      ['fade', '连续写作时隐退界面', '移动指针或暂停输入即可恢复'],
      ['floating', '选文工具栏', '原地记录事件与伏笔'],
    ],
  },
  { name: '快捷栏', icon: Keyboard, rows: [['haptic', '轻触反馈', '仅在支持振动的设备上生效']] },
] as const
export function MotionSettings({ close, mobile = false }: { close: () => void; mobile?: boolean }) {
  const prefs = useMotion()
  const [page, tab] = useState(mobile ? 2 : 0)
  const [again, replay] = useState(0)
  const group = groups[page]
  function toggle(label: string, id: keyof Motion, help: string) {
    return (
      <button
        key={id}
        role="switch"
        aria-checked={!!prefs[id]}
        aria-label={uiText(label)}
        className="setting-switch"
        onClick={() => setMotion({ [id]: !prefs[id] })}
      >
        <span>
          <b>{uiText(label)}</b>
          <small>{uiText(help)}</small>
        </span>
        <i>{!!prefs[id] && <Check size={12} />}</i>
      </button>
    )
  }
  return (
    <Dialog title="动效与输入" width={498} close={close}>
      <div className="motion-settings">
        <div className="motion-sample">
          <div>
            <Waves size={18} />
            <b>动效强度</b>
            <output>{prefs.level}%</output>
            <button title="预览动效" aria-label="预览动效" onClick={() => replay((n) => n + 1)}>
              <Activity size={17} />
            </button>
          </div>
          <input
            type="range"
            aria-label="动效强度"
            min="0"
            max="100"
            step="5"
            value={prefs.level}
            onChange={(e) => setMotion({ level: +e.target.value })}
          />
          <div className="sample-type" key={again + '-' + prefs.level + '-' + prefs.reduce}>
            <span>潮水</span>
            <span>退去，</span>
            <span>雾港</span>
            <span>亮起了灯。</span>
            <i />
          </div>
        </div>
        {toggle(
          '减少动态效果',
          'reduce',
          systemReduce() ? '系统已开启减少动态效果，动效暂停' : '遵循系统设置，也可单独关闭 Ocera 动效',
        )}
        <div className="seg">
          {groups.map(({ name, icon: I }, i) => (
            <button key={name} className={i === page ? 'on' : ''} onClick={() => tab(i)}>
              <I size={15} />
              {uiText(name)}
            </button>
          ))}
        </div>
        <div className="motion-page" key={page}>
          {group.rows.map(([id, label, help]) => toggle(label, id, help))}
          {page === 0 && (
            <label className="line tab-option">
              Tab 缩进
              <select
                aria-label="Tab 缩进"
                value={prefs.tabStyle}
                onChange={(e) => setMotion({ tabStyle: e.target.value as Motion['tabStyle'] })}
              >
                <option value="wide">两个全角空格</option>
                <option value="spaces">四个半角空格</option>
                <option value="tab">一个制表符</option>
              </select>
            </label>
          )}
          {page === 1 && (
            <label className="slider fade-control">
              界面淡化程度
              <input
                type="range"
                aria-label="界面淡化程度"
                disabled={!prefs.fade}
                min={0}
                max={85}
                value={prefs.fadeDepth}
                onChange={(e) => setMotion({ fadeDepth: +e.target.value })}
              />
              <span>{prefs.fadeDepth}%</span>
            </label>
          )}
          {page === 2 && (
            <div className="stack">
              <label>
                标点与短语
                <input
                  maxLength={160}
                  aria-label="标点与短语"
                  value={prefs.shortcut}
                  onChange={(e) => setMotion({ shortcut: e.target.value })}
                />
              </label>
              <p className="hint">用空格分开，最多 24 个。「缩进」沿用 Tab 设置，「选词」在光标旁打开词库。</p>
              <div className="keyboard-sample">
                {prefs.shortcut
                  .trim()
                  .split(/\s+/)
                  .slice(0, 24)
                  .map((key, i) => (
                    <span key={i}>{key}</span>
                  ))}
              </div>
            </div>
          )}
        </div>
        <div className="actions">
          <button className="flat" onClick={() => setMotion(defaultMotion)}>
            恢复默认
          </button>
          <span className="grow" />
          <button className="primary" onClick={close}>
            完成
            <ChevronRight size={15} />
          </button>
        </div>
      </div>
    </Dialog>
  )
}

import { useDraftWords } from './draft'
import { size } from './story'
export function WordStatus({
  id,
  words,
  goal,
  total,
  selection,
  open,
}: {
  id: string
  words: number
  goal: number
  total: number
  selection: string
  open: () => void
}) {
  const amount = useDraftWords(id) ?? words
  return (
    <>
      <button className="counter" title="本章字数目标" onClick={open}>
        <span>
          {selection ? (
            '选中 ' + size(selection)
          ) : (
            <>
              本章 <Rolling value={amount} />
            </>
          )}{' '}
          字
        </span>
        <Progress count={amount} goal={goal} />
        <span>{goal.toLocaleString()} 字</span>
      </button>
      <span className="grow" />
      <span className="total">
        全书 <Rolling value={total + amount - words} /> 字
      </span>
    </>
  )
}
