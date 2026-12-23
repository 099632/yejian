import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { loadPack, loadSave } from '../../services/world/store.js'
import type { WorldPack } from '../../core/world/types.js'
import type { Session } from '../../services/chat/types.js'
import styles from './WorldOpening.module.css'

/** 新开一局时的开场白：世界包里的 opening，只在还没有对话时显示 */
export const WorldOpening = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const [pack, setPack] = useState<WorldPack | null>(null)

  useEffect(() => {
    const saveId = session.worldSaveId
    if (!saveId) {
      return
    }
    let alive = true
    void (async () => {
      const save = await loadSave(saveId)
      if (!alive || !save) {
        return
      }
      const loaded = await loadPack(save.packId)
      if (alive) {
        setPack(loaded ?? null)
      }
    })()
    return () => {
      alive = false
    }
  }, [session.worldSaveId])

  const opening = pack?.rules.opening?.trim()
  if (!opening) {
    return null
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.card}>
        <div className={styles.title}>{t('worldOpeningTitle')}</div>
        {opening
          .split(/\n{2,}/)
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line, index) => (
            <p key={index} className={styles.text}>
              {line}
            </p>
          ))}
        <div className={styles.hint}>{t('worldOpeningHint')}</div>
      </div>
    </div>
  )
}
