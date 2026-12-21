export const languages = { 'zh-CN': '简体中文', 'zh-TW': '繁體中文', en: 'English', ja: '日本語', ko: '한국어' }
function pref(key: string) {
  try {
    return localStorage.getItem('ocera:' + key) || ''
  } catch {
    return ''
  }
}
const setting = pref('locale')
export const locale = Object.hasOwn(languages, setting) ? (setting as keyof typeof languages) : 'zh-CN'
document.documentElement.lang = locale
if (pref('lite') === '1') document.documentElement.dataset.lite = 'true'
const dir = pref('text-direction')
export const writingDir = dir === 'ltr' || dir === 'rtl' ? dir : 'auto'
document.documentElement.dataset.direction = writingDir
const lexicon: Record<string, string> = {}
export const t = (label: string) => (Object.hasOwn(lexicon, label) ? lexicon[label] : label)
export async function translations() {
  if (locale === 'zh-CN') return
  const files = {
    en: () => import('./locales/en.json'),
    ja: () => import('./locales/ja.json'),
    ko: () => import('./locales/ko.json'),
    'zh-TW': () => import('./locales/zh-TW.json'),
  }
  Object.assign(lexicon, (await files[locale]()).default)
}
