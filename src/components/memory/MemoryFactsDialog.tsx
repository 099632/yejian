import { useCallback, useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  findFactConflicts,
  invalidateConflict,
  type FactConflict,
} from '../../core/knowledge/conflicts.js'
import {
  knowledgeScopeOfSession,
  loadKnowledgeSnapshot,
  saveKnowledgeSnapshot,
} from '../../core/knowledge/store.js'
import { emptyKnowledgeSnapshot } from '../../core/knowledge/types.js'
import type {
  KnowledgeAnchor,
  KnowledgeAnchorType,
  KnowledgeEvent,
  KnowledgeFact,
  KnowledgeSnapshot,
} from '../../core/knowledge/types.js'
import { formatTime } from '../../services/apiCalls.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import styles from './MemoryFactsDialog.module.css'

type Tab = 'all' | 'fact' | 'event' | 'anchor'

type Draft =
  | { kind: 'fact'; id: string; a: string; b: string; c: string }
  | { kind: 'event'; id: string; a: string; b: string }
  | { kind: 'anchor'; id: string; a: KnowledgeAnchorType; b: string }

const ANCHOR_TYPES: KnowledgeAnchorType[] = ['promise', 'secret', 'turning', 'foreshadow', 'pin']

/**
 * 结构化记忆的独立窗口：一条记忆 = 一张卡片，点开可编辑/失效/删除。
 * 以前是平铺在「记忆与上下文」面板里的一长串文本，手机上既难读也没法改。
 */
