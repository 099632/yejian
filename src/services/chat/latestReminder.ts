import { getRegionName, provinces, type UserLocation } from '../location.js'
import type { Locale } from '../settings.js'
import { formatDate } from '../../utils/format.js'
import { translate } from '../../i18n/index.js'

const locationName = (location: UserLocation | null, locale: Locale): string => {
  if (!location) {
    return ''
  }
  if (location.region === 'CN' && locale === 'zh-CN') {
    const province = provinces.find((item) => item.code === location.province)
    const city = province?.cities.find((item) => item.code === location.city)
    return city?.name ?? province?.name ?? getRegionName('CN', locale)
  }
  return getRegionName(location.region, locale)
}

/** 模型约定的五项信息；日期与星期使用浏览器本地时区，避免 UTC 日期跨日。 */
export const createLatestReminder = (
  { locale, location }: { locale: Locale; location: UserLocation | null },
  now = new Date(),
  /**
   * 沉浸场景（角色扮演/叙述者）：只留日期、星期、语言。
   * 去掉地区与 Web——它们会被拼到最后一条 user 消息最前面，权重最高，
   * 现实地点漏进剧情会破坏沉浸，也会把模型的剧情时间往现实对齐。
   */
  compact = false
): string => {
  const parts = [
    formatDate(now),
    new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(now),
  ]
  if (!compact) {
    parts.push(locationName(location, locale), 'Web')
  }
  parts.push(translate('latestReminderLanguage'))
  return parts.join(',')
}
