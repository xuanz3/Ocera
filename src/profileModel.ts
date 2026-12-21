import type { ProfileField } from './types'

export type ProfileMode = '快速' | '标准' | '完整' | '已填'
export const profileLimits = { group: 40, label: 60, value: 4000, count: 600 }
function group(name: string, quick: string, standard: string, full: string) {
  const split = (s: string) => s.split(' ').filter(Boolean)
  const brief = split(quick)
  const usual = brief.concat(split(standard))
  return { name, 快速: brief, 标准: usual, 完整: usual.concat(split(full)) }
}
export const profileGroups = [
  group(
    '身份与生理',
    '实际年龄',
    '称号 种族 性别 籍贯 生日 外表年龄 身高 存活状态',
    '寿命 星座 血型 体重 惯用手 健康状况 出生地 国籍 民族 成长地 户籍 身份凭证 称谓偏好 命名来历 出生历法 出生时辰 生理周期 视力 听力 嗅觉 体温 心率 慢性病 旧伤 长期用药 体力极限 衰老规律 死亡时间 死因',
  ),
  group(
    '形象与声音',
    '习惯动作',
    '第一印象 发色 体型 标志穿搭 声线 口头禅',
    '脸型 肤色 眉形 眼型 瞳色 鼻形 唇形 牙齿 耳形 发型 胡须 妆容 非人特征 疤痕 胎记 刺青 手部特征 气味 配饰 鞋履 正式装 伪装 常见表情 姿态 步态 口音 语速 笑声 沉默时的表现 各时期立绘 三视图 语音参考',
  ),
  group(
    '性格与心理',
    '公开性格 害怕失去什么',
    '隐藏性格 优点 弱点 恐惧 创伤 执念 底线 内在矛盾 压力反应',
    '最在乎的人或事 自我评价 他人评价 初识时的误判 自卑来源 骄傲来源 孤独感 羞耻感 愧疚对象 愤怒诱因 嫉妒对象 安全感来源 依恋方式 亲密边界 防御机制 自我安慰方式 失控表现 求助方式 道歉方式 说谎破绽 对失败的反应 被背叛后的反应 获得赞美时的反应 梦魇 行动冲动 犹豫的时刻',
  ),
  group(
    '三观与选择',
    '愿意牺牲什么',
    '信仰 价值排序 善恶观 信念改变的条件',
    '世界观 人生观 价值观 生死观 爱情观 家庭观 金钱观 权力观 自由观 荣誉观 公平观 承诺的分量 责任归属 对命运的态度 对传统的态度 对规则的态度 对陌生人的态度 对异族的态度 对强者的态度 对弱者的态度 对复仇的看法 对宽恕的看法 不可饶恕的事 可接受的谎言 禁忌 道德盲点 双重标准 破例的理由 决策依据 最后悔的决定 最骄傲的选择 理想的世界',
  ),
  group(
    '家庭与社会',
    '职业',
    '家庭氛围 童年 教育 阵营 阶层 财富 债务 家族秘密',
    '血缘 收养经历 家谱 家族起源 家族传统 监护人 父母 手足 伴侣 子女 师长 挚友 宿敌 竞争者 保护对象 恩人 童年住处 求学经历 首份工作 社会职责 所属组织 组织地位 政治立场 人脉 声望 民间传言 收入来源 经济负担 法律地位 社会偏见',
  ),
  group(
    '日常与偏好',
    '象征物',
    '爱好 厌恶 饮食 作息 住所 常去地点',
    '过敏 喜爱的食物 忌口 常喝的饮料 厨艺 早晨习惯 睡前习惯 睡眠质量 独处方式 社交方式 房间陈设 生活习惯 通勤方式 消费习惯 收藏 代表色 主题曲 喜欢的季节 喜欢的天气 喜欢的动物 偏爱气味 阅读偏好 音乐品味 游戏偏好 节日仪式 书写习惯 字迹 常用语言 通信习惯 休息日安排 想去的地方',
  ),
  group(
    '技能',
    '核心技能',
    '来源 等级 触发条件 效果 代价 克制',
    '技能树 天赋 训练方法 修习时长 指导者 前置能力 所需装备 施展动作 咏唱词 生效对象 范围 消耗 持续时间 冷却时间 使用次数 失败条件 失控后果 环境限制 显现特征 中断方法 恢复方式 协同技能 禁用场合 熟练度 战斗风格 非战斗用途 进化条件 进化形态 获得章节 失去章节',
  ),
  group(
    '武器与资产',
    '随身物品',
    '主要武器 来历 能力 限制 持有状态',
    '材质 尺寸 重量 制作人 制造年代 铭文 外观 形态 变形条件 操作方式 核心部件 能源 弹药 耐久 保养方式 修理成本 存放地点 解锁条件 估价 情感价值 历任持有者 转让记录 遗失记录 损毁记录 修复记录 不动产 交通工具 契约 文书 继承权 共有资产',
  ),
  group(
    '剧情与创作',
    '短期目标 秘密',
    '长期目标 关键经历 当前位置 当前情绪 误解 转折点 成长轨迹 结局',
    '叙事视角 叙事功能 首次登场 最后出场 开篇处境 行动动机 真正需要 阻碍 利害关系 内心谎言 角色弧线 引发事件 不可逆的选择 最低谷 高潮行动 伏笔 揭秘时机 未兑现的承诺 认知盲区 关键台词 视角禁区 对照角色 退场方式 支线结局 设计灵感 历代版本 画师 约稿记录 授权记录 待核对事项',
  ),
]
export const profileTotal = profileGroups.reduce((count, g) => count + g.完整.length, 0)
export const profileHints = new Map(
  Object.entries({
    实际年龄: '故事开场时几岁？若跨越多年，可写明纪年。',
    习惯动作: '不写名字，读者能凭哪个动作认出这个人？',
    公开性格: '第一次见面时，旁人会用哪句话描述这个人？',
    害怕失去什么: '如果明天就要失去它，今晚会做什么？',
    愿意牺牲什么: '为守住最重要的东西，能付出怎样的代价？',
    职业: '这份工作让角色注意到哪些旁人容易忽略的细节？',
    象征物: '哪个物件会反复出现？最后一次出现时有何变化？',
    核心技能: '在哪个场面能派上用场，又会在哪里失效？',
    随身物品: '出门再匆忙也要带上什么？',
    短期目标: '下一场戏里，角色想得到什么？谁会阻拦？',
    秘密: '瞒着谁？谁最可能先察觉？',
    误解: '角色相信的哪件事，读者知道另有隐情？',
    结局: '回到开场的困境，角色会做出什么不同选择？',
  }),
)
export function sameField(a: Pick<ProfileField, 'group' | 'label'>, b: Pick<ProfileField, 'group' | 'label'>) {
  return a.group === b.group && a.label === b.label
}
export function putProfile(rows: ProfileField[], field: ProfileField) {
  const i = rows.findIndex((row) => sameField(row, field))
  if (!field.value.trim()) return rows.filter((_, j) => j !== i)
  if (i < 0) return [...rows, field]
  return rows.map((row, j) => (j === i ? field : row))
}
export function visibleProfile(rows: ProfileField[], mode: ProfileMode, query = '') {
  const q = query.trim().toLowerCase()
  const groups = new Map<string, Map<string, string>>()
  for (const g of profileGroups) {
    const names = mode === '已填' ? [] : g[q ? '完整' : mode]
    groups.set(g.name, new Map(names.map((label) => [label, ''])))
  }
  for (const field of rows) {
    const known = profileGroups.find((g) => g.name === field.group)
    if (!q && mode !== '已填' && known?.完整.includes(field.label) && !known[mode].includes(field.label))
      continue
    if (!groups.has(field.group)) groups.set(field.group, new Map())
    groups.get(field.group)!.set(field.label, field.value)
  }
  return Array.from(groups, ([name, fields]) => ({
    name,
    items: Array.from(fields, ([label, value]) => ({ label, value, group: name })).filter(
      ({ label, value }) => !q || [name, label, value].some((text) => text.toLowerCase().includes(q)),
    ),
  })).filter((g) => g.items.length)
}
