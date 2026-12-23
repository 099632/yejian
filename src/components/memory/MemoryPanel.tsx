import clsx from 'clsx'
import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { setAutoMemory, useSettings } from '../../services/settings.js'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { selectNotesForPrompt } from '../../services/chat/noteSelection.js'
import { estimateTokens } from '../../services/chat/context.js'
import {
  contextPercent,
  formatContextSize,
  getContextUsage,
  type ContextLevel,
} from '../../services/chat/context.js'
import {
  cancelMemoryCompactionNow,
  compactSessionMemoryNow,
  addMemoryNote,
  archiveMemoryNote,
  markMemoryNotePending,
  pinMemoryNote,
  removeMemoryNote,
  removeSessionCheckpoint,
  resetSessionMemory,
  restoreMemoryNote,
  restoreSessionMemory,
  saveMemoryNote,
  createCardFromSession,
  seedImportedSessionContinuity,
  setMemoryInstruction,
  setMemoryNoteKeysNow,
  cleanSessionOocNow,
  useChatStore,
} from '../../services/chat/store.js'
import {
  MAX_MEMORY_INSTRUCTION_CHARS,
  MEMORY_KEEP_ROUNDS,
  memoryExportPayload,
  normalizeMemory,
} from '../../services/chat/memory.js'
import type { Session } from '../../services/chat/types.js'
import { scanOoc, type OocCounts } from '../../services/chat/oocClean.js'
import { loadUsageLedger, summarizeUsage } from '../../services/chat/usageLedger.js'
import { Button } from '../base/Button.js'
import { Toggle } from '../base/Toggle.js'
import {
  IconCheckOutline16,
  IconEditOutline16,
  IconPinOutline16,
  IconTrashOutline16,
  IconWarningOutline16,
} from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { closeMemoryPanel, useMemoryUi } from './memoryUi.js'
import {
  deleteKnowledgeScope,
  knowledgeScopeOfSession,
  loadKnowledgeSnapshot,
  saveKnowledgeSnapshot,
} from '../../core/knowledge/store.js'
import { refreshCards } from '../cards/cardsStore.js'
import { MemoryFactsPanel } from './MemoryFactsPanel.js'
import styles from './MemoryPanel.module.css'

const LEVEL_CLASS: Record<ContextLevel, string> = {
  low: styles.low,
  mid: styles.mid,
  high: styles.high,
}

