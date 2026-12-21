import { type Chapter, type Project, uid } from './types.ts'
import { ordered, facts } from './story.ts'
import { withEpisodes } from './storyboard.ts'

export type AtlasData = NonNullable<Project['atlas']>
export const atlasOf = (p: Project): AtlasData => p.atlas ?? { paths: [], links: [], pins: [], entries: [] }
export function isolateBook(p: Project, book: string, only: boolean) {
  const books = p.books.filter((b) => (b.id === book) === only)
  const chapters = p.chapters.filter((c) => (c.bookId === book) === only)
  const ids = new Set(chapters.map((c) => c.id))
  const within = (id?: string) => !id || ids.has(id)
  const copy: Project = {
    ...p,
    books,
    chapters,
    private: only || !!p.private,
    events: p.events
      .filter((e) => within(e.chapterId))
      .map((e) => ({ ...e, reveals: e.reveals?.filter((r) => within(r.chapterId)) })),
    clues: p.clues
      .filter((c) => within(c.chapterId))
      .map((c) => ({ ...c, resolvedId: within(c.resolvedId) ? c.resolvedId : '' })),
    relations: p.relations.filter((r) => within(r.chapterId)),
  }
  if (copy.branch && !within(copy.branch.chapterId)) delete copy.branch
  if (p.atlas) {
    const chapterIds = new Set(p.chapters.map((c) => c.id))
    const entries = p.atlas.entries.filter(
      (e) =>
        !e.refs.some((id) => chapterIds.has(id) && !within(id)) || (only && e.refs.some((id) => ids.has(id))),
    )
    const visible = new Set([...entries, ...p.people, ...p.places, ...chapters].map((q) => q.id))
    copy.atlas = {
      ...p.atlas,
      paths: p.atlas.paths.filter((x) => within(x.chapter)),
      links: p.atlas.links.filter((l) => copy.relations.some((r) => r.id === l.id)),
      entries: entries.map((e) => ({ ...e, refs: e.refs.filter((id) => visible.has(id)) })),
    }
  }
  if (only) {
    copy.id = uid()
    copy.name = p.name + ' · ' + books[0].title
  }
  return withEpisodes(
    copy,
    (p.episodes ?? []).filter((e) => within(e.chapterId)),
  )
}
export function rng(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
export function freezeWorld(p: Project, at: Chapter, time = Date.now()) {
  const cast = p.people.filter(
    (q) =>
      at.people.includes(q.id) ||
      p.chapters.some((c) => !c.deleted && c.people.includes(q.id) && ordered(p, at, c.id) === true),
  )
  const places = p.places.filter(
    (q) =>
      q.id === at.placeId ||
      p.chapters.some((c) => !c.deleted && c.placeId === q.id && ordered(p, at, c.id) === true),
  )
  const people = cast.map((q) => {
    const last = p.chapters
      .filter((c) => !c.deleted && c.people.includes(q.id) && ordered(p, at, c.id) === true && c.placeId)
      .sort((a, b) => (a.day != null && b.day != null ? a.day - b.day : 0))
      .at(-1)
    const state = facts(p, at, q.id).result
    return {
      id: q.id,
      name: q.name,
      location: places.find((s) => s.id === last?.placeId)?.name || '住处',
      mood: state.get('情绪')?.value || '平静',
      plan: state.get('目标')?.value || '整理行囊',
    }
  })
  const scope = { chapter: at.id, title: at.title, locations: places.map((q) => q.name), people }
  return {
    initial: scope,
    people,
    seed: Math.floor(time / 1000) >>> 0,
    created: time,
    clock: 8,
    weather: '晴',
    running: false,
    last: time,
    peace: true,
    locks: [] as string[],
    log: [] as { id: string; hour: number; text: string }[],
    journal: [] as string[],
  }
}
export type Simulation = ReturnType<typeof freezeWorld>
export const hour = (n: number) =>
  '第 ' + (1 + Math.floor(n / 24)) + ' 天 · ' + String(n % 24).padStart(2, '0') + ':00'
export function advance(s: Simulation, hours: number) {
  const log = s.log.slice()
  const people = s.people.map((q) => ({ ...q }))
  let { weather, clock } = s
  for (let i = 0; i < Math.min(168, Math.floor(hours)); i++) {
    clock++
    const random = rng(s.seed ^ Math.imul(clock, 0x9e3779b9))
    const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)]
    if (clock % 3 === 0 && !s.locks.includes('天气'))
      weather = pick(s.peace ? ['晴', '多云', '薄雾', '细雨'] : ['晴', '骤雨', '浓雾', '风起', '细雨'])
    const q = pick(people),
      h = clock % 24
    let text = weather + '，天色慢慢' + (h < 6 || h >= 18 ? '暗下来。' : '亮起来。')
    if (q) {
      const awake = h >= 7 && h < 23
      if (awake && s.initial.locations.length && !s.locks.includes('位置'))
        q.location = pick(s.initial.locations)
      if (!s.locks.includes('情绪'))
        q.mood = awake
          ? pick(s.peace ? ['欣喜', '平静', '专注', '好奇'] : ['惊讶', '困惑', '专注', '惆怅'])
          : '放松'
      const other = pick(people.filter((u) => u.id !== q.id && u.location === q.location))
      const action = !awake
        ? '休息'
        : other && random() < 0.55
          ? '与' + other.name + '聊起了' + weather + '的天气'
          : pick([
              '记下今天的见闻',
              '在窗边停了一会儿',
              '整理随身物品',
              '给远方的朋友写信',
              '泡了一壶茶',
              '抬头观察天色',
            ])
      text = q.name + '在' + q.location + action + '。' + weather + '，心情' + q.mood + '。'
    }
    log.unshift({ id: s.created + '-' + clock, hour: clock, text })
  }
  return { ...s, clock, people, weather, log: log.slice(0, 500) }
}
export function catchUp(s: Simulation, now: number) {
  const elapsed = Math.floor((now - s.last) / 60000)
  return !s.running || elapsed <= 0 ? s : { ...advance(s, elapsed), last: now - ((now - s.last) % 60000) }
}
export type Idea = { id: string; source: string; original: string; draft?: string }
export function addIdea(ideas: Idea[], text: string, source: string) {
  return [{ id: uid(), source, original: text }, ...ideas]
}
export function adopt(p: Project, at: Chapter, idea: Idea) {
  if (!idea.draft?.trim()) throw Error('请先确认草稿')
  const entry = { id: uid(), kind: '灵感草稿', name: idea.source, body: idea.draft, refs: [at.id] }
  const a = atlasOf(p)
  return { ...p, atlas: { ...a, entries: [entry, ...a.entries] } }
}

