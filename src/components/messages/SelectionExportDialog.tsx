import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { Session } from '../../services/chat/types.js'
import {
  selectionExportFilename,
  selectionToDocx,
  selectionToJson,
  selectionToMarkdown,
  selectionToText,
  type SelectionExportFormat,
} from '../../services/chat/selectionExport.js'
import { copyTextExport, saveBinaryExport, saveTextExport, shareTextExport } from '../../services/exportActions.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import styles from './SelectionExportDialog.module.css'

const MIME: Record<SelectionExportFormat, string> = {
  txt: 'text/plain',
  md: 'text/markdown',
  json: 'application/json',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

/** 多选消息 → 导出/分享：TXT、Markdown、JSON、Word */
export const SelectionExportDialog = ({
  session,
  ids,
  aiName = 'AI',
  onClose,
}: {
  session: Session
  ids: readonly string[]
  aiName?: string
  onClose: () => void
}) => {
  const t = useTranslate()
  const [format, setFormat] = useState<SelectionExportFormat>('txt')
  const [status, setStatus] = useState('')
  const empty = ids.length === 0

  const buildText = () => {
    if (format === 'md') {
      return selectionToMarkdown(session, ids, aiName)
    }
    if (format === 'json') {
      return selectionToJson(session, ids, aiName)
    }
    return selectionToText(session, ids, aiName)
  }

  const onSave = () => {
    if (empty) {
      return
    }
    const filename = selectionExportFilename(session, format)
    try {
      if (format === 'docx') {
        const bytes = selectionToDocx(session, ids, aiName)
        saveBinaryExport(filename, MIME.docx, bytes)
      } else {
        saveTextExport(filename, buildText(), MIME[format])
      }
      setStatus(t('selectionExportSaved', { name: filename }))
    } catch {
      setStatus(t('selectionExportFailed'))
    }
  }

  const onShare = async () => {
    if (empty) {
      return
    }
    const result = await shareTextExport(session.title || t('selectionExportTitle'), selectionToText(session, ids, aiName))
    setStatus(
      result === 'shared'
        ? t('selectionExportShared')
        : result === 'copied'
          ? t('selectionExportCopied')
          : t('selectionExportUnsupported')
    )
  }

  const onCopy = () => {
    if (empty) {
      return
    }
    setStatus(copyTextExport(selectionToText(session, ids, aiName)) ? t('selectionExportCopied') : t('selectionExportFailed'))
  }

  return (
    <Modal title={t('selectionExportTitle')} closable onClose={onClose}>
      <div className={styles.body}>
        <p className={styles.hint}>{t('selectionExportHint', { count: ids.length })}</p>
        <Select
          ariaLabel={t('selectionExportFormat')}
          value={format}
          options={[
            { value: 'txt', label: t('selectionFormatTxt') },
            { value: 'md', label: t('selectionFormatMd') },
            { value: 'json', label: t('selectionFormatJson') },
            { value: 'docx', label: t('selectionFormatDocx') },
          ]}
          onChange={(value) => {
            setFormat(value as SelectionExportFormat)
            setStatus('')
          }}
        />
        <div className={styles.actions}>
          <Button size="s" variant="primary" disabled={empty} onClick={onSave}>
            {t('selectionExportSave')}
          </Button>
          <Button size="s" variant="outlined" disabled={empty} onClick={() => void onShare()}>
            {t('selectionExportShare')}
          </Button>
          <Button size="s" variant="outlined" disabled={empty} onClick={onCopy}>
            {t('selectionExportCopy')}
          </Button>
        </div>
        {status ? <p className={styles.status}>{status}</p> : null}
      </div>
    </Modal>
  )
}
