import { useEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { showToast } from '../base/toastState.js'
import { confirm } from '../base/confirmState.js'
import { Button } from '../base/Button.js'
import { ModeChip } from '../session/ModeChip.js'
import { SiderMenuButton } from '../session/SiderMenuButton.js'
import { useWorldStore } from '../../services/world/worldStore.js'
import { selectSession, startBoundSession, useChatStore } from '../../services/chat/store.js'
import { setDefaultMode } from '../../services/settings.js'
import { useWelcomeView } from '../session/welcomeViewState.js'
import { WorldDetail } from './WorldDetail.js'
import { WorldCreateDialog } from './WorldCreateDialog.js'
import { WorldDocImportDialog } from './WorldDocImportDialog.js'
import { WorldStImportDialog } from './WorldStImportDialog.js'
import { downloadWorldTemplate } from '../../services/world/template.js'
import { continueWorldSave } from '../../services/world/continue.js'
import styles from './World.module.css'

/** 内置示例世界包：第一次进入世界库时自动导入一次 */
const BUILTIN_WORLD_IDS = ['starlight-academy']

/** 漫游首页：世界包列表 + 导入 + 开始/继续 */
export const WorldHome = () => {
  const t = useTranslate()
  const packs = useWorldStore((state) => state.packs)
  const saves = useWorldStore((state) => state.saves)
  const loadList = useWorldStore((state) => state.loadList)
  const importPack = useWorldStore((state) => state.importPack)
  const updatePack = useWorldStore((state) => state.updatePack)
  const startSave = useWorldStore((state) => state.startSave)
  const removePack = useWorldStore((state) => state.removePack)
  const removeSave = useWorldStore((state) => state.removeSave)
  const duplicatePack = useWorldStore((state) => state.duplicatePack)
  const renamePack = useWorldStore((state) => state.renamePack)
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [importErrors, setImportErrors] = useState<string[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [docOpen, setDocOpen] = useState(false)
  const [stOpen, setStOpen] = useState(false)
  const sessions = useChatStore((state) => state.sessions)
  // 优先展示自建世界，内置示例排在末尾。
  const displayPacks = [...packs].sort(
    (a, b) =>
      Number(BUILTIN_WORLD_IDS.includes(a.id)) - Number(BUILTIN_WORLD_IDS.includes(b.id))
  )
  /** 一个存档只绑定一条对话：已有就进去，没有才新建 */
  const openConversation = (saveId: string, title: string) => {
    const existing = sessions.find((item) => item.worldSaveId === saveId)
    if (existing) {
      selectSession(existing.id)
      return
    }
    startBoundSession('world', { worldSaveId: saveId, title })
  }
  const [draftTitle, setDraftTitle] = useState('')
  const syncedBuiltins = useRef<Set<string>>(new Set())

  useEffect(() => {
    setDefaultMode('world')
    void loadList()
  }, [loadList])

  // 内置示例：缺的导入；已存在但版本旧时，只补新增 lore（保留本机改动）
  useEffect(() => {
    const pending = BUILTIN_WORLD_IDS.filter((id) => !syncedBuiltins.current.has(id))
    if (pending.length === 0) {
      return
    }
    for (const id of pending) {
      syncedBuiltins.current.add(id)
    }
    void (async () => {
      for (const id of pending) {
        try {
          const response = await fetch(`./worlds/${id}.world.json`)
          if (!response.ok) {
            syncedBuiltins.current.delete(id)
            continue
          }
          const remote = (await response.json()) as {
            version?: string
            lore?: Array<{ title?: string; content?: string }>
            meta?: Record<string, unknown>
          }
          const local = packs.find((item) => item.pack.id === id)?.pack
          if (!local) {
            await importPack(remote)
            continue
          }
          if (!remote.version || remote.version === local.version) {
            continue
          }
          const seen = new Set((local.lore ?? []).map((entry) => `${entry.title}|${entry.content}`))
          const lore = [...(local.lore ?? [])]
          for (const entry of remote.lore ?? []) {
            const key = `${entry.title}|${entry.content}`
            if (entry.title && entry.content && !seen.has(key)) {
              seen.add(key)
              lore.push(entry as (typeof lore)[number])
            }
          }
          await updatePack(id, {
            lore,
            version: remote.version,
            meta: { ...(local.meta ?? {}), ...(remote.meta ?? {}) },
          })
        } catch {
          syncedBuiltins.current.delete(id)
        }
      }
    })()
  }, [packs, importPack, updatePack])

  const onImport = async (file: File) => {
    setBusy(true)
    try {
      const raw: unknown = JSON.parse(await file.text())
      const result = await importPack(raw)
      setImportErrors(result.ok ? [] : result.errors)
      if (!result.ok) {
        showToast({ key: 'worldImportFailed', type: 'error' })
      } else {
        showToast({ key: 'worldImportOk' })
      }
    } catch (error) {
      setImportErrors([error instanceof Error ? error.message : String(error)])
      showToast({ key: 'worldImportFailed', type: 'error' })
    } finally {
      setBusy(false)
      if (inputRef.current) {
        inputRef.current.value = ''
      }
    }
  }

  const detailPack = packs.find((item) => item.id === detailId)?.pack
  if (detailPack) {
    return <WorldDetail pack={detailPack} onBack={() => setDetailId(null)} />
  }

  return (
    <div className={styles.view}>
      <div className={styles.header}>
        <SiderMenuButton />
        <Button size="s" variant="outlined" onClick={() => useWelcomeView.getState().setView(null)}>
          ←
        </Button>
        <ModeChip />
        <div className={styles.title}>{t('worldHomeTitle')}</div>
      </div>
      <div className={styles.toolbar}>
        <Button size="s" onClick={() => setCreateOpen(true)}>
          {t('worldCreate')}
        </Button>
        <Button
          size="s"
          variant="outlined"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          {t('worldImport')}
        </Button>
        <Button size="s" variant="outlined" onClick={() => setDocOpen(true)}>
          {t('worldDocImport')}
        </Button>
        <Button size="s" variant="outlined" onClick={() => setStOpen(true)}>
          {t('worldStImport')}
        </Button>
        <Button size="s" variant="outlined" onClick={downloadWorldTemplate}>
          {t('worldTemplate')}
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) {
              void onImport(file)
            }
          }}
        />
      </div>
      <WorldCreateDialog open={createOpen} onClose={() => setCreateOpen(false)} />
      <WorldDocImportDialog open={docOpen} onClose={() => setDocOpen(false)} />
      <WorldStImportDialog open={stOpen} onClose={() => setStOpen(false)} />
      <div className={styles.body} data-testid="world-library-body">
        <div className={styles.list}>
          {saves.length > 0 ? (
            <div className={styles.card} style={{ borderColor: 'var(--dsw-alias-brand-primary)' }}>
              <div className={styles.cardTitle}>
                {t('worldContinueLastDetail', {
                  title: saves[0].title,
                  pack: packs.find((item) => item.id === saves[0].packId)?.pack.title ?? '',
                })}
              </div>
              <div className={styles.actions}>
                <Button size="s" onClick={() => openConversation(saves[0].id, '漫游')}>
                  {t('worldContinue')}
                </Button>
              </div>
            </div>
          ) : null}
          {importErrors.length > 0 ? (
            <div className={styles.error}>{importErrors.join('；')}</div>
          ) : null}
          {packs.length === 0 ? (
            <div className={styles.empty}>{t('worldEmpty')}</div>
          ) : (
            displayPacks.map((item) => (
              <div key={item.id} className={styles.card}>
                <div className={styles.cardTitle}>
                  {editingId === item.id ? (
                    <input
                      style={{
                        flex: 1,
                        minWidth: 0,
                        padding: '4px 8px',
                        borderRadius: 8,
                        border: '1px solid var(--dsw-alias-border-l2)',
                        background: 'transparent',
                        color: 'inherit',
                        font: 'inherit',
                      }}
                      value={draftTitle}
                      autoFocus
                      onChange={(event) => setDraftTitle(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          void renamePack(item.id, draftTitle).then(() => setEditingId(null))
                        } else if (event.key === 'Escape') {
                          setEditingId(null)
                        }
                      }}
                    />
                  ) : (
                    <>
                      {item.pack.title}
                      {BUILTIN_WORLD_IDS.includes(item.id) ? (
                        <span className={styles.builtinTag}>{t('worldBuiltinTag')}</span>
                      ) : null}
                    </>
                  )}
                </div>
                <div className={styles.meta}>
                  {[item.pack.genre, item.pack.tone].filter(Boolean).join(' · ') || item.pack.id}
                  {' · '}
                  {item.pack.cast.length} 人 · {item.pack.locations.length} 地点
                </div>
                <div className={styles.actions}>
                  <Button
                    size="s"
                    onClick={() =>
                      void startSave(item.id).then((saveId) => {
                        if (saveId) {
                          openConversation(saveId, item.pack.title)
                        }
                      })
                    }
                  >
                    {t('worldStart')}
                  </Button>
                  <Button size="s" variant="outlined" onClick={() => setDetailId(item.id)}>
                    {t('worldDetail')}
                  </Button>
                  {item.pack.meta?.continuationOf
                    ? (() => {
                        const previous = saves
                          .filter((save) => save.packId === item.pack.meta?.continuationOf)
                          .sort((a, b) => b.updatedAt - a.updatedAt)[0]
                        return previous ? (
                          <Button
                            size="s"
                            variant="outlined"
                            onClick={() => {
                              void continueWorldSave(item.pack.id, previous.id).then((saveId) => {
                                if (saveId) {
                                  openConversation(saveId, item.pack.title)
                                }
                              })
                            }}
                          >
                            {t('worldContinueYear')}
                          </Button>
                        ) : null
                      })()
                    : null}
                  {editingId === item.id ? (
                    <>
                      <Button
                        size="s"
                        onClick={() => {
                          void renamePack(item.id, draftTitle)
                          setEditingId(null)
                        }}
                      >
                        {t('worldSave')}
                      </Button>
                      <Button size="s" variant="outlined" onClick={() => setEditingId(null)}>
                        {t('worldCancel')}
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="s"
                      variant="outlined"
                      onClick={() => {
                        setEditingId(item.id)
                        setDraftTitle(item.pack.title)
                      }}
                    >
                      {t('worldRename')}
                    </Button>
                  )}
                  <Button size="s" variant="outlined" onClick={() => void duplicatePack(item.id)}>
                    {t('worldDuplicate')}
                  </Button>
                  <Button size="s" variant="outlined" onClick={() => void removePack(item.id)}>
                    {t('worldDelete')}
                  </Button>
                </div>
              </div>
            ))
          )}
          {saves.length > 0 ? <div className={styles.cardTitle}>{t('worldSaves')}</div> : null}
          {saves.map((save) => (
            <div
              key={save.id}
              className={styles.card}
              style={
                sessions.some((item) => item.worldSaveId === save.id)
                  ? { borderColor: 'var(--dsw-alias-brand-primary)' }
                  : undefined
              }
            >
              <div className={styles.cardTitle}>{save.title}</div>
              <div className={styles.meta}>
                第 {save.state.day} 天 · {save.state.turn} 回合
                {sessions.some((item) => item.worldSaveId === save.id) ? ' · 已有对话' : ''}
              </div>
              <div className={styles.actions}>
                <Button
                  size="s"
                  variant="outlined"
                  onClick={() => openConversation(save.id, save.title)}
                >
                  {sessions.some((item) => item.worldSaveId === save.id)
                    ? t('worldOpenConversation')
                    : t('worldStartConversation')}
                </Button>
                <Button
                  size="s"
                  variant="outlined"
                  onClick={() => {
                    void (async () => {
                      const ok = await confirm({
                        title: t('worldDeleteSaveTitle'),
                        description: t('worldDeleteSaveHint'),
                        confirmLabel: t('worldDelete'),
                        cancelLabel: t('cancel'),
                        danger: true,
                      })
                      if (ok) {
                        await removeSave(save.id)
                      }
                    })()
                  }}
                >
                  {t('worldDelete')}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
