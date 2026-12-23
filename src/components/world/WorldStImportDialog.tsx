import { useMemo, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { parseCardFile, type CharacterCard } from '../../services/cards.js'
import { parseWorldbook, type WorldBook } from '../../services/worldbookFormat.js'
import { buildStCompletionPrompt, buildWorldPackFromSt } from '../../services/world/stImport.js'
import { parseWorldDocReply } from '../../services/world/docImport.js'
import { runStreamText } from '../../services/ai/streamText.js'
import { ensureApiKey } from '../settings/settingsDialogState.js'
import { validateWorldPack } from '../../core/world/pack.js'
import type { WorldPack } from '../../core/world/types.js'
import { useWorldStore } from '../../services/world/worldStore.js'
import styles from './WorldDocImportDialog.module.css'

/** SillyTavern 角色卡（PNG/JSON）+ 世界书（JSON）→ 世界包 */
export const WorldStImportDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const t = useTranslate()
  const importPack = useWorldStore((state) => state.importPack)
  const cardInput = useRef<HTMLInputElement>(null)
  const bookInput = useRef<HTMLInputElement>(null)
  const [card, setCard] = useState<CharacterCard | null>(null)
  const [cardName, setCardName] = useState('')
  const [book, setBook] = useState<WorldBook | null>(null)
  const [bookName, setBookName] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const [importing, setImporting] = useState(false)
  const [completing, setCompleting] = useState(false)
  const [aiDraft, setAiDraft] = useState<WorldPack | null>(null)

  const draft = useMemo(
    () => aiDraft ?? (card || book ? buildWorldPackFromSt({ card, worldbook: book }) : null),
    [aiDraft, card, book]
  )

  if (!open) {
    return null
  }

  const reset = () => {
    setCard(null)
    setCardName('')
    setBook(null)
    setBookName('')
    setErrors([])
    setImporting(false)
    setCompleting(false)
    setAiDraft(null)
    if (cardInput.current) {
      cardInput.current.value = ''
    }
    if (bookInput.current) {
      bookInput.current.value = ''
    }
  }

  const pickCard = async (file: File) => {
    setErrors([])
    setAiDraft(null)
    setCardName(file.name)
    try {
      setCard(await parseCardFile(file))
    } catch (error) {
      setCard(null)
      setErrors([error instanceof Error ? error.message : String(error)])
    }
  }

  const pickBook = async (file: File) => {
    setErrors([])
    setAiDraft(null)
    setBookName(file.name)
    try {
      const text = await file.text()
      const parsed = parseWorldbook(JSON.parse(text), file.name.replace(/\.[^.]+$/, ''))
      if (!parsed) {
        setBook(null)
        setErrors([t('worldStBookInvalid')])
        return
      }
      setBook(parsed)
    } catch (error) {
      setBook(null)
      setErrors([error instanceof Error ? error.message : String(error)])
    }
  }

  const complete = async () => {
    if (!draft) {
      return
    }
    if (!ensureApiKey()) {
      setErrors([t('worldStNeedKey')])
      return
    }
    setCompleting(true)
    setErrors([])
    try {
      const prompt = buildStCompletionPrompt({ card, worldbook: book, draft })
      const { text } = await runStreamText({
        system: prompt.system,
        user: prompt.user,
        maxTokens: 8192,
      })
      const raw = parseWorldDocReply(text)
      if (!raw) {
        setErrors([t('worldStAiInvalid')])
        return
      }
      const result = validateWorldPack(raw)
      if (!result.ok || !result.pack) {
        setErrors(result.errors)
        return
      }
      // 用 AI 结果替换离线草稿；角色卡/世界书原件保留，便于重试
      setAiDraft(result.pack)
      showToast({ key: 'worldStAiDone' })
    } finally {
      setCompleting(false)
    }
  }

  const doImport = async () => {
    if (!draft) {
      setErrors([t('worldStNeedFile')])
      return
    }
    const result = validateWorldPack(draft)
    if (!result.ok || !result.pack) {
      setErrors(result.errors)
      return
    }
    setImporting(true)
    try {
      const imported = await importPack(result.pack)
      if (!imported.ok) {
        setErrors(imported.errors)
        return
      }
      showToast({ key: 'worldImportOk' })
      reset()
      onClose()
    } finally {
      setImporting(false)
    }
  }

  return (
    <Modal
      title={t('worldStTitle')}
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
          <Button size="m" disabled={!draft || importing} onClick={() => void doImport()}>
            {t('worldDocImportAction')}
          </Button>
        </>
      }
    >
      <div className={styles.body}>
        <p className={styles.hint}>{t('worldStHint')}</p>
        <div className={styles.row}>
          <Button size="s" variant="outlined" onClick={() => cardInput.current?.click()}>
            {t('worldStPickCard')}
          </Button>
          {cardName ? <span className={styles.meta}>{cardName}</span> : null}
          <input
            ref={cardInput}
            type="file"
            accept=".json,.png,.jpg,.jpeg,.charx,.yaml,.yml"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) {
                void pickCard(file)
              }
            }}
          />
        </div>
        <div className={styles.row}>
          <Button size="s" variant="outlined" onClick={() => bookInput.current?.click()}>
            {t('worldStPickBook')}
          </Button>
          {bookName ? <span className={styles.meta}>{bookName}</span> : null}
          <input
            ref={bookInput}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) {
                void pickBook(file)
              }
            }}
          />
        </div>
        {errors.length > 0 ? <div className={styles.error}>{errors.join('；')}</div> : null}
        {draft ? (
          <div className={styles.row}>
            <Button
              size="s"
              variant="outlined"
              disabled={completing || importing}
              onClick={() => void complete()}
            >
              {completing ? t('worldStAiBusy') : t('worldStAiButton')}
            </Button>
            <span className={styles.meta}>{t('worldStAiHint')}</span>
          </div>
        ) : null}
        {draft ? (
          <div className={styles.preview}>
            <div className={styles.previewTitle}>{t('worldDocPreview')}</div>
            <div className={styles.previewName}>{draft.title}</div>
            <div className={styles.meta}>
              {t('worldDocCast', { count: draft.cast.length })} ·{' '}
              {t('worldDocLocations', { count: draft.locations.length })} ·{' '}
              {t('worldDocLore', { count: draft.lore?.length ?? 0 })}
            </div>
            <p className={styles.previewText}>{draft.description || draft.background}</p>
          </div>
        ) : null}
        <p className={styles.hint}>{t('worldStStageHint')}</p>
      </div>
    </Modal>
  )
}
