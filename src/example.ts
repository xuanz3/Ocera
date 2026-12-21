import { type Project } from './types'
import { samplePlanet } from './geography'
import { chapter } from './story'
export function example(): Project {
  const b = 'harbor'
  const people = [
    {
      id: 'a',
      name: '林雾',
      role: '主角',
      bio: '在旧书店修复古籍的年轻人。离开故乡七年，因一封没有寄件人的信再度踏上雾港。',
      avatar: '/images/lin.webp',
      aliases: '小雾',
      profile: [
        { group: '剧情与创作', label: '短期目标', value: '趁退潮赶到旧码头，找找父亲提过的石阶。' },
        {
          group: '性格与心理',
          label: '害怕失去什么',
          value: '她怕父亲的笔迹消失，修书时连改错的墨迹都舍不得擦。',
        },
        { group: '日常与偏好', label: '象征物', value: '一张过期七年的船票，夹在潮湿的航海日志里。' },
      ],
    },
    {
      id: 'b',
      name: '沈屿',
      role: '守塔人',
      bio: '北岬最后一任守塔人。他总是随身带着一枚停在四点十七分的怀表。',
      avatar: '/images/shen.webp',
      profile: [
        { group: '形象与声音', label: '习惯动作', value: '被问及旧事时，拇指会反复摩挲铜灯上的刻痕。' },
        { group: '武器与资产', label: '随身物品', value: '怀表停在四点十七分，他每晚仍给它上一次发条。' },
      ],
    },
    {
      id: 'c',
      name: '许姨',
      role: '旅店老板',
      bio: '旧码头边的旅店主人，记得每个在雾港错过末班船的人。',
      avatar: '/images/xu.webp',
    },
  ]
  const places = [
    {
      id: 'bay',
      name: '雾港码头',
      bio: '北岬的入口。入秋之后，末班渡轮在日落前离岸。',
      x: 31,
      y: 62,
      image: '/images/harbor.webp',
    },
    {
      id: 'tower',
      name: '北岬灯塔',
      bio: '废弃多年的白色灯塔，位于港口北端的孤崖。',
      x: 31.00385,
      y: 61.9926,
      mapKind: '地标',
      heightM: 38,
      image: '/images/lighthouse.webp',
    },
    {
      id: 'inn',
      name: '海盐旅店',
      bio: '许姨的旅店。二楼尽头的客房正对灯塔。',
      x: 31.00095,
      y: 61.99898,
      mapKind: '地标',
      heightM: 12,
    },
  ]
  const text = `渡轮靠岸的时候，雾还没有散。

林雾站在甲板上，看着那座熟悉的白色灯塔一点一点从雾里浮出来。七年过去了，它仍旧站在北岬的尽头，像一枚被人遗忘在海岸线上的旧图钉。

她把手伸进大衣口袋，指尖碰到了信封坚硬的边角。那封信没有署名，背面只用蓝黑色的墨水写了一行字。

「在灯塔熄灭之前，回到雾港。」

码头上零零散散地站着几个人。卖鱼的老伯正弯腰收拾渔网，远处的杂货铺刚刚卸下第一块门板。海风裹着潮湿的咸味，吹得她有些睁不开眼。

“林雾。”

她循声望去。沈屿站在栈桥的另一端，穿着一件洗得发白的深蓝色外套，手里提着一盏小小的铜灯。

“你怎么知道我今天回来？”

沈屿没有回答。他低下头，拇指缓缓擦过铜灯上斑驳的划痕，像是在辨认一道很久以前留下的刻度。

“有人让我把这个交给你。”

一枚黄铜钥匙落进她的掌心，齿口缠着半截褪色的红线。林雾认得这把钥匙。小时候，父亲总把它挂在阁楼那扇蓝色的窗下。

她抬头看向北岬。浓雾里，一束微弱的光扫过海面，停了短短一瞬，又悄无声息地消失了。

她忽然想起，信封上的邮戳，印的是明天的日期。`
  const chapters = [
    [
      '无名信笺',
      '旧书店打烊前，林雾在一本潮湿的航海日志里发现了一封写给自己的信。\n\n信封上画着一只衔着月亮的海鸥。她把日志翻到末页，那里夹着一张已经过期七年的船票。',
      '林雾收到匿名来信，决定踏上归途。',
      'a',
      '',
    ],
    [
      '末班渡轮',
      '售票厅里没有钟。\n\n“还赶得上吗？”林雾把船票放在柜台上。玻璃窗后的人只看了一眼，便把一张新的船票推了出来。',
      '一张过期的船票换来今天的船位。',
      'a',
      '',
    ],
    [
      '潮声渐近',
      '海面起了一层薄雾。林雾靠在舷窗边，从日志扉页读到父亲的笔迹。\n\n“退潮时，记得看看石阶。”',
      '渡轮接近港口，发现父亲留下的线索。',
      'a',
      'bay',
    ],
    ['雾港重逢', text, '林雾重返雾港，在码头遇见沈屿，接过阁楼的钥匙。', 'a,b', 'bay'],
    [
      '旧日旅店',
      '许姨把一串旧木牌挂上墙，又将最上面那块取下来，放在林雾面前。\n\n“还是二楼那间，床单今早刚换过。”',
      '在旅店寻找寄信人的踪迹。',
      'a,c',
      'inn',
    ],
    [
      '北岬的灯火',
      '去往灯塔的小路比记忆中更长。\n\n沈屿走在前面，铜灯随着脚步轻晃。',
      '前往北岬。',
      'a,b',
      'tower',
    ],
    ['退潮以后', '天亮之前，石阶露出了海面。', '潮水退去，发现入口。', 'a', 'tower'],
    [
      '阁楼上的海',
      '阁楼墙上挂着一幅未完成的海图。林雾伸出手，指尖沾上了一点新鲜的蓝色颜料。',
      '找到新的海图。',
      'a',
      'tower',
    ],
  ].map(([title, body, outline, cast, placeId], i) => ({
    ...chapter(b, title, i < 6 ? '潮汐来信' : '失落的海图', body.replaceAll('\n\n', '\n')),
    id: 'ch' + (i + 1),
    day: i + 1,
    time: '秋月 ' + (i + 1) + ' 日',
    outline,
    people: cast.split(','),
    placeId,
  }))
  return {
    id: 'mist-demo',
    atlas: {
      planet: { name: '潮汐星', circumference: 40075 },
      paths: samplePlanet(),
      pins: [],
      links: [],
      entries: [],
    },
    books: [{ id: b, title: '雾港来信' }],
    name: '雾港群岛',
    people,
    places,
    cover: '/images/lighthouse.webp',
    chapters,
    modified: Date.now(),
    relations: [
      { id: 'rel1', a: 'a', b: 'b', label: '儿时挚友', chapterId: 'ch4' },
      { id: 'rel2', a: 'a', b: 'c', label: '故交' },
    ],
    events: [
      {
        id: 'ev1',
        title: '收到一封来信',
        chapterId: 'ch1',
        personId: 'a',
        field: '目标',
        value: '查清寄信人',
        quote: '一封写给自己的信',
        reveals: [
          { personId: '', chapterId: 'ch1' },
          { personId: 'a', chapterId: 'ch1' },
        ],
      },
      {
        id: 'ev2',
        title: '重回雾港',
        chapterId: 'ch4',
        personId: 'a',
        field: '持有物',
        value: '黄铜钥匙',
        quote: '一枚黄铜钥匙落进她的掌心',
        reveals: [
          { personId: '', chapterId: 'ch4' },
          { personId: 'a', chapterId: 'ch4' },
          { personId: 'b', chapterId: 'ch4' },
        ],
      },
      {
        id: 'ev3',
        title: '拿到海图',
        chapterId: 'ch8',
        personId: 'a',
        field: '持有物',
        value: '阁楼的海图',
        quote: '一幅未完成的海图',
        reveals: [
          { personId: '', chapterId: 'ch8' },
          { personId: 'a', chapterId: 'ch8' },
        ],
      },
    ],
    clues: [
      {
        id: 'cl1',
        title: '没有署名的信',
        chapterId: 'ch1',
        quote: '一封写给自己的信',
        note: '那只海鸥与父亲的日志是否有关？',
      },
      {
        id: 'cl2',
        title: '明天的邮戳',
        chapterId: 'ch4',
        quote: '信封上的邮戳，印的是明天的日期',
        note: '时间错位的第一次暗示。',
      },
    ],
  }
}
