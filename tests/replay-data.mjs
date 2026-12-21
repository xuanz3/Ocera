export function sample() {
  const books = [
    { id: 'a', title: '海上' },
    { id: 'b', title: '外传' },
    { id: 'empty', title: '空白' },
  ]
  const chapters = ['序曲', '隐瞒的章节标题', '转折', '未来章节名', '已删章节', '外传首章'].map((title, i) => ({
    id: 'c' + i,
    title,
    day: i === 3 ? -20 : i,
    text: '',
    bookId: i === 5 ? 'b' : 'a',
    people: i === 3 ? ['new'] : ['h', 'w'],
    deleted: i === 4 ? 1 : undefined,
  }))
  const people = [
    { id: 'h', name: '船长' },
    { id: 'w', name: '见证人' },
    { id: 'new', name: '未来角色' },
  ]
  const event = (id, chapterId, title, value, reveals) => ({
    id,
    chapterId,
    title,
    field: '身份',
    value,
    personId: 'h',
    quote: '内部引句',
    reveals,
  })
  const events = [
    event('1', 'c0', '登船', '水手', [
      { personId: '', chapterId: 'c0' },
      { personId: 'w', chapterId: 'c0' },
    ]),
    event('2', 'c1', '隐藏情节', '侦探', [
      { personId: 'w', chapterId: 'c1' },
      { personId: '', chapterId: 'c2' },
    ]),
    { ...event('3', 'c1', '作者机密', '真相', []), field: '秘密字段' },
    event('4', 'c3', '未来事件', '卧底', [{ personId: 'w', chapterId: 'c1' }]),
    event('5', 'c4', '已删事件', '海盗'),
    event('6', 'c5', '外传事件', '渔民'),
    event('7', '', '无来源', '不明'),
  ]
  return { p: { books, chapters, people, events }, at: chapters[1] }
}