export const MemoryFactsDialog = ({
  sessionId,
  onClose,
}: {
  sessionId: string
  onClose: () => void
}) => {
  const t = useTranslate()
  const [snapshot, setSnapshot] = useState<KnowledgeSnapshot | null>(null)
  const [conflicts, setConflicts] = useState<FactConflict[]>([])
  const [tab, setTab] = useState<Tab>('all')
  const [editing, setEditing] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [clearArmed, setClearArmed] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await loadKnowledgeSnapshot(knowledgeScopeOfSession(sessionId))
      setSnapshot(data)
      setConflicts(findFactConflicts(data.facts))
    } catch {
      setSnapshot(null)
      setConflicts([])
    }
  }, [sessionId])

  useEffect(() => {
    void load()
  }, [load])

  const apply = async (
    next: KnowledgeSnapshot,
    toastKey: 'memoryFactsSaved' | 'memoryFactDeleted' | 'memoryFactsCleared' = 'memoryFactsSaved'
  ) => {
    if (busy) {
      return
    }
    setBusy(true)
    try {
      const value = { ...next, updatedAt: Date.now() }
      await saveKnowledgeSnapshot(value)
      setSnapshot(value)
      setConflicts(findFactConflicts(value.facts))
      showToast({ key: toastKey })
    } catch {
      showToast({ key: 'copyFailed', type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const remove = async (kind: 'fact' | 'event' | 'anchor', id: string) => {
    if (!snapshot) {
      return
    }
    const next = { ...snapshot }
    if (kind === 'fact') {next.facts = snapshot.facts.filter((item) => item.id !== id)}
    if (kind === 'event') {next.events = snapshot.events.filter((item) => item.id !== id)}
    if (kind === 'anchor') {next.anchors = snapshot.anchors.filter((item) => item.id !== id)}
    setEditing(null)
    await apply(next, 'memoryFactDeleted')
  }

  const save = async () => {
    if (!snapshot || !editing) {
      return
    }
    const now = Date.now()
    const next = { ...snapshot }
    if (editing.kind === 'fact') {
      next.facts = snapshot.facts.map((item) =>
        item.id === editing.id
          ? { ...item, subjectName: editing.a, predicate: editing.b, objectName: editing.c, updatedAt: now }
          : item
      )
    } else if (editing.kind === 'event') {
      next.events = snapshot.events.map((item) =>
        item.id === editing.id ? { ...item, at: editing.a, summary: editing.b } : item
      )
    } else {
      next.anchors = snapshot.anchors.map((item) =>
        item.id === editing.id
          ? { ...item, type: editing.a, text: editing.b, updatedAt: now }
          : item
      )
    }
    setEditing(null)
    await apply(next)
  }

  const invalidate = async (id: string) => {
    if (!snapshot) {
      return
    }
    const now = Date.now()
    await apply({
      ...snapshot,
      facts: snapshot.facts.map((item) =>
        item.id === id
          ? { ...item, validTo: new Date(now).toISOString(), invalidatedBy: 'user', updatedAt: now }
          : item
      ),
    })
  }

  const clearAll = async () => {
    if (!clearArmed) {
      setClearArmed(true)
      return
    }
    if (!snapshot) {
      return
    }
    setClearArmed(false)
    setEditing(null)
    // 只清这一层（事实/事件/锚点），摘要、笔记、原文都不动
    await apply({ ...emptyKnowledgeSnapshot(snapshot.scope), updatedAt: Date.now() }, 'memoryFactsCleared')
  }

  const facts = [...(snapshot?.facts ?? [])].sort((a, b) => b.updatedAt - a.updatedAt)
  const events = [...(snapshot?.events ?? [])].sort((a, b) => b.createdAt - a.createdAt)
  const anchors = [...(snapshot?.anchors ?? [])].sort((a, b) => b.updatedAt - a.updatedAt)
  const total = facts.length + events.length + anchors.length
  const empty = total === 0

  const factCard = (fact: KnowledgeFact) => {
    if (editing?.kind === 'fact' && editing.id === fact.id) {
      return (
        <div key={fact.id} className={styles.card}>
          <div className={styles.form}>
            <input value={editing.a} onChange={(event) => setEditing({ ...editing, a: event.target.value })} placeholder={t('memoryFactSubject')} />
            <input value={editing.b} onChange={(event) => setEditing({ ...editing, b: event.target.value })} placeholder={t('memoryFactPredicate')} />
            <input value={editing.c} onChange={(event) => setEditing({ ...editing, c: event.target.value })} placeholder={t('memoryFactObject')} />
            <div className={styles.actions}>
              <Button size="s" variant="outlined" onClick={() => setEditing(null)}>{t('cancel')}</Button>
              <Button size="s" onClick={() => void save()}>{t('save')}</Button>
            </div>
          </div>
        </div>
      )
    }
    return (
      <div key={fact.id} className={styles.card}>
        <div className={styles.cardHead}>
          <span className={styles.kind}>{t('memoryFactKindFact')}</span>
          <span className={`${styles.cardText} ${fact.validTo ? styles.invalid : ''}`}>
            {fact.subjectName} · {fact.predicate} · {fact.objectName}
          </span>
        </div>
        <div className={styles.cardMeta}>
          <span>{formatTime(fact.updatedAt)}</span>
          {fact.validTo ? <span>{t('memoryFactInvalid')}</span> : null}
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.ghost}
            onClick={() =>
              setEditing({ kind: 'fact', id: fact.id, a: fact.subjectName, b: fact.predicate, c: fact.objectName })
            }
          >
            {t('edit')}
          </button>
          {fact.validTo ? null : (
            <button type="button" className={styles.ghost} onClick={() => void invalidate(fact.id)}>
              {t('memoryFactInvalidate')}
            </button>
          )}
          <button type="button" className={`${styles.ghost} ${styles.danger}`} onClick={() => void remove('fact', fact.id)}>
            {t('delete')}
          </button>
        </div>
      </div>
    )
  }

  const eventCard = (event: KnowledgeEvent) => {
    if (editing?.kind === 'event' && editing.id === event.id) {
      return (
        <div key={event.id} className={styles.card}>
          <div className={styles.form}>
            <input value={editing.a} onChange={(value) => setEditing({ ...editing, a: value.target.value })} placeholder={t('memoryEventAt')} />
            <textarea rows={3} value={editing.b} onChange={(value) => setEditing({ ...editing, b: value.target.value })} />
            <div className={styles.actions}>
              <Button size="s" variant="outlined" onClick={() => setEditing(null)}>{t('cancel')}</Button>
              <Button size="s" onClick={() => void save()}>{t('save')}</Button>
            </div>
          </div>
        </div>
      )
    }
    return (
      <div key={event.id} className={styles.card}>
        <div className={styles.cardHead}>
          <span className={`${styles.kind} ${styles.kindEvent}`}>{t('memoryFactKindEvent')}</span>
          <span className={styles.cardText}>{event.summary}</span>
        </div>
        <div className={styles.cardMeta}>
          <span>{event.at}</span>
          <span>{formatTime(event.createdAt)}</span>
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.ghost} onClick={() => setEditing({ kind: 'event', id: event.id, a: event.at, b: event.summary })}>
            {t('edit')}
          </button>
          <button type="button" className={`${styles.ghost} ${styles.danger}`} onClick={() => void remove('event', event.id)}>
            {t('delete')}
          </button>
        </div>
      </div>
    )
  }

  const anchorCard = (anchor: KnowledgeAnchor) => {
    if (editing?.kind === 'anchor' && editing.id === anchor.id) {
      return (
        <div key={anchor.id} className={styles.card}>
          <div className={styles.form}>
            <select value={editing.a} onChange={(event) => setEditing({ ...editing, a: event.target.value as KnowledgeAnchorType })}>
              {ANCHOR_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type === 'promise'
                    ? t('memoryAnchorType_promise')
                    : type === 'secret'
                      ? t('memoryAnchorType_secret')
                      : type === 'turning'
                        ? t('memoryAnchorType_turning')
                        : type === 'foreshadow'
                          ? t('memoryAnchorType_foreshadow')
                          : t('memoryAnchorType_pin')}
                </option>
              ))}
            </select>
            <textarea rows={3} value={editing.b} onChange={(event) => setEditing({ ...editing, b: event.target.value })} />
            <div className={styles.actions}>
              <Button size="s" variant="outlined" onClick={() => setEditing(null)}>{t('cancel')}</Button>
              <Button size="s" onClick={() => void save()}>{t('save')}</Button>
            </div>
          </div>
        </div>
      )
    }
    return (
      <div key={anchor.id} className={styles.card}>
        <div className={styles.cardHead}>
          <span className={`${styles.kind} ${styles.kindAnchor}`}>
            {anchor.type === 'promise'
              ? t('memoryAnchorType_promise')
              : anchor.type === 'secret'
                ? t('memoryAnchorType_secret')
                : anchor.type === 'turning'
                  ? t('memoryAnchorType_turning')
                  : anchor.type === 'foreshadow'
                    ? t('memoryAnchorType_foreshadow')
                    : t('memoryAnchorType_pin')}
          </span>
          <span className={styles.cardText}>{anchor.text}</span>
        </div>
        <div className={styles.cardMeta}>
          <span>{formatTime(anchor.updatedAt)}</span>
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.ghost} onClick={() => setEditing({ kind: 'anchor', id: anchor.id, a: anchor.type, b: anchor.text })}>
            {t('edit')}
          </button>
          <button type="button" className={`${styles.ghost} ${styles.danger}`} onClick={() => void remove('anchor', anchor.id)}>
            {t('delete')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <Modal
      title={t('memoryFactsDialogTitle')}
      closable
      onClose={onClose}
      footer={
        <>
          {total > 0 ? (
            <button
              type="button"
              className={styles.clearAll}
              disabled={busy}
              onClick={() => void clearAll()}
            >
              {t(clearArmed ? 'memoryFactsClearConfirm' : 'memoryFactsClearAll')}
            </button>
          ) : null}
          <Button onClick={onClose}>{t('close')}</Button>
        </>
      }
    >
      <div className={styles.body}>
        {conflicts.map((conflict) => (
          <div key={conflict.key} className={styles.conflict}>
            <span className={styles.conflictHead}>
              {t('memoryConflictTitle', { subject: conflict.subjectName, predicate: conflict.predicate })}
            </span>
            {conflict.facts.map((fact) => (
              <div key={fact.id} className={styles.conflictRow}>
                <span className={styles.conflictValue}>{fact.objectName}</span>
                <span className={styles.cardMeta}>{formatTime(fact.updatedAt)}</span>
                <button
                  type="button"
                  className={styles.ghost}
                  disabled={busy}
                  onClick={() => {
                    if (snapshot) {
                      void apply({ ...snapshot, facts: invalidateConflict(snapshot.facts, conflict, fact.id) })
                    }
                  }}
                >
                  {fact.id === conflict.latestId ? t('memoryConflictKeepLatest') : t('memoryConflictKeep')}
                </button>
              </div>
            ))}
          </div>
        ))}

        <div className={styles.tabs}>
          {(['all', 'fact', 'event', 'anchor'] as Tab[]).map((key) => (
            <button
              key={key}
              type="button"
              className={`${styles.tab} ${tab === key ? styles.tabActive : ''}`}
              onClick={() => setTab(key)}
            >
              {key === 'all'
                ? t('memoryFactsTab_all')
                : key === 'fact'
                  ? t('memoryFactsTab_fact')
                  : key === 'event'
                    ? t('memoryFactsTab_event')
                    : t('memoryFactsTab_anchor')}
            </button>
          ))}
        </div>

        {empty ? <p className={styles.empty}>{t('memoryFactsEmpty')}</p> : null}
        <div className={styles.cards}>
          {tab === 'all' || tab === 'fact' ? facts.map(factCard) : null}
          {tab === 'all' || tab === 'event' ? events.map(eventCard) : null}
          {tab === 'all' || tab === 'anchor' ? anchors.map(anchorCard) : null}
        </div>
      </div>
    </Modal>
  )
}
