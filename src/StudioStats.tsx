import { t, locale } from './i18n'
import { useEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Copy, Gauge, Timer, Users } from 'lucide-react'

import { dateKey, period, progress, report, streak, type Day } from './stats'
import { goal, lookup, setGoal, speed, status } from './statsLocal'
import { cancelPair, createRoom, leave, mine, pair, remaining, room, startRound, stopRound } from './statsRoom'
import './stats.css'
export { recordWriting } from './statsLocal'

const number = (n: number) => n.toLocaleString(locale)
const time = (ms: number) =>
  ms < 60000
    ? Math.floor(ms / 1000) + ' 秒'
    : ms < 3600000
      ? Math.floor(ms / 60000) + ' 分'
      : Math.floor(ms / 3600000) + ' 小时 ' + (Math.floor(ms / 60000) % 60) + ' 分'
function clock(ms: number) {
  const seconds = Math.ceil(ms / 1000)
  return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
}
function usePulse(ms: number) {
  const [, set] = useState(0)
  const refresh = () => set((t) => t + 1)
  useEffect(() => {
    const timer = setInterval(refresh, ms)
    return () => clearInterval(timer)
  }, [ms])
  return refresh
}

export function Pace({ open }: { open: () => void }) {
  usePulse(1000)
  const active = room.role !== 'none'
  const text = active
    ? room.phase === 0
      ? '等候中'
      : room.phase === 2
        ? '已结束'
        : clock(remaining())
    : number(speed()) + ' ' + t('字/h')
  return (
    <button
      className="st-pace"
      onClick={open}
      aria-label="创作统计与拼字"
      title={active ? '查看冲刺进度' : '过去一小时净增 · 创作统计与拼字'}
    >
      {active ? <Timer size={14} /> : <Gauge size={14} />}
      <span>{text}</span>
    </button>
  )
}
function Meter({ value, target }: { value: number; target: number }) {
  return (
    <div className="st-meter">
      <i style={{ width: progress(value, target) + '%' }} />
    </div>
  )
}
function Metric({ caption, value }: { caption: string; value: string }) {
  return (
    <div>
      <strong>{value}</strong>
      <small>{caption}</small>
    </div>
  )
}

