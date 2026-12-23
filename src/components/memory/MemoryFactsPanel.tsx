import { useCallback, useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { findFactConflicts, type FactConflict } from '../../core/knowledge/conflicts.js'
import { knowledgeScopeOfSession, loadKnowledgeSnapshot } from '../../core/knowledge/store.js'
import type { KnowledgeSnapshot } from '../../core/knowledge/types.js'
import { Button } from '../base/Button.js'
import { MemoryFactsDialog } from './MemoryFactsDialog.js'
import styles from './MemoryFactsPanel.module.css'

/**
 * 记忆审计的入口卡片：只显示数量与冲突提示，具体内容放在独立窗口里管理
 * （一条记忆一张卡，可编辑/失效/删除）。
 */
export const MemoryFactsPanel = ({
  sessionId,
  version = 0,
}: {
  sessionId: string
  /** 外部改过记忆（清空/重建/整理）时自增，触发重新加载 */
  version?: number
}) => {
  const t = useTranslate()
  const [snapshot, setSnapshot] = useState<KnowledgeSnapshot | null>(null)
  const [conflicts, setConflicts] = useState<FactConflict[]>([])
  const [open, setOpen] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await loadKnowledgeSnapshot(knowledgeScopeOfSession(sessionId))
      setSnapshot(data)
      setConflicts(findFactConflicts(data.facts))
    } catch {
      setSnapshot(null)
      setConflicts([])
    }
  }, [sessionId])

  useEffect(() => {
    void load()
  }, [load, version])

  if (!snapshot) {
    return null
  }
  const activeFacts = snapshot.facts.filter((fact) => !fact.validTo).length
  const total = snapshot.facts.length + snapshot.events.length + snapshot.anchors.length
  return (
    <section className={styles.section}>
      <div className={styles.head}>
        <span className={styles.title}>{t('memoryFactsTitle')}</span>
        <span className={styles.counts}>
          {t('memoryFactsCounts', {
            facts: activeFacts,
            events: snapshot.events.length,
            anchors: snapshot.anchors.length,
          })}
        </span>
      </div>
      {total === 0 ? <p className={styles.empty}>{t('memoryFactsEmpty')}</p> : null}
      {conflicts.length > 0 ? (
        <p className={styles.hint}>{t('memoryFactsConflictCount', { count: conflicts.length })}</p>
      ) : null}
      <div className={styles.actions}>
        <Button size="s" variant="outlined" onClick={() => setOpen(true)}>
          {t('memoryFactsManage')}
        </Button>
      </div>
      {open ? (
        <MemoryFactsDialog
          sessionId={sessionId}
          onClose={() => {
            setOpen(false)
            void load()
          }}
        />
      ) : null}
    </section>
  )
}