const downloadMemory = (session: Session) => {
  const blob = new Blob([JSON.stringify(memoryExportPayload(session), null, 2)], {
    type: 'application/json',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `yejian-memory-${new Date().toISOString().slice(0, 10)}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** 记忆与上下文面板：占用条、三档说明、自动开关、立即整理、笔记 CRUD、导出/清空。 */
export const MemoryPanel = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const autoMemory = useSettings((state) => state.autoMemory)
  const open = useMemoryUi((state) => state.open)
  const compacting = useChatStore((state) => state.memoryCompacting[session.id] === true)
  const progress = useChatStore((state) => state.memoryProgress[session.id])
  const error = useChatStore((state) => state.memoryErrors[session.id] ?? null)
  const memory = normalizeMemory(session.memory)
  const checkpoint = memory.checkpoint
  const continuity = session.continuity
  const usage = getContextUsage(session)
  const recentText = getVisibleMessages(session)
    .slice(-12)
    .map((message) =>
      message.role === 'user'
        ? message.content
        : message.blocks
            .filter((block) => block.type === 'text')
            .map((block) => block.text)
            .join('\n')
    )
    .join('\n')
  const injectedNotes = selectNotesForPrompt(memory.notes, recentText)
  const injectedTokens = estimateTokens(injectedNotes.map((note) => note.text).join('\n'))
  const percent = contextPercent(usage)
  // 本对话累计缓存命中（账本已有数据，只补展示；无记录时不显示）
  const ledgerTotal = summarizeUsage(loadUsageLedger(), { sessionId: session.id }).total
  const [cleanOpen, setCleanOpen] = useState(false)
  const [cleanPreview, setCleanPreview] = useState<OocCounts | null>(null)
  const [stripUserMeta, setStripUserMeta] = useState(false)
  const [cleanMemory, setCleanMemory] = useState(true)
  const [newText, setNewText] = useState('')
  const [newKeys, setNewKeys] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [editKeys, setEditKeys] = useState('')
  const savedInstruction = memory.instruction ?? ''
  const [instruction, setInstruction] = useState(savedInstruction)
  const [profileBusy, setProfileBusy] = useState(false)
  const [continuityBusy, setContinuityBusy] = useState(false)
  const [clearArmed, setClearArmed] = useState(false)
  const [checkpointArmed, setCheckpointArmed] = useState(false)
  const [rebuildArmed, setRebuildArmed] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  /** 结构化记忆的外部改动计数：清空/重建/整理后让审计卡片重新加载 */
  const [factsVersion, setFactsVersion] = useState(0)
  // 外部变化（清空记忆、导入会话）后把输入框同步回最新值；打字时 savedInstruction 不变，不会打断输入。
  useEffect(() => {
    setInstruction(savedInstruction)
  }, [savedInstruction])
  if (!open) {
    return null
  }
  const canCompact = usage.rounds > MEMORY_KEEP_ROUNDS
  const compactCount = Math.max(0, usage.rounds - MEMORY_KEEP_ROUNDS)
  const done = () => {
    setClearArmed(false)
    setCheckpointArmed(false)
    closeMemoryPanel()
  }
  const compact = async () => {
    await compactSessionMemoryNow(session.id)
    setFactsVersion((value) => value + 1)
  }
  /** 只生成这条会话的前情档案（1 次模型调用），不建角色卡。 */
  const generateContinuity = async () => {
    if (continuityBusy) {
      return
    }
    setContinuityBusy(true)
    try {
      const ok = await seedImportedSessionContinuity(session.id)
      showToast(t(ok ? 'memoryGenerateContinuityDone' : 'memoryGenerateProfileFailed'))
    } catch {
      showToast(t('memoryGenerateProfileFailed'))
    } finally {
      setContinuityBusy(false)
    }
  }

  /** 从历史生成角色卡（1 次模型调用）：进入角色卡库，并绑定到当前会话。 */
  const generateProfile = async () => {
    if (profileBusy) {
      return
    }
    setProfileBusy(true)
    try {
      const cardId = await createCardFromSession(session.id)
      if (cardId) {
        refreshCards()
        showToast(t('memoryGenerateProfileDone'))
      } else {
        showToast(t('memoryGenerateProfileFailed'))
      }
    } catch {
      showToast(t('memoryGenerateProfileFailed'))
    } finally {
      setProfileBusy(false)
    }
  }
  /**
   * 旧版检查点可能从中间开始（0.20.1 之前只保留整理原文的尾部）。
   * 重建时先清掉摘要与折叠，再走一次完整整理；失败则恢复旧检查点。
   */
  const rebuildCheckpoint = async () => {
    if (!rebuildArmed) {
      setRebuildArmed(true)
      setCheckpointArmed(false)
      return
    }
    setRebuildArmed(false)
    const previous = session.memory
    const scope = knowledgeScopeOfSession(session.id)
    const factsBackup = await loadKnowledgeSnapshot(scope).catch(() => null)
    // 重建 = 从第 1 条原文重新整理，结构化事实也要一起重建，否则新旧事实会互相打架
    await deleteKnowledgeScope(scope).catch(() => {})
    removeSessionCheckpoint(session.id)
    // 重建是从第 1 条重来，用更细的分段尽量少丢事件；只影响这次手动重建。
    const ok = await compactSessionMemoryNow(session.id, 'manual', { maxSegments: 24 })
    if (ok) {
      setFactsVersion((value) => value + 1)
      showToast({ key: 'memoryCheckpointRebuilt' })
      return
    }
    restoreSessionMemory(session.id, previous)
    if (factsBackup) {
      await saveKnowledgeSnapshot(factsBackup).catch(() => {})
    }
    showToast({ key: 'memoryCheckpointRebuildFailed', type: 'error' })
  }
  const saveNew = () => {
    if (newText.trim()) {
      addMemoryNote(
        session.id,
        newText,
        newKeys.split(/[,，\n]/).map((key) => key.trim()).filter(Boolean)
      )
      setNewText('')
      setNewKeys('')
      setNewOpen(false)
    }
  }
  const startEdit = (id: string, text: string, keys?: string[]) => {
    setEditingId(id)
    setEditText(text)
    setEditKeys((keys ?? []).join('、'))
  }
  const saveEdit = () => {
    if (editingId && editText.trim()) {
      saveMemoryNote(session.id, editingId, editText)
      setMemoryNoteKeysNow(
        session.id,
        editingId,
        editKeys.split(/[,，\n、]/).map((key) => key.trim()).filter(Boolean)
      )
    }
    setEditingId(null)
    setEditText('')
    setEditKeys('')
  }
  return (
    <Modal
      title={t('memoryTitle')}
      closable
      className={styles.panel}
      mainClassName={styles.main}
      onClose={done}
      footer={
        <div className={styles.footer}>
          <Button
            variant="outlined"
            size="m"
            onClick={() => {
              try {
                downloadMemory(session)
              } catch (cause) {
                showToast({
                  key: 'memoryExportFailed',
                  params: { message: cause instanceof Error ? cause.message : String(cause) },
                  type: 'error',
                })
              }
            }}
          >
            {t('memoryExport')}
          </Button>
          <Button
            variant={clearArmed ? 'danger' : 'dangerOutlined'}
            size="m"
            onClick={() => {
              if (!clearArmed) {
                setClearArmed(true)
                return
              }
              const previous = session.memory
              const scope = knowledgeScopeOfSession(session.id)
              void (async () => {
                const factsBackup = await loadKnowledgeSnapshot(scope).catch(() => null)
                await deleteKnowledgeScope(scope).catch(() => {})
                resetSessionMemory(session.id)
                setFactsVersion((value) => value + 1)
                setClearArmed(false)
                showToast(
                  { key: 'memoryClearDone' },
                  {
                    action: {
                      label: { key: 'undo' },
                      onClick: () => {
                        void (async () => {
                          if (factsBackup) {
                            await saveKnowledgeSnapshot(factsBackup).catch(() => {})
                          }
                          restoreSessionMemory(session.id, previous)
                          setFactsVersion((value) => value + 1)
                          showToast({ key: 'memoryRestored' })
                        })()
                      },
                    },
                  }
                )
              })()
            }}
          >
            {t(clearArmed ? 'memoryClearConfirm' : 'memoryClear')}
          </Button>
          <Button size="m" onClick={done}>
            {t('memoryDone')}
          </Button>
        </div>
      }
    >
      <section className={clsx(styles.section, styles.usageSection, LEVEL_CLASS[usage.level])}>
        <div className={styles.sectionHead}>
          <span className={styles.sectionTitle}>{t('memoryContextTitle')}</span>
          <span className={styles.usageValue}>
            {t('contextUsageLine', {
              used: formatContextSize(usage.usedTokens, locale),
              limit: formatContextSize(usage.limitTokens, locale),
              percent,
            })}
          </span>
        </div>
        <div className={styles.track}>
          <div className={styles.fill} style={{ width: `${Math.min(100, percent)}%` }} />
        </div>
        <div className={styles.rounds}>
          <span>{t('contextRoundCount', { count: usage.rounds })}</span>
          <span>{t('contextFoldedCount', { count: usage.foldedRounds })}</span>
        </div>
        {ledgerTotal.count > 0 ? (
          <p className={styles.hint}>
            {t('memoryCacheHits', {
              tokens: formatContextSize(ledgerTotal.cacheRead, locale),
              rate: `${Math.round((ledgerTotal.cacheRead / Math.max(1, ledgerTotal.input)) * 100)}%`,
            })}
          </p>
        ) : null}
        <ul className={styles.legend}>
          <li>
            <i className={clsx(styles.swatch, styles.lowSwatch)} />
            {t('contextLegendLow')}
          </li>
          <li>
            <i className={clsx(styles.swatch, styles.midSwatch)} />
            {t('contextLegendMid')}
          </li>
          <li>
            <i className={clsx(styles.swatch, styles.highSwatch)} />
            {t('contextLegendHigh')}
          </li>
        </ul>
        <p className={styles.hint}>{t('contextUsageHint')}</p>
      </section>

      <MemoryFactsPanel sessionId={session.id} version={factsVersion} />

      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <span className={styles.sectionTitle}>{t('oocCleanTitle')}</span>
        </div>
        <p className={styles.hint}>{t('oocCleanDescription')}</p>
        <Button
          size="s"
          variant="outlined"
          onClick={() => {
            setCleanPreview(scanOoc(session))
            setCleanOpen(true)
          }}
        >
          {t('oocCleanOpen')}
        </Button>
      </section>

      <section className={styles.section}>
        <div className={styles.autoRow}>
          <div>
            <div className={styles.sectionTitle}>{t('memoryAuto')}</div>
            <p className={styles.description}>{t('memoryAutoDescription')}</p>
          </div>
          <Toggle
            label={t('memoryAuto')}
            checked={autoMemory}
            onChange={setAutoMemory}
          />
        </div>
        <div className={styles.compactRow}>
          <Button
            size="m"
            disabled={compacting || !canCompact}
            title={canCompact ? t('memoryCompactNow') : t('memoryCompactDisabled')}
            onClick={() => void compact()}
          >
            {compacting && progress
              ? t('memoryCompactingProgress', { done: progress.done, total: progress.total })
              : t(compacting ? 'memoryCompacting' : 'memoryCompactNow')}
          </Button>
          {compacting ? (
            <Button size="m" variant="outlined" onClick={() => cancelMemoryCompactionNow(session.id)}>
              {t('cancel')}
            </Button>
          ) : null}
          <p className={styles.hint}>
            {canCompact
              ? t('memoryCompactHint', { count: compactCount })
              : t('memoryCompactDisabled')}
          </p>
        </div>
        {compacting ? (
          <div className={styles.compactProgress}>
            <div
              className={styles.compactProgressTrack}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={progress?.total ?? 0}
              aria-valuenow={progress?.done ?? 0}
            >
              <div
                className={progress ? styles.compactProgressFill : styles.compactProgressIndeterminate}
                style={
                  progress && progress.total > 0
                    ? { width: `${Math.min(100, Math.round((progress.done / progress.total) * 100))}%` }
                    : undefined
                }
              />
            </div>
            <span className={styles.compactProgressText}>
              {progress
                ? t('memoryCompactingProgress', { done: progress.done, total: progress.total })
                : t('memoryCompacting')}
            </span>
          </div>
        ) : null}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <div className={styles.instructionBlock}>
          <label className={styles.instructionLabel} htmlFor="memory-instruction">
            {t('memoryInstruction')}
          </label>
          <textarea
            id="memory-instruction"
            className={styles.instructionInput}
            placeholder={t('memoryInstructionPlaceholder')}
            maxLength={MAX_MEMORY_INSTRUCTION_CHARS}
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
          />
          <div className={styles.instructionActions}>
            <Button
              size="s"
              disabled={instruction.trim() === savedInstruction.trim()}
              onClick={() => setMemoryInstruction(session.id, instruction)}
            >
              {t('memorySave')}
            </Button>
            <span className={styles.hint}>{t('memoryInstructionHint')}</span>
          </div>
        </div>
      </section>

      {continuity ? (
        <section className={styles.section}>
          <div className={styles.sectionHead}>
            <span className={styles.sectionTitle}>{t('memoryContinuityTitle')}</span>
            <span className={styles.checkpointMeta}>{t('memoryContinuityHint')}</span>
          </div>
          <details className={styles.checkpoint}>
            <summary className={styles.checkpointSummary}>
              <span>{continuity.summary || continuity.relationship || t('memoryContinuityTitle')}</span>
              <span className={styles.checkpointChevron}>▾</span>
            </summary>
            <div className={styles.continuityBody}>
              {[
                [t('memoryContinuityRelationship'), continuity.relationship],
                [t('memoryContinuityCharacter'), continuity.characterName],
                [t('memoryContinuitySpeech'), continuity.characterSpeech],
                [t('memoryContinuityUser'), continuity.userName],
                [t('memoryContinuityAddress'), continuity.userAddress],
                [t('memoryContinuityTraits'), continuity.userTraits],
                [t('memoryContinuityScene'), continuity.lastScene],
                [t('memoryContinuityThreads'), continuity.threads.join('；')],
                [t('memoryContinuitySummary'), continuity.summary],
              ]
                .filter(([, value]) => value)
                .map(([label, value]) => (
                  <div key={label} className={styles.continuityRow}>
                    <span className={styles.continuityLabel}>{label}</span>
                    <span className={styles.continuityValue}>{value}</span>
                  </div>
                ))}
            </div>
          </details>
        </section>
      ) : !session.cardId && session.messages.length > 0 ? (
        <section className={styles.section}>
          <div className={styles.sectionHead}>
            <span className={styles.sectionTitle}>{t('memoryContinuityTitle')}</span>
            <span className={styles.checkpointMeta}>{t('memoryContinuityHint')}</span>
          </div>
          <p className={styles.description}>{t('memoryGenerateProfileHint')}</p>
          <div className={styles.compactRow}>
            <Button size="m" disabled={profileBusy} onClick={() => void generateProfile()}>
              {profileBusy ? t('memoryGenerateProfileBusy') : t('memoryGenerateProfile')}
            </Button>
            <Button
              size="m"
              variant="outlined"
              disabled={continuityBusy}
              onClick={() => void generateContinuity()}
            >
              {continuityBusy ? t('memoryGenerateProfileBusy') : t('memoryGenerateContinuity')}
            </Button>
          </div>
        </section>
      ) : null}

      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <span className={styles.sectionTitle}>{t('memoryCheckpointTitle')}</span>
          {checkpoint ? (
            <div className={styles.notesActions}>
              <Button
                size="s"
                variant="outlined"
                disabled={compacting}
                onClick={() => void rebuildCheckpoint()}
              >
                {t(rebuildArmed ? 'memoryCheckpointRebuildConfirm' : 'memoryCheckpointRebuild')}
              </Button>
              <Button
                size="s"
                variant={checkpointArmed ? 'danger' : 'dangerOutlined'}
                onClick={() => {
                  setRebuildArmed(false)
                  if (!checkpointArmed) {
                    setCheckpointArmed(true)
                    return
                  }
                  const previous = session.memory
                  removeSessionCheckpoint(session.id)
                  setCheckpointArmed(false)
                  showToast(
                    { key: 'memoryCheckpointDeleted' },
                    {
                      action: {
                        label: { key: 'undo' },
                        onClick: () => {
                          restoreSessionMemory(session.id, previous)
                          setFactsVersion((value) => value + 1)
                          showToast({ key: 'memoryRestored' })
                        },
                      },
                    }
                  )
                }}
              >
                {t(checkpointArmed ? 'memoryCheckpointDeleteConfirm' : 'memoryCheckpointDelete')}
              </Button>
            </div>
          ) : null}
        </div>
        {checkpoint ? (
          <>
            <div className={styles.checkpointMeta}>
              {t('memoryCheckpointCovered', { count: checkpoint.coveredRounds })}
              {' · '}
              {t('memoryTokenEstimate', {
                tokens: estimateTokens(checkpoint.summary),
              })}
              {' · '}
              {t('memoryCheckpointChars', { chars: checkpoint.summary.length })}
            </div>
            {checkpointArmed ? (
              <p className={styles.checkpointWarn}>{t('memoryCheckpointDeleteHint')}</p>
            ) : null}
            {rebuildArmed ? (
              <p className={styles.checkpointMeta}>{t('memoryCheckpointRebuildHint')}</p>
            ) : null}
            <details className={styles.checkpoint}>
              <summary className={styles.checkpointSummary}>
                <span>{checkpoint.summary.split('\n').find((line) => line.trim()) ?? ''}</span>
                <span className={styles.checkpointChevron}>▾</span>
              </summary>
              <div className={styles.checkpointText}>{checkpoint.summary}</div>
            </details>
          </>
        ) : (
          <p className={styles.empty}>{t('memoryCheckpointEmpty')}</p>
        )}
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <span className={styles.sectionTitle}>
            {t('memoryNotesTitle', { count: memory.notes.length })}
          </span>
          {memory.notes.length > 0 ? (
            <span className={styles.checkpointMeta}>
              {t('memoryInjectionLine', {
                used: injectedNotes.length,
                total: memory.notes.length,
                tokens: injectedTokens,
              })}
            </span>
          ) : null}
          <div className={styles.notesActions}>
            <Button
              variant="outlined"
              size="s"
              onClick={() => {
                setEditingId(null)
                setNewOpen(true)
              }}
            >
              {t('memoryAdd')}
            </Button>
          </div>
        </div>
        {newOpen ? (
          <div className={styles.noteEditor}>
            <textarea
              className={styles.noteInput}
              placeholder={t('memoryNotePlaceholder')}
              value={newText}
              autoFocus
              onChange={(event) => setNewText(event.target.value)}
            />
            <input
              className={styles.noteKeys}
              placeholder={t('memoryKeysPlaceholder')}
              value={newKeys}
              onChange={(event) => setNewKeys(event.target.value)}
            />
            <div className={styles.noteActions}>
              <Button size="s" disabled={!newText.trim()} onClick={saveNew}>
                {t('memorySave')}
              </Button>
              <Button
                variant="outlined"
                size="s"
                onClick={() => {
                  setNewOpen(false)
                  setNewText('')
                }}
              >
                {t('memoryCancel')}
              </Button>
            </div>
          </div>
        ) : null}
        {memory.notes.length === 0 && !newOpen ? (
          <p className={styles.empty}>{t('memoryNotesEmpty')}</p>
        ) : (
          <ul className={styles.notes}>
            {memory.notes.map((note) => (
              <li
                key={note.id}
                className={clsx(
                  styles.note,
                  note.status === 'archived' && styles.noteArchived,
                  note.status === 'pending' && styles.notePending
                )}
              >
                {editingId === note.id ? (
                  <div className={styles.noteEditor}>
                    <textarea
                      className={styles.noteInput}
                      value={editText}
                      autoFocus
                      onChange={(event) => setEditText(event.target.value)}
                    />
                    <input
                      className={styles.noteKeys}
                      placeholder={t('memoryKeysPlaceholder')}
                      value={editKeys}
                      onChange={(event) => setEditKeys(event.target.value)}
                    />
                    <div className={styles.noteActions}>
                      <Button size="s" onClick={saveEdit}>
                        {t('memorySave')}
                      </Button>
                      <Button
                        variant="outlined"
                        size="s"
                        onClick={() => {
                          setEditingId(null)
                          setEditText('')
                        }}
                      >
                        {t('memoryCancel')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className={styles.noteBody}>
                      <span className={styles.noteText}>{note.text}</span>
                      <span
                        className={clsx(
                          styles.source,
                          note.source === 'manual' && styles.sourceManual
                        )}
                      >
                        {t(note.source === 'manual' ? 'memorySourceManual' : 'memorySourceAuto')}
                      </span>
                    </div>
                    <div className={styles.noteActions}>
                      <button
                        type="button"
                        className={clsx(styles.iconButton, note.status === 'pending' && styles.iconButtonActive)}
                        title={t(note.status === 'pending' ? 'memoryConfirm' : 'memoryMarkPending')}
                        aria-label={t(note.status === 'pending' ? 'memoryConfirm' : 'memoryMarkPending')}
                        onClick={() =>
                          markMemoryNotePending(session.id, note.id, note.status !== 'pending')
                        }
                      >
                        <IconWarningOutline16 />
                      </button>
                      <button
                        type="button"
                        className={clsx(styles.iconButton, note.status === 'archived' && styles.iconButtonActive)}
                        title={t(note.status === 'archived' ? 'memoryRestore' : 'memoryArchive')}
                        aria-label={t(note.status === 'archived' ? 'memoryRestore' : 'memoryArchive')}
                        onClick={() =>
                          archiveMemoryNote(session.id, note.id, note.status !== 'archived')
                        }
                      >
                        <IconCheckOutline16 />
                      </button>
                      <button
                        type="button"
                        className={clsx(styles.iconButton, note.pinned && styles.iconButtonActive)}
                        title={t(note.pinned ? 'memoryUnpin' : 'memoryPin')}
                        aria-label={t(note.pinned ? 'memoryUnpin' : 'memoryPin')}
                        onClick={() => pinMemoryNote(session.id, note.id, !note.pinned)}
                      >
                        <IconPinOutline16 />
                      </button>
                      <button
                        type="button"
                        className={styles.iconButton}
                        title={t('memoryEdit')}
                        aria-label={t('memoryEdit')}
                        onClick={() => startEdit(note.id, note.text, note.keys)}
                      >
                        <IconEditOutline16 />
                      </button>
                      <button
                        type="button"
                        className={styles.iconButton}
                        title={t('memoryDelete')}
                        aria-label={t('memoryDelete')}
                        onClick={() => {
                          const removed = note
                          removeMemoryNote(session.id, note.id)
                          showToast(
                            { key: 'memoryNoteDeleted' },
                            {
                              action: {
                                label: { key: 'undo' },
                                onClick: () => {
                                  restoreMemoryNote(session.id, removed)
                                  showToast({ key: 'memoryRestored' })
                                },
                              },
                            }
                          )
                        }}
                      >
                        <IconTrashOutline16 />
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className={styles.hint}>{t('memoryCaveat')}</p>
        <p className={styles.hint}>{t('memoryExportNote')}</p>
      </section>

      <section className={styles.section}>
        <button
          type="button"
          className={styles.guideSummary}
          aria-expanded={guideOpen}
          onClick={() => setGuideOpen((value) => !value)}
        >
          {t('memoryGuideTitle')}
          <span>{guideOpen ? '▴' : '▾'}</span>
        </button>
        {guideOpen ? (
          <div className={styles.guideBody}>
            <p>{t('memoryGuidePoint1')}</p>
            <p>{t('memoryGuidePoint2')}</p>
            <p>{t('memoryGuidePoint3')}</p>
            <p className={styles.guideTip}>{t('memoryGuideTip')}</p>
          </div>
        ) : null}
      </section>
          {cleanOpen && cleanPreview ? (
        <Modal
          title={t('oocCleanPreviewTitle')}
          closable
          onClose={() => setCleanOpen(false)}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={() => setCleanOpen(false)}>
                {t('cancel')}
              </Button>
              <Button
                size="m"
                onClick={() => {
                  const result = cleanSessionOocNow(session.id, { stripUserMeta, cleanMemory })
                  setCleanOpen(false)
                  if (!result) {
                    showToast({ key: 'oocCleanNone' })
                    return
                  }
                  showToast(
                    result.cleaned > 0
                      ? { key: 'oocCleanDone', params: { count: result.cleaned } }
                      : { key: 'oocCleanNone' }
                  )
                }}
              >
                {t('oocCleanConfirm')}
              </Button>
            </>
          }
        >
          <p className={styles.hint}>{t('oocCleanPreviewHint')}</p>
          <ul className={styles.hint}>
            <li>{t('oocCleanAssistantCount', { count: cleanPreview.assistantLines })}</li>
            <li>{t('oocCleanMemoryCount', { count: cleanPreview.memoryNotes + cleanPreview.checkpointLines })}</li>
            <li>{t('oocCleanUserCount', { count: cleanPreview.userMessages })}</li>
          </ul>
          <label className={styles.hint}>
            <input
              type="checkbox"
              checked={cleanMemory}
              onChange={(event) => setCleanMemory(event.target.checked)}
            />{' '}
            {t('oocCleanMemoryOption')}
          </label>
          <br />
          <label className={styles.hint}>
            <input
              type="checkbox"
              checked={stripUserMeta}
              onChange={(event) => setStripUserMeta(event.target.checked)}
            />{' '}
            {t('oocCleanUserOption')}
          </label>
        </Modal>
      ) : null}
</Modal>
  )
}