function Writing({ weekly }: { weekly: boolean }) {
  const [offset, setOffset] = useState(0)
  const [unit, choose] = useState<'week' | 'month'>(weekly ? 'week' : 'month')
  const [editing, edit] = useState(false)
  const [draft, input] = useState(String(goal()))
  const [selected, select] = useState('')
  const today = new Date()
  const todayKey = dateKey(today)
  const current = lookup(today)
  const target = goal()
  const days = period(today, unit, offset)
  const values = days.map(lookup)
  const total = report(days, lookup)
  const previous = report(period(today, unit, offset - 1), lookup)
  const max = Math.max(1, ...values.map((v) => v.net))
  const first = days[0]
  const last = days.at(-1)!
  const details = (x: Day) => '净增 ' + number(x.net) + ' 字 · 专注 ' + time(x.focus)
  const score = values[days.findIndex((d) => dateKey(d) === selected)]
  return (
    <>
      {!weekly && (
        <>
          <section className="st-card">
            <div className="st-line">
              <div>
                今日净新增 <b className="st-big">{number(current.net)}</b> 字
              </div>
              <button
                className="st-link"
                onClick={() => {
                  input(String(target))
                  edit(!editing)
                }}
              >
                {current.net >= target && <Check size={14} />}日目标 {number(target)}
              </button>
            </div>
            {editing && (
              <form
                className="st-line"
                onSubmit={(e) => {
                  e.preventDefault()
                  setGoal(Number(draft))
                  edit(false)
                }}
              >
                <input
                  type="number"
                  aria-label="每日目标字数"
                  min={1}
                  max={1000000}
                  required
                  value={draft}
                  onChange={(e) => input(e.target.value)}
                />
                <button className="secondary">保存目标</button>
              </form>
            )}
            <Meter value={current.net} target={target} />
            <div className="st-metrics">
              <Metric value={number(speed())} caption="近一小时净增" />
              <Metric value={time(current.focus)} caption="今日专注" />
              <Metric value={streak(today, lookup) + ' 天'} caption="连续创作" />
            </div>
          </section>
        </>
      )}
      {weekly && (
        <div className="st-tabs">
          {(['week', 'month'] as const).map((k) => (
            <button
              key={k}
              aria-pressed={unit === k}
              onClick={() => {
                choose(k)
                setOffset(0)
                select('')
              }}
            >
              {k === 'week' ? '周报' : '月报'}
            </button>
          ))}
        </div>
      )}
      <div className="st-period">
        <button
          aria-label="上一期"
          onClick={() => {
            setOffset(offset - 1)
            select('')
          }}
        >
          <ChevronLeft size={17} />
        </button>
        <b>
          {unit === 'month'
            ? first.getFullYear() + ' 年 ' + (first.getMonth() + 1) + ' 月'
            : dateKey(first) + ' 至 ' + dateKey(last)}
        </b>
        <button
          aria-label="下一期"
          disabled={offset === 0}
          onClick={() => {
            setOffset(offset + 1)
            select('')
          }}
        >
          <ChevronRight size={17} />
        </button>
      </div>
      {weekly && (
        <div className="st-metrics">
          <Metric value={number(total.net) + ' 字'} caption="净新增" />
          <Metric value={time(total.focus)} caption="专注时长" />
          <Metric value={total.active + ' 天'} caption="创作天数" />
        </div>
      )}
      <div className={'st-calendar ' + (weekly ? 'st-bars' : '')}>
        {weekly ? null : Array.from('一二三四五六日').map((k) => <small key={k}>{k}</small>)}
        {days.map((day, i) => {
          const k = dateKey(day),
            x = values[i],
            value = progress(x.net, weekly ? max : target)
          return (
            <button
              key={k}
              disabled={k > todayKey}
              className={k === todayKey ? 'is-today' : ''}
              style={
                weekly
                  ? {}
                  : {
                      gridColumn: i === 0 ? String(((day.getDay() + 6) % 7) + 1) : undefined,
                      background: x.edits
                        ? 'color-mix(in srgb,var(--accent) ' + (10 + value * 0.65) + '%,var(--paper))'
                        : undefined,
                      color: value > 65 ? 'var(--paper)' : undefined,
                    }
              }
              title={k + ' ' + details(x)}
              aria-label={k + ' ' + details(x)}
              aria-pressed={selected === k}
              onClick={() => select(k)}
            >
              {weekly && <i style={{ height: Math.max(x.edits ? 4 : 0, value) + '%' }} />}
              <span>{weekly && unit === 'month' && i % 5 !== 0 ? '' : day.getDate()}</span>
            </button>
          )
        })}
      </div>
      <div className="st-muted">
        {score
          ? selected + ' · ' + details(score)
          : weekly
            ? '上一期净增 ' +
              number(previous.net) +
              ' 字，专注 ' +
              time(previous.focus) +
              '。点选柱形查看当日数据。'
            : '颜色越深，离日目标越近。点选日期查看当天记录。'}
      </div>
      <details className="st-help">
        <summary>统计口径与隐私</summary>
        <p>按本机日期汇总所有项目。增删相抵，粘贴和撤销计入，空白不计。时速为当前分钟及前 59 分钟的净增。</p>
        <p>
          连续编辑间隔不超过 60
          秒才累计专注时间，切到后台即中断。当天编辑过即算创作日，今天未动笔时延续到昨天。统计只存在本机，清理站点数据会重置。
        </p>
      </details>
    </>
  )
}

