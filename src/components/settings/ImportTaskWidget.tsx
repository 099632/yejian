import { useEffect } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { IconChevronDownOutline14, IconChevronRightOutline14, IconWarningOutline16 } from '../base/icons.js'
import { useImportTask } from './importTask.js'
import styles from './ImportTaskWidget.module.css'

/** 导入进度悬浮窗：可收起成小胶囊，导入时仍能继续查看设置/主页。 */
export const ImportTaskWidget = () => {
  const t = useTranslate()
  const task = useImportTask()
  const bytesPercent =
    task.bytesTotal > 0 ? Math.min(100, Math.round((task.bytesDone / task.bytesTotal) * 100)) : null
  const sessionPercent = task.total
    ? Math.min(100, Math.round((task.done / task.total) * 100))
    : null
  const percent = task.phase === 'importing' ? (bytesPercent ?? sessionPercent ?? 0) : 0
  const scanningPercent =
    task.phase === 'scanning' && task.bytesTotal > 0
      ? Math.min(100, Math.round((task.bytesDone / task.bytesTotal) * 100))
      : null

  useEffect(() => {
    if (task.phase !== 'done') {
      return
    }
    const timer = setTimeout(() => useImportTask.getState().hide(), 8000)
    return () => clearTimeout(timer)
  }, [task.phase])

  if (task.phase === 'idle') {
    return null
  }
  if (task.collapsed) {
    return (
      <button
        type="button"
        className={styles.pill}
        onClick={() => task.setCollapsed(false)}
        aria-label={t('importTaskExpand')}
      >
        {task.phase === 'error' ? <IconWarningOutline16 /> : <span className={styles.spinner} />}
        <span>
          {task.phase === 'done'
            ? t('importTaskDoneShort', { count: task.done })
            : task.phase === 'error'
              ? t('importTaskFailedShort')
              : t('importTaskPercent', { percent })}
        </span>
        <IconChevronRightOutline14 />
      </button>
    )
  }
  return (
    <div className={styles.card} role="status">
      <div className={styles.head}>
        <span className={styles.title}>
          {task.phase === 'scanning'
            ? t('importTaskScanning')
            : task.phase === 'done'
              ? t('importTaskDone', { count: task.done })
              : task.phase === 'error'
                ? t('importTaskFailed')
                : t('importTaskImporting')}
        </span>
        <button
          type="button"
          className={styles.collapse}
          onClick={() => task.setCollapsed(true)}
          aria-label={t('importTaskCollapse')}
        >
          <IconChevronDownOutline14 />
        </button>
      </div>
      {task.phase === 'error' ? (
        <p className={styles.message}>{task.message || t('importTaskFailedShort')}</p>
      ) : (
        <>
          <div className={styles.track}>
            <div
              className={
                task.phase === 'scanning' && scanningPercent === null
                  ? styles.indeterminate
                  : styles.fill
              }
              style={
                task.phase === 'scanning' && scanningPercent === null
                  ? undefined
                  : { width: `${task.phase === 'scanning' ? (scanningPercent ?? 0) : percent}%` }
              }
            />
          </div>
          <p className={styles.meta}>
            {task.phase === 'done'
              ? t('importTaskDoneHint')
              : task.phase === 'scanning'
                ? scanningPercent === null
                  ? t('importTaskScanningHint')
                  : t('importTaskScanPercent', { percent: scanningPercent })
                : t('importTaskMeta', {
                    done: task.done,
                    total: task.total ?? '?',
                    files: task.files,
                    percent,
                  })}
          </p>
        </>
      )}
      {task.phase === 'done' || task.phase === 'error' ? (
        <button type="button" className={styles.close} onClick={task.hide}>
          {t('close')}
        </button>
      ) : null}
    </div>
  )
}
