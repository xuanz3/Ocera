import { useEffect, useRef, useState } from 'react'
import { SearchField } from './SearchField'
import { Check, ChevronDown, ChevronRight, Plus } from 'lucide-react'
import type { ProfileField } from './types'
import {
  profileGroups,
  profileHints,
  profileLimits,
  profileTotal,
  putProfile,
  visibleProfile,
  sameField,
  type ProfileMode,
} from './profileModel'
import './profileFields.css'

const modes: ProfileMode[] = ['快速', '标准', '完整', '已填']
type Props = { value: ProfileField[]; onChange: (v: ProfileField[]) => void }

export function ProfileFields({ value, onChange }: Props) {
  const [open, toggle] = useState(false)
  const [mode, choose] = useState<ProfileMode>(value.length ? '已填' : '快速')
  const [query, search] = useState('')
  const [expanded, expand] = useState('')
  const [field, select] = useState<ProfileField | null>(null)
  const [adding, add] = useState(false)
  const [group, setGroup] = useState('')
  const [customGroup, setCustomGroup] = useState('')
  const [label, setLabel] = useState('')
  const [draft, write] = useState('')
  const editor = useRef<HTMLTextAreaElement>(null)
  const summary = useRef<HTMLButtonElement>(null)
  const focus = useRef<string>('')
  const names = [...new Set([...profileGroups.map((g) => g.name), ...value.map((r) => r.group)])]
  useEffect(() => {
    if (!open) return
    if (field) editor.current?.focus()
    else if (focus.current && !adding) {
      const target = Array.from(
        summary.current?.parentElement?.querySelectorAll<HTMLButtonElement>('[data-pf]') || [],
      ).find((b) => b.dataset.pf === focus.current)
      ;(target ?? summary.current)?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'nearest' })
      focus.current = ''
    }
  }, [field, open, adding])
  function pick(row: ProfileField) {
    select(value.find((item) => sameField(item, row)) ?? row)
    write(row.value)
    focus.current = JSON.stringify([row.group, row.label])
    add(false)
  }
  function finish() {
    add(false)
    select(null)
  }
  const next = { group: (group || customGroup).trim(), label: label.trim(), value: '' }
  const duplicate = value.find((r) => sameField(r, next))
  function create() {
    if (!next.group || !next.label) return
    choose('已填')
    search('')
    pick(duplicate ?? next)
    setLabel('')
  }
  const groups = open && !field && !adding ? visibleProfile(value, mode, query) : []
  const full = value.length >= profileLimits.count
  function option(row: ProfileField) {
    const { group, label, value } = row
    return (
      <button
        type="button"
        key={JSON.stringify([group, label])}
        data-pf={JSON.stringify([group, label])}
        title={group + ' · ' + label}
        className={value ? 'pf-value' : 'pf-option'}
        onClick={() => pick(row)}
      >
        {value && <Check size={13} aria-hidden />}
        <span>{label}</span>
        {value && <small>{value}</small>}
      </button>
    )
  }
  const searching = !!query.trim()
  return (
    <section
      className="pf"
      aria-label="人物档案"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
          e.preventDefault()
          if (adding) create()
          else if (groups.length === 1 && groups[0].items.length === 1) pick(groups[0].items[0])
        }
        if (e.key === 'Escape' && open) {
          e.preventDefault()
          e.stopPropagation()
          if (field || adding) finish()
          else if (query) search('')
          else toggle(false)
        }
      }}
    >
      <button
        type="button"
        className="pf-heading"
        ref={summary}
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <strong>人物档案</strong>
        <small>{value.length ? '已填 ' + value.length + ' 项' : '9 组 · ' + profileTotal + ' 项可选'}</small>
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
      </button>
      {open &&
        (field ? (
          <div className="pf-edit">
            <div className="pf-row">
              <small>{field.group}</small>
              <button type="button" className="pf-link" onClick={finish}>
                <Check size={15} />
                完成
              </button>
            </div>
            <label>
              {field.label}
              <textarea
                ref={editor}
                rows={3}
                value={draft}
                maxLength={profileLimits.value}
                disabled={full && !value.some((r) => sameField(r, field))}
                placeholder={profileHints.get(field.label) ?? '写下这个人物的细节…'}
                onChange={(e) => {
                  write(e.target.value)
                  onChange(putProfile(value, { ...field, value: e.target.value }))
                }}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={!!field.unlisted}
                onChange={(e) => {
                  const next = { ...field, unlisted: e.target.checked }
                  select(next)
                  if (draft.trim()) onChange(putProfile(value, { ...next, value: draft }))
                }}
              />
              标记为作者备注
            </label>
            <small>
              {full && !value.some((r) => sameField(r, field))
                ? '档案已满，请先清空其他项。'
                : '清空内容即可移除这一项。修改随人物一起保存。'}
            </small>
          </div>
        ) : adding ? (
          <div className="pf-edit">
            <div className="pf-row">
              <strong>添加档案项</strong>
              <button type="button" className="pf-link" onClick={finish}>
                取消
              </button>
            </div>
            <label>
              所属分组
              <select value={group} onChange={(e) => setGroup(e.target.value)}>
                <option value="">新建分组</option>
                {names.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            {!group && (
              <label>
                分组名称
                <input
                  autoFocus
                  value={customGroup}
                  maxLength={profileLimits.group}
                  placeholder="例如，航海履历"
                  onChange={(e) => setCustomGroup(e.target.value)}
                />
              </label>
            )}
            <label>
              字段名称
              <input
                value={label}
                maxLength={profileLimits.label}
                placeholder="例如，第一次出海"
                onChange={(e) => setLabel(e.target.value)}
              />
            </label>
            <button type="button" className="secondary" disabled={!next.group || !next.label} onClick={create}>
              {duplicate ? '编辑已有内容' : '填写内容'}
            </button>
          </div>
        ) : (
          <>
            <div className="pf-tabs">
              {modes.map((m) => (
                <button
                  type="button"
                  key={m}
                  aria-pressed={m === mode}
                  onClick={() => {
                    choose(m)
                    search('')
                    expand('')
                  }}
                >
                  {m}
                </button>
              ))}
            </div>
            <div className="pf-row">
              <SearchField
                className="pf-search"
                aria-label="搜索人物档案"
                placeholder={mode === '已填' ? '搜索已填内容' : '搜索全部字段或内容'}
                clearLabel="清除档案搜索"
                value={query}
                onChange={search}
              />
              <button
                type="button"
                className="pf-link"
                disabled={full}
                onClick={() => {
                  add(true)
                  setGroup('')
                  setCustomGroup('')
                  setLabel('')
                }}
              >
                <Plus size={15} />
                自定义
              </button>
            </div>
            {groups.length === 0 ? (
              <p className="pf-empty">
                {searching ? '没有匹配项' : '尚未填写，试试快速档。'}
                {mode === '已填' && (
                  <button type="button" className="pf-link" onClick={() => choose(searching ? '完整' : '快速')}>
                    {searching ? '搜索全部' : '快速填写'}
                  </button>
                )}
              </p>
            ) : (
              <div className="pf-list">
                {mode === '快速' && !searching ? (
                  <div className="pf-items">{groups.flatMap((g) => g.items.map(option))}</div>
                ) : (
                  groups.map((g) => {
                    const reveal = searching || mode === '已填' || expanded === g.name
                    const count = g.items.filter((r) => r.value).length
                    return (
                      <div className="pf-group" key={g.name}>
                        {searching || mode === '已填' ? (
                          <small>{g.name}</small>
                        ) : (
                          <button
                            type="button"
                            aria-expanded={reveal}
                            onClick={() => expand(reveal ? '' : g.name)}
                          >
                            {g.name}
                            <small>
                              {count ? count + ' / ' : ''}
                              {g.items.length} 项
                            </small>
                            {reveal ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          </button>
                        )}
                        {reveal && <div className="pf-items">{g.items.map(option)}</div>}
                      </div>
                    )
                  })
                )}
              </div>
            )}
          </>
        ))}
    </section>
  )
}
