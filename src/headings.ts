import { locale } from './i18n'
import { serial } from './story'

// Suppress a generated prefix when an imported manuscript already has one.
export function chapterHeading(title: string, number: number, separator = ' ') {
  if (/^(第[^ ]{1,8}[章回节]|序$)/u.test(title)) return title
  if (locale === 'en') {
    if (/^(?:ch\.?|chapter)\s+\d+\b/i.test(title)) return title
    return title ? 'Ch. ' + number + '  ' + title : 'Chapter ' + number
  }
  return '第' + serial(number) + '章' + (title ? separator + title : '')
}

export function volumeHeading(title: string, number: number) {
  if (locale === 'en') {
    if (/^第.{1,6}卷$/u.test(title)) return 'Volume ' + number
    if (/^(?:vol\.?|volume)\s+\d+\b/i.test(title)) return title
    return 'Vol. ' + number + (title ? '  ' + title : '')
  }
  return /^第.{1,6}卷/.test(title) ? title : '第' + serial(number) + '卷　' + title
}
