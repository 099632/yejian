import { useEffect, useState } from 'react'
import type { TranslationKey } from '../../i18n/index.js'
import { useTranslate } from '../../i18n/index.js'
import { getMode } from '../../core/modes/registry.js'
import type { ModeId } from '../../core/modes/types.js'
import type { Session } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { IconCheckOutline16, IconSettingsOutline16 } from '../base/icons.js'
import { Menu } from '../base/Menu.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { useWorldStore } from '../../services/world/worldStore.js'
import {
  convertChatToWorld,
  convertChatToWrite,
  convertWorldToChat,
  convertWriteToChat,
  type ConvertResult,
} from '../../services/modeConvert.js'
import styles from './ModeBadge.module.css'

const FULL: Record<ModeId, TranslationKey> = {
  chat: 'modeChatFull',
  world: 'modeWorldFull',
  write: 'modeWriteFull',
}

const SHORT: Record<ModeId, TranslationKey> = {
  chat: 'modeChat',
  world: 'modeWorld',
  write: 'modeWrite',
}

type Target = 'chat' | 'write' | 'world'

/**
 * 会话顶栏的模式标记。
 * 点开：当前模式（打勾）+「转换模式」；转换会复制内容到新会话，原会话保留。
 */
export const ModeBadge = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const [warnOpen, setWarnOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [packId, setPackId] = useState('')
  const packs = useWorldStore((state) => state.packs)
  const id: ModeId = session.mode && getMode(session.mode) ? session.mode : 'chat'
  useEffect(() => {
    if (warnOpen) {
      void useWorldStore.getState().loadList()
    }
  }, [warnOpen])
  const convert = async (target: Target) => {
    if (busy) {
      return
    }
    setBusy(true)
    try {
      let result: ConvertResult
      if (target === 'write') {
        result = await convertChatToWrite(session.id)
      } else if (target === 'world') {
        result = packId
          ? await convertChatToWorld(session.id, packId)
          : { ok: false, reason: 'pack-missing' }
      } else if (id === 'write' && session.writeProjectId) {
        result = await convertWriteToChat(session.writeProjectId)
      } else if (id === 'world' && session.worldSaveId) {
        result = await convertWorldToChat(session.worldSaveId)
      } else {
        result = { ok: false, reason: 'missing' }
      }
      if (result.ok) {
        showToast({ key: 'modeConvertDone' })
        setWarnOpen(false)
      } else {
        showToast({ key: 'modeConvertFailed', type: 'error' })
      }
    } finally {
      setBusy(false)
    }
  }

  const hint =
    id === 'chat'
      ? t('modeConvertChatToWorldHint')
      : id === 'write'
        ? t('modeConvertWriteToChatHint')
        : t('modeConvertWorldToChatHint')

  return (
    <>
      <Menu
        options={[
          {
            key: 'current',
            label: `${t(SHORT[id])}（${t(FULL[id])}）`,
            icon: <IconCheckOutline16 />,
            onSelect: () => {},
          },
          {
            key: 'convert',
            label: t('modeConvert'),
            icon: <IconSettingsOutline16 />,
            onSelect: () => setWarnOpen(true),
          },
        ]}
      >
        {({ toggle }) => (
          <button
            type="button"
            className={styles.badge}
            title={`${t(SHORT[id])}（${t(FULL[id])}）`}
            onClick={toggle}
          >
            {t(SHORT[id])}
          </button>
        )}
      </Menu>
      {warnOpen ? (
        <Modal
          title={t('modeConvertTitle')}
          closable
          onClose={() => setWarnOpen(false)}
          footer={
            <Button size="m" onClick={() => setWarnOpen(false)}>
              {t('composerDone')}
            </Button>
          }
        >
          <p className={styles.warning}>{t('modeConvertHint')}</p>
          <p className={styles.hint}>{hint}</p>
          <div className={styles.actions}>
            {id === 'chat' ? (
              <>
                <Button
                  size="m"
                  variant="primary"
                  disabled={busy}
                  onClick={() => void convert('write')}
                >
                  {busy ? t('modeConvertBusy') : t('modeConvertToWrite')}
                </Button>
                <div className={styles.packPicker}>
                  <span className={styles.packLabel}>{t('modeConvertPickPack')}</span>
                  <select
                    value={packId}
                    onChange={(event) => setPackId(event.target.value)}
                    disabled={busy || packs.length === 0}
                  >
                    <option value="">{t('modeConvertChoosePack')}</option>
                    {packs.map(({ pack }) => (
                      <option key={pack.id} value={pack.id}>
                        {pack.title}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="m"
                    variant="outlined"
                    disabled={busy || !packId}
                    onClick={() => void convert('world')}
                  >
                    {busy ? t('modeConvertBusy') : t('modeConvertToWorld')}
                  </Button>
                </div>
                {packs.length === 0 ? (
                  <span className={styles.hint}>{t('modeConvertNoPack')}</span>
                ) : null}
              </>
            ) : (
              <Button
                size="m"
                variant="primary"
                disabled={busy}
                onClick={() => void convert('chat')}
              >
                {busy ? t('modeConvertBusy') : t('modeConvertToChat')}
              </Button>
            )}
          </div>
        </Modal>
      ) : null}
    </>
  )
}
