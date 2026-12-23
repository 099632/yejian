/** 「该备份了」提醒：超过 7 天没有导出过备份就提醒一次，可稍后 3 天。 */
const LAST_BACKUP_KEY = 'yejian:last-backup-at'
const SNOOZE_KEY = 'yejian:backup-reminder-snooze'
const WEEK = 7 * 24 * 60 * 60 * 1000

const readNumber = (key: string): number => {
  try {
    const value = Number(localStorage.getItem(key) ?? '0')
    return Number.isFinite(value) ? value : 0
  } catch {
    return 0
  }
}

export const markUserBackupDone = () => {
  try {
    localStorage.setItem(LAST_BACKUP_KEY, String(Date.now()))
    localStorage.removeItem(SNOOZE_KEY)
  } catch {
    // 忽略
  }
  try {
    window.dispatchEvent(new Event('yejian:backup-done'))
  } catch {
    // 忽略
  }
}

export const snoozeBackupReminder = (days = 3) => {
  try {
    localStorage.setItem(SNOOZE_KEY, String(Date.now() + days * 24 * 60 * 60 * 1000))
  } catch {
    // 忽略
  }
}

/** oldestSessionAt：最早一条会话的时间，没有导出记录时用它当起算点 */
export const backupReminderDue = (oldestSessionAt: number | undefined): boolean => {
  if (oldestSessionAt === undefined) {
    return false
  }
  const now = Date.now()
  if (now < readNumber(SNOOZE_KEY)) {
    return false
  }
  const last = readNumber(LAST_BACKUP_KEY)
  const since = last > 0 ? last : oldestSessionAt
  return now - since >= WEEK
}

export const lastBackupAt = (): number => readNumber(LAST_BACKUP_KEY)
