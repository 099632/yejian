import { useRef, useState } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import {
  applyBeautifyPack,
  currentBeautifyPackJson,
  listBeautifyPacks,
  parseBeautifyPack,
  removeBeautifyPack,
  saveBeautifyPack,
  BEAUTIFY_PACK_SCHEMA,
  type BeautifyPack,
} from '../../services/beautifyPacks.js'
import type { FontStyle, SkinId } from '../../services/classicAppearance.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import styles from './ClassicBeautifyPanels.module.css'

const SKIN_LABEL: Record<SkinId, TranslationKey> = {
  original: 'skinOriginal',
  paper: 'skinPaper',
  sakura: 'skinSakura',
  seasalt: 'skinSeasalt',
  mocha: 'skinMocha',
  celadon: 'skinCeladon',
  amber: 'skinAmber',
  mist: 'skinMist',
  mono: 'skinMono',
}
const FONT_LABEL: Record<FontStyle, TranslationKey> = {
  system: 'fontStyleSystem',
  serif: 'fontStyleSerif',
  kai: 'fontStyleKai',
  round: 'fontStyleRound',
}
const ERROR_LABEL: Record<string, TranslationKey> = {
  'invalid-json': 'packInvalidJson',
  'invalid-schema': 'packInvalidSchema',
  'invalid-name': 'packInvalidName',
  'invalid-appearance': 'packInvalidAppearance',
}

export const ClassicBeautifyPacks = () => {
  const t = useTranslate()
  const fileRef = useRef<HTMLInputElement>(null)
  const [packs, setPacks] = useState<BeautifyPack[]>(() => listBeautifyPacks())
  const [draft, setDraft] = useState<ReturnType<typeof parseBeautifyPack> | null>(null)
  const [exportName, setExportName] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  const refresh = () => setPacks(listBeautifyPacks())

  const importFile = async (file: File) => {
    const text = await file.text()
    setDraft(parseBeautifyPack(text))
  }

  const applyDraft = (save: boolean) => {
    if (!draft?.ok) {
      return
    }
    applyBeautifyPack(draft.pack)
    if (save) {
      saveBeautifyPack(draft.pack)
      refresh()
      showToast(t('packImported'))
    } else {
      showToast(t('packApplied'))
    }
    setDraft(null)
  }

  const exportJson = (name: string, json: string) => {
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${name.replace(/[/\\?%*:|"<>]/g, '-')}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const exportPack = (pack: BeautifyPack) => {
    exportJson(
      pack.name,
      JSON.stringify(
        {
          schema: BEAUTIFY_PACK_SCHEMA,
          name: pack.name,
          appearance: pack.appearance,
        },
        null,
        2
      )
    )
  }

  const formatDate = (value: number) => new Date(value).toLocaleDateString()

  return (
    <div className={styles.panel}>
      <p className={styles.hint}>{t('packHint')}</p>
      <div className={styles.packActions}>
        <Button size="s" onClick={() => fileRef.current?.click()}>
          {t('packImport')}
        </Button>
        <Button
          size="s"
          variant="outlined"
          onClick={() =>
            exportJson(
              exportName.trim() || t('packDefaultName'),
              currentBeautifyPackJson(exportName)
            )
          }
        >
          {t('packExportCurrent')}
        </Button>
        <input
          className={styles.packNameInput}
          value={exportName}
          maxLength={80}
          placeholder={t('packNamePlaceholder')}
          aria-label={t('packNamePlaceholder')}
          onChange={(event) => setExportName(event.target.value)}
        />
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) {
              void importFile(file)
            }
          }}
        />
      </div>
      {draft && !draft.ok ? (
        <p className={styles.errorText} role="alert">
          {t(ERROR_LABEL[draft.error] ?? 'packInvalidJson')}
        </p>
      ) : null}
      {draft?.ok ? (
        <div className={styles.packPreview}>
          <div>
            <b>{draft.pack.name}</b>
            <span>{t('packPreviewHint')}</span>
          </div>
          <div className={styles.tags}>
            <span>{t(SKIN_LABEL[draft.pack.appearance.skin])}</span>
            <span>{t(FONT_LABEL[draft.pack.appearance.fontStyle])}</span>
            {draft.pack.appearance.glass ? <span>{t('beautifyGlass')}</span> : null}
            {draft.pack.appearance.rounded ? <span>{t('beautifyRounded')}</span> : null}
          </div>
          <div className={styles.packActions}>
            <Button size="s" onClick={() => applyDraft(true)}>
              {t('packImportAndApply')}
            </Button>
            <Button size="s" variant="outlined" onClick={() => applyDraft(false)}>
              {t('packApplyOnly')}
            </Button>
            <Button size="s" variant="outlined" onClick={() => setDraft(null)}>
              {t('cancel')}
            </Button>
          </div>
        </div>
      ) : null}
      {packs.length === 0 ? (
        <p className={styles.note}>{t('packEmpty')}</p>
      ) : (
        <div className={styles.packList}>
          {packs.map((pack) => (
            <div key={pack.id} className={styles.packItem}>
              <div className={styles.packTop}>
                <b>{pack.name}</b>
                <span>{formatDate(pack.createdAt)}</span>
              </div>
              <div className={styles.tags}>
                <span>{t(SKIN_LABEL[pack.appearance.skin])}</span>
                <span>{t(FONT_LABEL[pack.appearance.fontStyle])}</span>
                {pack.appearance.glass ? <span>{t('beautifyGlass')}</span> : null}
                {pack.appearance.rounded ? <span>{t('beautifyRounded')}</span> : null}
              </div>
              {confirmDelete === pack.id ? (
                <div className={styles.packActions}>
                  <span className={styles.note}>{t('packDeleteConfirm')}</span>
                  <Button
                    size="s"
                    variant="danger"
                    onClick={() => {
                      setPacks(removeBeautifyPack(pack.id))
                      setConfirmDelete(null)
                      showToast(t('packDeleted'))
                    }}
                  >
                    {t('packDelete')}
                  </Button>
                  <Button size="s" variant="outlined" onClick={() => setConfirmDelete(null)}>
                    {t('cancel')}
                  </Button>
                </div>
              ) : (
                <div className={styles.packActions}>
                  <Button size="s" onClick={() => { applyBeautifyPack(pack); showToast(t('packApplied')) }}>
                    {t('packApply')}
                  </Button>
                  <Button size="s" variant="outlined" onClick={() => exportPack(pack)}>
                    {t('packExport')}
                  </Button>
                  <Button size="s" variant="dangerOutlined" onClick={() => setConfirmDelete(pack.id)}>
                    {t('packDelete')}
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