function Code({ value }: { value: string }) {
  const area = useRef<HTMLTextAreaElement>(null)
  const [label, set] = useState('复制')
  const title = room.role === 'host' ? '邀请代码' : '应答码'
  return (
    <div className="st-code">
      <div className="st-line">
        {title}
        <button
          className="st-link"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value)
              set('已复制')
            } catch {
              area.current?.select()
              set('已选中，请手动复制')
            }
          }}
        >
          <Copy size={14} />
          {label}
        </button>
      </div>
      <textarea
        rows={2}
        aria-label={title}
        ref={area}
        spellCheck={false}
        readOnly
        value={value}
        onFocus={(e) => e.target.select()}
      />
    </div>
  )
}
const modes = ['限时拼字', '合作目标', '自习室']
function Sprints({ refresh, close }: { refresh: () => void; close: () => void }) {
  const [joining, join] = useState(false)
  const [code, setCode] = useState('')
  const [minutes, setMinutes] = useState('25')
  const [target, setTarget] = useState('500')
  const [mode, choose] = useState(0)
  const [confirm, ask] = useState(false)
  const host = room.role === 'host'
  const empty = room.role === 'none'
  const waiting = room.phase === 0
  const study = room.mode === 2
  const cooperative = room.mode === 1
  const scores = room.scores.slice().sort((a, b) => (study ? b.focus - a.focus : b.net - a.net))
  const total = room.scores.reduce((n, s) => n + Math.max(0, s.net), 0)
  const pairInput = (reply: boolean) => (
    <div className="st-code">
      <label>
        {reply ? '粘贴对方的应答码' : '粘贴房主的邀请代码'}
        <textarea
          rows={2}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          maxLength={65536}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      </label>
      <button
        className="primary"
        disabled={!code.trim() || room.busy}
        onClick={() => {
          void pair(reply ? 'answer' : 'join', code).then(refresh)
          setCode('')
        }}
      >
        {reply ? '建立直连' : '生成应答码'}
      </button>
    </div>
  )
  return (
    <>
      {empty && !joining ? (
        <form
          className="st-content"
          onSubmit={(e) => {
            e.preventDefault()
            createRoom(mode, Number(minutes), mode === 2 ? 1 : Number(target))
            refresh()
          }}
        >
          <div className="st-tabs">
            {modes.map((label, i) => (
              <button type="button" key={label} aria-pressed={mode === i} onClick={() => choose(i)}>
                {label}
              </button>
            ))}
          </div>
          <p className="st-muted">
            {
              [
                '独自冲刺或邀请同伴，比一比倒计时内的净新增。',
                '全员一起完成一个字数目标，每人负数按零计。',
                '一起计时专注，成员之间仅显示专注时长。',
              ][mode]
            }
          </p>
          <div className="st-line">
            <label>
              时长（分钟）
              <input
                required
                type="number"
                min={1}
                max={180}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </label>
            {mode !== 2 && (
              <label>
                {mode === 1 ? '团队目标（字）' : '个人目标（字）'}
                <input
                  type="number"
                  min={1}
                  max={1000000}
                  required
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                />
              </label>
            )}
          </div>
          <div className="st-actions">
            <button type="button" className="secondary" onClick={() => join(true)}>
              加入房间
            </button>
            <button className="primary">
              <Timer size={16} />
              创建房间
            </button>
          </div>
        </form>
      ) : empty ? (
        <>
          {pairInput(false)}
          <button
            className="st-link"
            onClick={() => {
              join(false)
              setCode('')
              room.error = ''
            }}
          >
            返回创建
          </button>
        </>
      ) : (
        <>
          <div className="st-line">
            <strong>
              {modes[room.mode]} · {host ? '房主' : '座位 ' + room.seat}
            </strong>
            <span className="st-big">
              {waiting ? '等候中' : room.phase === 2 ? '已结束' : clock(remaining())}
            </span>
          </div>
          {room.pending ? (
            <>
              {room.code ? (
                <>
                  <Code key={room.code} value={room.code} />
                  {host ? pairInput(true) : <p>把应答码交回房主，等待连接。</p>}
                </>
              ) : (
                <p>正在建立连接…</p>
              )}
              {host && (
                <button
                  className="st-link"
                  onClick={() => {
                    cancelPair()
                    setCode('')
                    refresh()
                  }}
                >
                  取消配对
                </button>
              )}
            </>
          ) : (
            <>
              <section className="st-card">
                <div className="st-line">
                  <b>
                    <Users size={15} /> {scores.filter((s) => s.online).length} 人在线 · {room.minutes} 分钟
                  </b>
                  {!study && (
                    <span>
                      {cooperative ? '团队' : '个人'} {number(cooperative ? total : (mine()?.net ?? 0))} /{' '}
                      {number(room.goal)} 字
                    </span>
                  )}
                </div>
                {!study && <Meter value={cooperative ? total : (mine()?.net ?? 0)} target={room.goal} />}
                {scores.map((s, index) => (
                  <div key={s.seat} className={'st-line ' + (s.seat === room.seat ? 'st-own' : '')}>
                    <span>
                      {!waiting && room.mode === 0 && index + 1 + '　'}
                      {s.seat === 1 ? '房主' : '座位 ' + s.seat}
                      {s.seat === room.seat ? '（我）' : ''}
                      {s.online ? '' : ' · 已离线'}
                    </span>
                    <span>
                      {time(s.focus)}
                      {!study && '　' + number(s.net) + ' 字'}
                    </span>
                  </div>
                ))}
              </section>
              {waiting && host && (
                <div className="st-actions">
                  <button
                    className="secondary"
                    disabled={scores.filter((s) => s.online).length >= 8}
                    onClick={() => void pair('invite').then(refresh)}
                  >
                    邀请同伴
                  </button>
                  <button
                    className="primary"
                    onClick={() => {
                      startRound()
                      refresh()
                    }}
                  >
                    开始计时
                  </button>
                </div>
              )}
              {waiting && !host && <p className="st-muted">房主开始计时后，关闭窗口即可写作。</p>}
              {room.phase === 1 && (
                <div className="st-actions">
                  {host && (
                    <button
                      className="secondary"
                      onClick={() => {
                        stopRound()
                        refresh()
                      }}
                    >
                      提前结束
                    </button>
                  )}
                  <button className="primary" onClick={close}>
                    回到写作
                  </button>
                </div>
              )}
            </>
          )}
          {confirm ? (
            <div className="st-actions">
              <button className="secondary" onClick={() => ask(false)}>
                留在房间
              </button>
              <button
                className="danger"
                onClick={() => {
                  leave()
                  join(false)
                  setCode('')
                  ask(false)
                  refresh()
                }}
              >
                确认退出
              </button>
            </div>
          ) : (
            <button className="st-link" onClick={() => ask(true)}>
              {host ? '解散房间' : '退出房间'}
            </button>
          )}
        </>
      )}
      {room.error && <p role="alert">{room.error}</p>}
      <p className="st-muted">
        最多 8
        人，同一局域网内逐人交换配对码。请只交给可信同伴。开始后分享这段时间内所有项目的进度数字，包括私密项目，不传标题或正文。关闭面板后继续，刷新页面会退出。
      </p>
    </>
  )
}

export function StudioStats({ close }: { close: () => void }) {
  const [tab, setTab] = useState(room.role === 'none' ? 0 : 2)
  const refresh = usePulse(tab === 2 ? 400 : 2000)
  return (
    <main className="stats-page">
      <div>
        <header>
          <h1>创作统计与拼字</h1>
          <button className="secondary" onClick={close}>
            返回写作
          </button>
        </header>
        <div className="st-content">
          <div className="st-tabs">
            {['今日与月历', '周月报', '冲刺与拼字'].map((s, i) => (
              <button key={s} aria-pressed={i === tab} onClick={() => setTab(i)}>
                {t(s)}
              </button>
            ))}
          </div>
          {tab === 2 ? <Sprints refresh={refresh} close={close} /> : <Writing key={tab} weekly={tab === 1} />}
          {status.error && <p role="alert">本机统计未能持久保存，请检查站点存储空间。</p>}
        </div>
      </div>
    </main>
  )
}
