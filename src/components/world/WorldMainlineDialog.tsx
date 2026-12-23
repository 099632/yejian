import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { ensureApiKey } from '../settings/settingsDialogState.js'
import { useWorldStore } from '../../services/world/worldStore.js'
import { generateMainline } from '../../services/world/mainline.js'
import type { WorldHook, WorldPack } from '../../core/world/types.js'
import styles from './WorldPackEditor.module.css'

/** AI 编剧：生成 flag 串联的主线节点，预览后追加进世界包 */
export const WorldMainlineDialog = ({
  pack,
  open,
  onClose,
}: {
  pack: WorldPack
  open: boolean
  onClose: () => void
}) => {
  const t = useTranslate()
  const updatePack = useWorldStore((state) => state.updatePack)
  const [count, setCount] = useState(12)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [hooks, setHooks] = useState<WorldHook[]>([])
  const [error, setError] = useState('')

  if (!open) {
    return null
  }

  const generate = async () => {
    if (!ensureApiKey()) {
      setError(t('worldAiMainlineNeedKey'))
      return
    }
    setBusy(true)
    setError('')
    setHooks([])
    try {
      const result = await generateMainline(pack, count)
      if (result.errors.length > 0) {
        setError(result.errors.join('；'))
        return
      }
      setHooks(result.hooks)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    if (hooks.length === 0) {
      return
    }
    setSaving(true)
    try {
      await updatePack(pack.id, { hooks: [...(pack.hooks ?? []), ...hooks] })
      showToast({ key: 'worldAiMainlineSaved', params: { count: hooks.length } })
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={t('worldAiMainlineTitle')}
      closable
      onClose={onClose}
      className={styles.modal}
      footer={
        <>
          <Button variant="outlined" size="m" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button size="m" disabled={saving || hooks.length === 0} onClick={() => void save()}>
            {saving
              ? t('worldAiMainlineSaving')
              : t('worldAiMainlineSave', { count: hooks.length })}
          </Button>
        </>
      }
    >
      <p className={styles.hint}>{t('worldAiMainlineHint')}</p>
      <div className={styles.row}>
        <label className={styles.field}>
          <span>{t('worldAiMainlineCount')}</span>
          <select value={count} onChange={(event) => setCount(Number(event.target.value))}>
            {[8, 12, 16, 20, 24].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <Button size="s" variant="outlined" disabled={busy} onClick={() => void generate()}>
          {busy ? t('worldAiMainlineBusy') : t('worldAiMainlineGenerate')}
        </Button>
      </div>
      {error ? <div className={styles.error}>{error}</div> : null}
      {hooks.length > 0 ? (
        <div className={styles.form}>
          <div className={styles.hint}>{t('worldAiMainlinePreview', { count: hooks.length })}</div>
          {hooks.map((hook, index) => (
            <div key={hook.id} className={styles.item}>
              <div className={styles.itemHead}>
                <span className={styles.itemTitle}>
                  {index + 1}. {hook.title}
                </span>
              </div>
              <p className={styles.hint}>{hook.narrative.brief}</p>
              <p className={styles.hint}>
                {hook.trigger.week ? `week ${hook.trigger.week} · ` : ''}
                {hook.trigger.slot ?? ''} {hook.trigger.location ?? ''}
              </p>
            </div>
          ))}
        </div>
      ) : null}
    </Modal>
  )
}
