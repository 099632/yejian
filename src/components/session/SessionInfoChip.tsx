import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import {
  setSessionNoCardMode,
  setSessionCard,
  setAuthorNote,
  setSessionWorldbookBooks,
  setSessionPluginBinding,
} from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { setRoleplay, useSettings } from '../../services/settings.js'
import { useCards } from '../cards/cardsStore.js'
import { openMemoryPanel } from '../memory/memoryUi.js'
import { usePersonas } from '../personas/personasStore.js'
import { useWorldbook } from '../worldbook/worldbookStore.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { IconCheckOutline16, IconJianwaiOutline20, IconSettingsOutline16 } from '../base/icons.js'
import { Button } from '../base/Button.js'
import { Toggle } from '../base/Toggle.js'
import { Modal } from '../base/Modal.js'
import { GroupSettings } from '../cards/GroupSettings.js'
import { BUILTIN_PLUGINS } from '../../services/plugins/registry.js'
import { usePluginStore } from '../../services/plugins/store.js'
import { AuthorNotePlacement } from './AuthorNotePlacement.js'
import { ReplyLengthSelector } from './ReplyLengthSelector.js'
import { KnowledgePanel } from '../knowledge/KnowledgePanel.js'
import { knowledgeScopeForSession } from '../../services/knowledge/scopes.js'
import { ModeSessionInfo } from './ModeSessionInfo.js'
import { WorldbookPlacement } from './WorldbookPlacement.js'
import styles from './SessionInfoChip.module.css'

