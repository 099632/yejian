import { useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { extractSettingText, mergeSettingTexts } from '../../services/settingDocs.js'
import { ensureApiKey } from '../settings/settingsDialogState.js'
import { validateWorldPack } from '../../core/world/pack.js'
import { useWorldStore } from '../../services/world/worldStore.js'
import { docToWorldPackDraft } from '../../services/world/docImport.js'
import { analyzeWorldDoc, applyAiToPack, estimateWorldAi } from '../../services/world/batchAnalyze.js'
import type { WorldPack } from '../../core/world/types.js'
import styles from './WorldDocImportDialog.module.css'

type PickedDoc = { name: string; text: string }

const EXT = /\.(docx|txt|md|markdown)$/i

/** 从一份或多份 Word / TXT / Markdown 设定文档拆世界包：默认合并为一个世界。 */
export const WorldDocImportDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const t = useTranslate()
  const importPack = useWorldStore((state) => state.importPack)
  const inputRef = useRef<HTMLInputElement>(null)
  const [docs, setDocs] = useState<PickedDoc[]>([])
  const [drafts, setDrafts] = useState<WorldPack[]>([])
  const [separate, setSeparate] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [importing, setImporting] = useState(false)
  const [aiAssist, setAiAssist] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [aiProgress, setAiProgress] = useState<{ done: number; total: number } | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  if (!open) {
    return null
  }

  const totalChars = docs.reduce((sum, doc) => sum + doc.text.length, 0)
  const aiEstimate = estimateWorldAi(totalChars)

  const reset = () => {
    setDocs([])
    setDrafts([])
    setSeparate(false)
    setErrors([])
    setBusy(false)
    setImporting(false)
    setAnalyzing(false)
    setAiProgress(null)
    setAiAssist(false)
    abortRef.current?.abort()
    abortRef.current = null
    if (inputRef.current) {
      inputRef.current.value = ''
    }
  }

  const pick = async (files: File[]) => {
    setErrors([])
    setDrafts([])
    const picked: PickedDoc[] = []
    const problems: string[] = []
    for (const file of files) {
      const lower = file.name.toLowerCase()
      if (lower.endsWith('.doc') && !lower.endsWith('.docx')) {
        problems.push(`${file.name}：${t('worldDocDocUnsupported')}`)
        continue
      }
      if (!EXT.test(lower)) {
        problems.push(`${file.name}：${t('worldDocUnsupported')}`)
        continue
      }
      try {
        const text = await extractSettingText(file)
        if (!text.trim()) {
          problems.push(`${file.name}：${t('worldDocEmpty')}`)
          continue
        }
        picked.push({ name: file.name, text })
      } catch (error) {
        problems.push(`${file.name}：${error instanceof Error ? error.message : String(error)}`)
      }
    }
    setDocs(picked)
    setErrors(problems)
  }

  const buildDrafts = (): WorldPack[] | null => {
    if (docs.length === 0) {
      setErrors([t('worldDocNeedFile')])
      return null
    }
    const created = separate
      ? docs.map((doc) => docToWorldPackDraft(doc.text, doc.name))
      : [docToWorldPackDraft(docs, docs[0]?.name)]
    const next: WorldPack[] = []
    const problems: string[] = []
    for (const pack of created) {
      const result = validateWorldPack(pack)
      if (!result.ok || !result.pack) {
        problems.push(...result.errors)
      } else {
        next.push(result.pack)
      }
    }
    if (problems.length > 0) {
      setErrors(problems)
      return null
    }
    return next
  }

  const offline = () => {
    const next = buildDrafts()
    if (!next) {
      return
    }
    setErrors([])
    setDrafts(next)
  }

  const ai = async () => {
    if (!aiAssist) {
      setErrors([t('worldDocAiNeedAssist')])
      return
    }
    if (docs.length === 0) {
      setErrors([t('worldDocNeedFile')])
      return
    }
    if (separate) {
      setErrors([t('worldDocAiMergeOnly')])
      return
    }
    if (!ensureApiKey()) {
      setErrors([t('worldDocNeedKey')])
      return
    }
    // 先保留离线结果做兜底：AI 中途失败/取消也不会白导
    let base = drafts
    if (base.length === 0) {
      const created = buildDrafts()
      if (!created) {
        return
      }
      base = created
      setDrafts(created)
    }
    const controller = new AbortController()
    abortRef.current = controller
    setAnalyzing(true)
    setAiProgress(null)
    setErrors([])
    try {
      const text = mergeSettingTexts(docs).text
      const result = await analyzeWorldDoc(text, {
        signal: controller.signal,
        onProgress: (done, total) => setAiProgress({ done, total }),
      })
      const merged = applyAiToPack(base[0] as WorldPack, result)
      const validated = validateWorldPack(merged)
      if (validated.ok && validated.pack) {
        setDrafts([validated.pack])
        showToast(
          t('worldDocAiDone', {
            cast: merged.cast.length,
            locations: merged.locations.length,
            lore: merged.lore?.length ?? 0,
          })
        )
      } else {
        setErrors(validated.errors)
      }
    } catch (error) {
      if (controller.signal.aborted) {
        setErrors([t('worldDocAiPartial')])
      } else {
        setErrors([error instanceof Error ? error.message : String(error)])
      }
    } finally {
      setAnalyzing(false)
      setAiProgress(null)
      abortRef.current = null
    }
  }

  const doImport = async () => {
    if (drafts.length === 0) {
      return
    }
    setImporting(true)
    const problems: string[] = []
    let imported = 0
    for (const draft of drafts) {
      const result = await importPack(draft)
      if (result.ok) {
        imported += 1
      } else {
        problems.push(...result.errors)
      }
    }
    setImporting(false)
    if (problems.length > 0) {
      setErrors(problems)
      return
    }
    showToast(t('worldImportOk'))
    if (imported > 0) {
      reset()
      onClose()
    }
  }

  return (
    <Modal
      title={t('worldDocTitle')}
      closable
      onClose={() => {
        reset()
        onClose()
      }}
      footer={
        <>
          <Button
            size="m"
            variant="outlined"
            onClick={() => {
              reset()
              onClose()
            }}
          >
            {t('cancel')}
          </Button>
          <Button size="m" disabled={drafts.length === 0 || importing} onClick={() => void doImport()}>
            {t('worldDocImportAction')}
          </Button>
        </>
      }
    >
      <div className={styles.body}>
        <p className={styles.hint}>{t('worldDocHint')}</p>
        <p className={styles.hint}>{t('worldDocMergeNotice')}</p>
        <div className={styles.row}>
          <Button size="s" variant="outlined" onClick={() => inputRef.current?.click()}>
            {t('worldDocPick')}
          </Button>
          <Button
            size="s"
            variant={separate ? 'outlined' : 'primary'}
            onClick={() => {
              setSeparate(false)
              setDrafts([])
            }}
          >
            {t('worldDocModeMerge')}
          </Button>
          <Button
            size="s"
            variant={separate ? 'primary' : 'outlined'}
            onClick={() => {
              setSeparate(true)
              setDrafts([])
            }}
          >
            {t('worldDocModeSeparate')}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".docx,.txt,.md,.markdown"
            multiple
            hidden
            onChange={(event) => {
              const files = Array.from(event.target.files ?? [])
              if (files.length > 0) {
                void pick(files)
              }
            }}
          />
        </div>
        {docs.length > 0 ? (
          <>
            <div className={styles.meta}>
              {t('worldDocFiles', { count: docs.length, chars: totalChars })}
              {separate ? ` · ${t('worldDocSeparateCount', { count: docs.length })}` : ''}
            </div>
            <ul className={styles.fileList}>
              {docs.map((doc) => (
                <li key={doc.name}>
                  {doc.name} · {t('worldDocChars', { count: doc.text.length })}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <label className={styles.aiRow}>
          <input
            type="checkbox"
            checked={aiAssist}
            disabled={analyzing}
            onChange={(event) => setAiAssist(event.target.checked)}
          />
          <span>{t('worldDocAiAssist')}</span>
          {aiAssist && totalChars > 0 ? (
            <span className={styles.aiEstimate}>
              {t('worldDocAiEstimate', { cost: aiEstimate.cost, batches: aiEstimate.batches })}
            </span>
          ) : null}
        </label>
        <div className={styles.row}>
          <Button
            size="s"
            variant="outlined"
            disabled={busy || analyzing || docs.length === 0}
            onClick={offline}
          >
            {t('worldDocOffline')}
          </Button>
          <Button
            size="s"
            variant="outlined"
            disabled={busy || analyzing || docs.length === 0 || separate}
            onClick={() => void ai()}
          >
            {analyzing && aiProgress
              ? t('worldDocAiProgress', aiProgress)
              : busy
                ? t('worldDocAiBusy')
                : t('worldDocAi')}
          </Button>
          {analyzing ? (
            <Button size="s" variant="outlined" onClick={() => abortRef.current?.abort()}>
              {t('worldDocAiCancel')}
            </Button>
          ) : null}
        </div>
        {errors.length > 0 ? <div className={styles.error}>{errors.join('；')}</div> : null}
        {drafts.length > 0 ? (
          <div className={styles.preview}>
            <div className={styles.previewTitle}>{t('worldDocPreview')}</div>
            {drafts.map((draft) => (
              <div key={draft.id} className={styles.previewItem}>
                <div className={styles.previewName}>{draft.title}</div>
                <div className={styles.meta}>
                  {t('worldDocCast', { count: draft.cast.length })} ·{' '}
                  {t('worldDocLocations', { count: draft.locations.length })} ·{' '}
                  {t('worldDocLore', { count: draft.lore?.length ?? 0 })}
                </div>
                <p className={styles.previewText}>{draft.description}</p>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </Modal>
  )
}