export function examine(p: Project, at: Chapter) {
  const report: { title: string; quote: string; why: string; chapter: string }[] = []
  const before = p.chapters.filter((c) => !c.deleted && ordered(p, at, c.id) === true).map((c) => c.id)
  const included = (id: string) => !id || before.includes(id)
  for (const clue of p.clues)
    if (included(clue.chapterId) && (!clue.resolvedId || !included(clue.resolvedId)))
      report.push({
        title: '未收伏笔 · ' + clue.title,
        quote: clue.quote,
        why: clue.note,
        chapter: clue.chapterId,
      })
  for (const e of p.events.filter(
    (e) => included(e.chapterId) && ordered(p, at, e.chapterId, e.time) === true,
  )) {
    const ch = p.chapters.find((c) => c.id === e.chapterId)
    if (e.quote && ch && !ch.deferred && !ch.text.includes(e.quote))
      report.push({
        title: '原文待核对 · ' + e.title,
        quote: e.quote,
        why: '原文中未找到摘录',
        chapter: e.chapterId,
      })
    const other = p.events.find(
      (v) =>
        v !== e &&
        v.personId === e.personId &&
        v.field &&
        v.field === e.field &&
        v.value !== e.value &&
        included(v.chapterId) &&
        ordered(p, at, v.chapterId, v.time) === true &&
        (v.time ?? p.chapters.find((c) => c.id === v.chapterId)?.day) !== undefined &&
        (v.time ?? p.chapters.find((c) => c.id === v.chapterId)?.day) === (e.time ?? ch?.day),
    )
    if (other && e.id < other.id)
      report.push({
        title: '同一时间有不同记录 · ' + e.field,
        quote: e.quote,
        why: e.value + ' / ' + other.value,
        chapter: e.chapterId,
      })
  }
  for (const q of p.people.filter((q) => at.people.includes(q.id))) {
    const entries = facts(p, at, q.id).result
    for (const row of at.text.split('\n')) {
      if (!row.includes(q.name)) continue
      const skill = row.match(/(?:施展|使出|发动|使用)[「『“]([^」』”]{1,30})[」』”]/)?.[1]
      if (skill && ![...entries].some(([k, v]) => /技能|能力/.test(k) && v.value.includes(skill)))
        report.push({
          title: '技能待核对 · ' + skill,
          quote: row,
          chapter: at.id,
          why: '当前时间的能力记录中未找到这项技能。',
        })
    }
  }
  return report
}