/** 移动端把角色、我的人设、作者注收进一个小入口，避免顶栏堆一排名字 */
export const SessionInfoChip = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [knowledgeOpen, setKnowledgeOpen] = useState(false)
  const [groupOpen, setGroupOpen] = useState(false)
  const [note, setNote] = useState(session.authorNote ?? '')
  const activePersonaId = useSettings((state) => state.roleplay.activePersonaId)
  const locale = useSettings((state) => state.locale)
  const pluginEnabled = usePluginStore((state) => state.enabled)
  const cards = useCards((state) => state.cards)
  const personas = usePersonas((state) => state.personas)
  const worldbookEntries = useWorldbook((state) => state.entries)
  // 世界书按对话绑定：这里展示书库里的每本书，勾选这一场用哪几本
  const worldbookBooks = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number; avatar?: string }>()
    for (const entry of worldbookEntries) {
      if (!entry.bookId) {
        continue
      }
      const current = map.get(entry.bookId)
      if (current) {
        current.count += 1
        current.avatar ??= entry.bookAvatar
      } else {
        map.set(entry.bookId, {
          id: entry.bookId,
          name: entry.bookName || t('worldbookUntitledBook'),
          count: 1,
          avatar: entry.bookAvatar,
        })
      }
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [worldbookEntries, t])
  // 旧会话没有显式绑定时默认全部书籍生效；新会话会带一个明确的书单
  const boundWorldbookIds = session.worldbookBookIds
  const selectedWorldbookIds =
    boundWorldbookIds === undefined ? worldbookBooks.map((book) => book.id) : boundWorldbookIds
  const toggleWorldbook = (bookId: string) => {
    setSessionWorldbookBooks(
      session.id,
      selectedWorldbookIds.includes(bookId)
        ? selectedWorldbookIds.filter((id) => id !== bookId)
        : [...selectedWorldbookIds, bookId]
    )
  }
  const groupSize = session.groupCardIds?.length ?? 0
  const isGroup = groupSize > 1
  // 笺外按模式显示对应设置：现在只有「对戏」的完整面板，漫游/执笔接运行时后各自挂自己的设置
  const mode = session.mode ?? 'chat'
  return (
    <>
      <button
        type="button"
        className={styles.trigger}
        title={t('sessionInfoTitle')}
        aria-label={t('sessionInfoTitle')}
        onClick={() => {
          setNote(session.authorNote ?? '')
          setOpen(true)
        }}
      >
        <IconJianwaiOutline20 open={open} />
        {session.authorNote?.trim() ? <i className={styles.noteDot} /> : null}
      </button>
      {open ? (
        <Modal
          title={t('sessionInfoTitle')}
          closable
          onClose={() => setOpen(false)}
          className={styles.modal}
          footer={
            mode === 'chat' ? (
              <>
                <Button
                  variant="outlined"
                  size="m"
                  onClick={() => {
                    setAuthorNote(session.id, '')
                    setNote('')
                    setOpen(false)
                  }}
                >
                  {t('authorNoteClear')}
                </Button>
                <Button
                  size="m"
                  onClick={() => {
                    setAuthorNote(session.id, note)
                    setOpen(false)
                  }}
                >
                  {t('composerDone')}
                </Button>
              </>
            ) : (
              <Button size="m" onClick={() => setOpen(false)}>
                {t('composerDone')}
              </Button>
            )
          }
        >
          <div className={styles.scroll}>
            {mode === 'chat' ? (
              <>
                <div className={styles.sectionTitle}>{t('sessionInfoRole')}</div>
                {isGroup ? (
                  <>
                    <div className={styles.groupLine}>
                      <span>
                        {t('cardsGroupChat')} · {groupSize}
                      </span>
                      <button
                        type="button"
                        className={styles.manage}
                        onClick={() => setGroupOpen(true)}
                      >
                        {t('cardsGroupSettings')}
                      </button>
                    </div>
                    <div className={styles.memberLine}>
                      {(session.groupCardIds ?? [])
                        .map((id) => cards.find((item) => item.id === id)?.name)
                        .filter(Boolean)
                        .join('、')}
                    </div>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className={clsx(styles.row, session.cardId === undefined && styles.rowActive)}
                      onClick={() => setSessionCard(session.id, undefined)}
                    >
                      <span className={styles.rowInitial}>默</span>
                      <span className={styles.rowName}>{t('cardsFollowDefault')}</span>
                      {session.cardId === undefined ? <IconCheckOutline16 /> : null}
                    </button>
                    <button
                      type="button"
                      className={clsx(
                        styles.row,
                        session.cardId === null &&
                          session.noCardMode !== 'plain' &&
                          styles.rowActive
                      )}
                      onClick={() => {
                        setSessionCard(session.id, null)
                        setSessionNoCardMode(session.id, 'memory')
                      }}
                    >
                      <span className={styles.rowInitial}>续</span>
                      <span className={styles.rowName}>{t('noCardMemory')}</span>
                      {session.cardId === null && session.noCardMode !== 'plain' ? (
                        <IconCheckOutline16 />
                      ) : null}
                    </button>
                    <button
                      type="button"
                      className={clsx(
                        styles.row,
                        session.cardId === null && session.noCardMode === 'plain' && styles.rowActive
                      )}
                      onClick={() => {
                        setSessionCard(session.id, null)
                        setSessionNoCardMode(session.id, 'plain')
                      }}
                    >
                      <span className={styles.rowInitial}>聊</span>
                      <span className={styles.rowName}>{t('noCardPlain')}</span>
                      {session.cardId === null && session.noCardMode === 'plain' ? (
                        <IconCheckOutline16 />
                      ) : null}
                    </button>
                    {cards.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={clsx(styles.row, session.cardId === item.id && styles.rowActive)}
                        onClick={() => setSessionCard(session.id, item.id)}
                      >
                        {item.avatar ? (
                          <img className={styles.rowAvatar} src={item.avatar} alt="" />
                        ) : (
                          <span className={styles.rowInitial}>{item.name.slice(0, 1)}</span>
                        )}
                        <span className={styles.rowName}>{item.name}</span>
                        {session.cardId === item.id ? <IconCheckOutline16 /> : null}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={styles.row}
                      onClick={() => {
                        setOpen(false)
                        openMemoryPanel()
                      }}
                    >
                      <span className={styles.rowInitial}>忆</span>
                      <span className={styles.rowName}>{t('memoryPanelShortcut')}</span>
                    </button>
                    <button
                      type="button"
                      className={styles.manage}
                      onClick={() => {
                        setOpen(false)
                        openSettings('cards')
                      }}
                    >
                      <IconSettingsOutline16 />
                      {t('cardsManage')}
                    </button>
                  </>
                )}

                <div className={styles.sectionTitle}>{t('sessionInfoMe')}</div>
                {personas.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={clsx(styles.row, activePersonaId === item.id && styles.rowActive)}
                    onClick={() => setRoleplay({ activePersonaId: item.id })}
                  >
                    {item.avatar ? (
                      <img className={styles.rowAvatar} src={item.avatar} alt="" />
                    ) : (
                      <span className={styles.rowInitial}>{item.name.slice(0, 1)}</span>
                    )}
                    <span className={styles.rowName}>{item.name}</span>
                    {activePersonaId === item.id ? <IconCheckOutline16 /> : null}
                  </button>
                ))}
                <button
                  type="button"
                  className={clsx(styles.row, activePersonaId === null && styles.rowActive)}
                  onClick={() => setRoleplay({ activePersonaId: null })}
                >
                  <span className={styles.rowInitial}>×</span>
                  <span className={styles.rowName}>{t('personaNone')}</span>
                  {activePersonaId === null ? <IconCheckOutline16 /> : null}
                </button>
                <button
                  type="button"
                  className={styles.manage}
                  onClick={() => {
                    setOpen(false)
                    openSettings('persona')
                  }}
                >
                  <IconSettingsOutline16 />
                  {t('personaManage')}
                </button>

                <div className={styles.sectionTitle}>{t('worldbookChip')}</div>
                {worldbookBooks.length === 0 ? (
                  <p className={styles.hint}>{t('worldbookEmpty')}</p>
                ) : (
                  <>
                    {worldbookBooks.map((book) => (
                      <button
                        key={book.id}
                        type="button"
                        className={clsx(
                          styles.row,
                          selectedWorldbookIds.includes(book.id) && styles.rowActive
                        )}
                        onClick={() => toggleWorldbook(book.id)}
                      >
                        {book.avatar ? (
                          <img className={styles.rowAvatar} src={book.avatar} alt="" />
                        ) : (
                          <span className={styles.rowInitial}>书</span>
                        )}
                        <span className={styles.rowName}>{book.name}</span>
                        {selectedWorldbookIds.includes(book.id) ? <IconCheckOutline16 /> : null}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={clsx(
                        styles.row,
                        selectedWorldbookIds.length === 0 && styles.rowActive
                      )}
                      onClick={() => setSessionWorldbookBooks(session.id, [])}
                    >
                      <span className={styles.rowInitial}>×</span>
                      <span className={styles.rowName}>{t('worldbookUnbind')}</span>
                      {selectedWorldbookIds.length === 0 ? <IconCheckOutline16 /> : null}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className={styles.manage}
                  onClick={() => {
                    setOpen(false)
                    openSettings('world')
                  }}
                >
                  <IconSettingsOutline16 />
                  {t('worldbookManage')}
                </button>
                <WorldbookPlacement session={session} />

                <div className={styles.sectionTitle}>{t('replyLengthTitle')}</div>
                <ReplyLengthSelector session={session} />

                <div className={styles.sectionTitle}>{t('sessionInfoPlugins')}</div>
                {BUILTIN_PLUGINS.map((plugin) => {
                  const active =
                    session.pluginBindings?.[plugin.id] ?? pluginEnabled[plugin.id] === true
                  return (
                    <label key={plugin.id} className={styles.row}>
                      <span className={styles.rowName}>{plugin.name[locale]}</span>
                      <Toggle
                        checked={active}
                        label={plugin.name[locale]}
                        onChange={(checked) =>
                          setSessionPluginBinding(session.id, plugin.id, checked)
                        }
                      />
                    </label>
                  )
                })}
                <button
                  type="button"
                  className={styles.manage}
                  onClick={() => {
                    setOpen(false)
                    openSettings('plugins')
                  }}
                >
                  <IconSettingsOutline16 />
                  {t('pluginsManage')}
                </button>

                {session.mode !== 'chat' ? (
                  <>
                    <div className={styles.sectionTitle}>{t('knowledgePanelTitle')}</div>
                    <Button size="s" variant="outlined" onClick={() => setKnowledgeOpen(true)}>
                      {t('knowledgePanelTitle')}
                    </Button>
                  </>
                ) : null}

                <div className={styles.sectionTitle}>{t('authorNoteChip')}</div>
                <AuthorNotePlacement session={session} />
                <textarea
                  className={styles.note}
                  rows={6}
                  value={note}
                  placeholder={t('authorNotePlaceholder')}
                  onChange={(event) => setNote(event.target.value)}
                />
                <p className={styles.hint}>{t('authorNoteHint')}</p>
              </>
            ) : (
              <ModeSessionInfo
                session={session}
                onClose={() => setOpen(false)}
                onKnowledge={() => setKnowledgeOpen(true)}
              />
            )}
          </div>
        </Modal>
      ) : null}
      <KnowledgePanel
        open={knowledgeOpen}
        scope={knowledgeScopeForSession(session)}
        onClose={() => setKnowledgeOpen(false)}
      />
      <GroupSettings session={session} open={groupOpen} onClose={() => setGroupOpen(false)} />
    </>
  )
}
