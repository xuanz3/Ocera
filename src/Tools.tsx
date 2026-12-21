import { useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  BookMarked,
  BookOpen,
  ChartNoAxesColumn,
  Check,
  ChevronRight,
  Columns2,
  Copy,
  Feather,
  FileSearch,
  Grip,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  Keyboard,
  LetterText,
  Library,
  ListPlus,
  Map,
  Maximize2,
  Network,
  NotebookTabs,
  NotepadText,
  PanelTop,
  Pin,
  Plus,
  Quote,
  RemoveFormatting,
  Search,
  Settings2,
  SpellCheck,
  UsersRound,
  Waypoints,
  Waves,
  AppWindow,
  Ellipsis,
  Cloud,
  Grid2X2,
  PanelsTopLeft,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Dialog, Icon } from './ui'
import { local } from './library'
import { t as uiText } from './i18n'

type Tool = { id: string; label: string; icon: LucideIcon; group: string; hint: string }
const make = (group: string, items: [string, string, LucideIcon, string][]): Tool[] =>
  items.map(([id, label, icon, hint]) => ({ id, label, icon, hint, group }))
export const tools = [
  ...make('写作', [
    ['bank', '快捷词库', Library, '人物、地点、技能与短语'],
    ['quickWords', '行内选词', ListPlus, '在光标旁搜索、补全专名'],
    ['format', '一键排版', RemoveFormatting, '清理空格，统一中文标点'],
    ['proof', '本章校对', SpellCheck, '检查错词、重字与符号'],
    ['read', '阅读预览', BookOpen, '跨章阅读与本机语音朗读'],
    ['boards', '漫画分镜', PanelsTopLeft, '从原文分格，编排页漫与条漫'],
    ['searchBook', '全书检索', FileSearch, '查找并预览替换'],
    ['stats', '创作统计', ChartNoAxesColumn, '日历、冲刺与拼字房间'],
  ]),
  ...make('窗口', [
    ['split', '双栏编辑', Columns2, '同时编辑两章'],
    ['float', '悬浮章节', AppWindow, '打开可移动的副章'],
    ['note', '悬浮便签', NotepadText, '本书的随手记'],
    ['outline', '分级大纲', NotebookTabs, '总纲、卷纲和章纲'],
    ['new', '新建章节', Plus, '在当前作品添加一章'],
    ['focus', '专注写作', Maximize2, '收起两侧资料和窗口'],
  ]),
  ...make('当前段落', [
    ['scene', '插入场景分隔', Grip, '单独一行分隔场景'],
    ['quote', '切换引文', Quote, '添加或移除引文标记'],
    ['duplicate', '复制一段', Copy, '在下方保留一份副本'],
    ['up', '段落上移', ArrowUp, '与上一段交换位置'],
    ['down', '段落下移', ArrowDown, '与下一段交换位置'],
    ['indent', '增加缩进', IndentIncrease, '按 Tab 设置加入留白'],
    ['outdent', '减少缩进', IndentDecrease, '移除一层段首留白'],
  ]),
  ...make('世界观', [
    ['branches', '故事分支', Waypoints, '从章节创建或切换分支'],
    ['map', '世界地图', Map, '浏览星球和绘制地形'],
    ['person', '角色档案', UsersRound, '查看人物，编辑姓名并预览联动'],
    ['place', '地点档案', Map, '查看地点资料'],
    ['relation', '关系网', Network, '梳理角色之间的关系'],
    ['clue', '伏笔管理', Waypoints, '检查出处或回收线索'],
    ['event', '记录剧情', Feather, '关联所选原文'],
    ['plant', '埋下伏笔', BookMarked, '记录原句和所属章节'],
    ['names', '设定高亮', Highlighter, '在正文中标记词库，悬停查看'],
  ]),
  ...make('偏好设置', [
    ['grid', '写作网格', Grid2X2, '显示或隐藏横格线'],
    ['settings', '写作排版', LetterText, '字体、字距、行距与行宽'],
    ['motion', '动效与输入', Waves, '界面淡化、Tab 和打字机模式'],
    ['sync', '设备同步', Cloud, '配对普通项目'],
    ['customize', '自定义工具栏与快捷键', Settings2, '调整固定工具与组合键'],
  ]),
]
const presets = {
  pins: ['bank', 'format', 'read', 'split', 'note'],
  keys: {
    tools: 'K',
    bank: 'J',
    quickWords: 'Shift+K',
    read: 'Shift+E',
    focus: 'Shift+Enter',
    note: 'Shift+M',
  } as Record<string, string>,
}
type Prefs = typeof presets
const prefKey = 'studio-tools-v1'
const fixed = [
  ['保存快照', 'S'],
  ['查找本章', 'F'],
  ['全书检索', 'Shift+F'],
  ['撤销', 'Z'],
  ['重做', 'Shift+Z'],
]
const editable = [
  { id: 'tools', label: '全部工具' },
  ...tools.filter((t) => !['searchBook', 'settings', 'motion', 'sync', 'customize'].includes(t.id)),
]
const mac = /Mac|iPad|iPhone/.test(navigator.platform)
const pretty = (k: string) => (k ? (mac ? '⌘ ' : 'Ctrl + ') + k.replace('Shift+', mac ? '⇧ ' : 'Shift + ') : '')
const reserved = new Set([
  'A',
  'Z',
  'Y',
  'X',
  'C',
  'V',
  'W',
  'Q',
  'N',
  'T',
  'S',
  'F',
  'R',
  'L',
  'P',
  'O',
  'H',
  'B',
  'U',
  'I',
  'Shift+R',
  'Shift+F',
  'Shift+Z',
  'Shift+T',
  'Shift+N',
  'Shift+W',
  'Shift+Q',
  'Shift+P',
  'Shift+I',
  'Shift+J',
  'Shift+C',
  'Shift+S',
])
function combo(e: KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229 || !(e.metaKey || e.ctrlKey) || e.altKey) return ''
  const name = e.code.startsWith('Key') ? e.code.slice(3) : e.key === 'Enter' ? 'Enter' : e.key.toUpperCase()
  return /^(?:[A-Z]|Enter)$/.test(name) ? (e.shiftKey ? 'Shift+' : '') + name : ''
}
export function useTools() {
  const [prefs, save] = useState<Prefs>(() => {
    try {
      const p = JSON.parse(local.read(prefKey, 'null'))
      if (p && Array.isArray(p.pins) && p.keys && typeof p.keys === 'object') {
        if (!('quickWords' in p.keys) && !Object.values(p.keys).includes(presets.keys.quickWords))
          p.keys.quickWords = presets.keys.quickWords
        return p
      }
    } catch {}
    return presets
  })
  function update(v: Prefs) {
    save(v)
    local.write(prefKey, JSON.stringify(v))
  }
  function match(e: KeyboardEvent): string | undefined {
    const k = combo(e)
    return k && Object.keys(prefs.keys).find((key) => prefs.keys[key] === k)
  }
  return { prefs, update, match }
}
type Settings = ReturnType<typeof useTools>
type Call = { config: Settings; run: (id: string) => void; active: string[] }
export function Favorites({ config, run, active }: Call) {
  return (
    <div className="favorites">
      {config.prefs.pins.map((key) => {
        const t = tools.find((t) => t.id === key)
        if (!t) return null
        return (
          <Icon
            key={key}
            label={uiText(t.label)}
            className="pinned"
            icon={t.icon}
            active={active.includes(key)}
            title={t.label + '  ' + pretty(config.prefs.keys[key])}
            onClick={() => run(key)}
          />
        )
      })}
    </div>
  )
}
export function AllTools({
  config,
  run,
  active,
  close,
  custom,
}: { custom: boolean; close: () => void } & Call) {
  const { prefs, update } = config
  const [q, filter] = useState(''),
    [n, pick] = useState(0),
    [warning, warn] = useState('')
  const [tab, change] = useState<'keys' | 'toolbar'>('toolbar')
  const options = tools.filter((t) =>
    (t.label + t.hint + t.group + uiText(t.label) + uiText(t.group))
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  )
  const rows = useRef<HTMLDivElement>(null)
  useEffect(() => {
    rows.current?.querySelector('.is-picked')?.scrollIntoView({ block: 'nearest' })
  }, [n, q])
  function pin(id: string) {
    const list = prefs.pins
    if (!list.includes(id) && list.length >= 6) {
      warn('最多固定 6 项，请先取消一项。')
      return
    }
    warn('')
    update({ ...prefs, pins: list.includes(id) ? list.filter((k) => k !== id) : list.concat(id) })
  }
  if (custom)
    return (
      <Dialog title="工具栏与快捷键" width={535} close={close}>
        <div className="stack">
          <div className="seg">
            <button
              className={tab === 'toolbar' ? 'on' : ''}
              onClick={() => {
                change('toolbar')
                warn('')
              }}
            >
              <PanelTop size={16} />
              工具栏
            </button>
            <button
              className={tab === 'keys' ? 'on' : ''}
              onClick={() => {
                change('keys')
                warn('')
              }}
            >
              <Keyboard size={16} />
              快捷键
            </button>
          </div>
          {tab === 'toolbar' ? (
            <>
              <div className="line pinned-preview">
                {prefs.pins.map((k) => {
                  const t = tools.find((x) => x.id === k)
                  return (
                    t && (
                      <Icon key={k} icon={t.icon} label={'取消固定 ' + t.label} active onClick={() => pin(k)} />
                    )
                  )
                })}
                <Ellipsis size={16} />
              </div>
              <p className="hint">按添加顺序排列，空间不足的工具仍可从「全部工具」打开。</p>
              <div className="tool-results pin-list">
                {tools
                  .filter((t) => !['customize', 'focus'].includes(t.id))
                  .map((t) => (
                    <button key={t.id} onClick={() => pin(t.id)} aria-pressed={prefs.pins.includes(t.id)}>
                      <t.icon size={16} />
                      <span className="grow">{uiText(t.label)}</span>
                      {prefs.pins.includes(t.id) ? <Check size={16} /> : <Pin size={14} />}
                    </button>
                  ))}
              </div>
            </>
          ) : (
            <>
              <p className="hint">
                点右侧按键框，直接按下新组合。支持 {mac ? '⌘' : 'Ctrl'} 加字母或 Enter，可搭配 Shift。退格清除。
              </p>
              <div className="tool-results key-list">
                {editable.map((t) => (
                  <label className="key-row" key={t.id}>
                    <span className="grow">{uiText(t.label)}</span>
                    <input
                      readOnly
                      placeholder="未设置"
                      aria-label={t.label + '快捷键'}
                      value={pretty(prefs.keys[t.id])}
                      onKeyDown={(e) => {
                        if (
                          ['Escape', 'Tab', 'Shift', 'Control', 'Meta'].includes(e.key) ||
                          e.nativeEvent.isComposing
                        )
                          return
                        e.preventDefault()
                        e.stopPropagation()
                        const key = combo(e.nativeEvent)
                        const clear = ['Delete', 'Backspace'].includes(e.key)
                        if (!clear && (!key || reserved.has(key)))
                          return warn('请避开系统与编辑器的常用组合键。')
                        if (!clear && editable.some((x) => x.id !== t.id && prefs.keys[x.id] === key))
                          return warn('已有操作占用这个快捷键。')
                        warn('')
                        update({ ...prefs, keys: { ...prefs.keys, [t.id]: clear ? '' : key } })
                      }}
                    />
                  </label>
                ))}
                {fixed.map(([k, value]) => (
                  <div className="key-row" key={k}>
                    <span className="grow">{k}</span>
                    <kbd>{pretty(value)}</kbd>
                  </div>
                ))}
              </div>
            </>
          )}
          {warning && (
            <p className="error" role="alert">
              {warning}
            </p>
          )}
          <div className="actions">
            <button
              className="flat"
              onClick={() => {
                update(presets)
                warn('')
              }}
            >
              恢复默认
            </button>
            <span className="grow" />
            <button className="primary" onClick={close}>
              完成
            </button>
          </div>
        </div>
      </Dialog>
    )
  return (
    <Dialog title="全部工具" width={560} close={close}>
      <div className="stack palette">
        <div className="tool-search">
          <Search size={18} />
          <input
            autoFocus
            placeholder="查找操作、窗口、设定…"
            aria-label="查找操作"
            value={q}
            onChange={(e) => {
              filter(e.target.value)
              pick(0)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if (e.key === 'Enter' && options[n]) {
                e.preventDefault()
                run(options[n].id)
              }
              if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
                e.preventDefault()
                pick((n + (e.key === 'ArrowUp' ? -1 : 1) + options.length) % Math.max(1, options.length))
              }
            }}
          />
          <kbd>{pretty(prefs.keys.tools)}</kbd>
        </div>
        <div className="tool-results" ref={rows}>
          {options.map((t, i) => (
            <div key={t.id}>
              {options[i - 1]?.group !== t.group && <h4>{uiText(t.group)}</h4>}
              <button
                className={'command-row ' + (i === n ? 'is-picked' : '')}
                onClick={() => run(t.id)}
                onPointerMove={() => {
                  if (n !== i) pick(i)
                }}
              >
                <t.icon size={18} />
                <span className="grow">{uiText(t.label)}</span>
                {active.includes(t.id) && <Check size={14} />}
                <small>{uiText(t.hint)}</small>
                {prefs.keys[t.id] ? <kbd>{pretty(prefs.keys[t.id])}</kbd> : <ChevronRight size={14} />}
              </button>
            </div>
          ))}
          {!options.length && <p className="hint">没有匹配的操作。</p>}
        </div>
        <button className="flat configure-tools" onClick={() => run('customize')}>
          <Settings2 size={16} />
          自定义工具栏与快捷键
        </button>
      </div>
    </Dialog>
  )
}
