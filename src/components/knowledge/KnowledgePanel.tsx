import { useEffect, useRef, useState } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { Modal } from '../base/Modal.js'
import { Button } from '../base/Button.js'
import type { StoryScope } from '../../core/modes/types.js'
import type {
  KnowledgeAnchor,
  KnowledgeAnchorType,
  KnowledgeFact,
  KnowledgeSnapshot,
} from '../../core/knowledge/types.js'
import { loadKnowledgeSnapshot, saveKnowledgeSnapshot } from '../../core/knowledge/store.js'
import {
  knowledgeExportPayload,
  mergeKnowledge,
  parseKnowledgeExport,
} from '../../core/knowledge/normalize.js'
import { showToast } from '../base/toastState.js'
import styles from './KnowledgePanel.module.css'

const ANCHOR_TYPES: KnowledgeAnchorType[] = ['promise', 'secret', 'turning', 'foreshadow', 'pin']

type Samples = {
  anchor: string
  fact: string
  event: string
}

/** 空记忆库的示例：按作用域给三条像样的条目，帮用户看懂该往里放什么 */
const samplesFor = (kind: StoryScope['kind'], t: (key: TranslationKey) => string): Samples => {
  if (kind === 'world') {
    return {
      anchor: t('knowledgeExampleAnchorWorld'),
      fact: t('knowledgeExampleFactWorld'),
      event: t('knowledgeExampleEventWorld'),
    }
  }
  if (kind === 'project') {
    return {
      anchor: t('knowledgeExampleAnchorWrite'),
      fact: t('knowledgeExampleFactWrite'),
      event: t('knowledgeExampleEventWrite'),
    }
  }
  return {
    anchor: t('knowledgeExampleAnchorChat'),
    fact: t('knowledgeExampleFactChat'),
    event: t('knowledgeExampleEventChat'),
  }
}

const splitFact = (example: string): [string, string, string] => {
  const [subject = '', predicate = '', object = ''] = example.split('｜')
  return [subject, predicate, object]
}

/** 记忆库面板：按 scope 查看/删除事实、锚点、事件，并支持手动添加 */
export const KnowledgePanel = ({
  open,
  scope,
  onClose,
}: {
  open: boolean
  scope: StoryScope | null
  onClose: () => void
}) => {
  const t = useTranslate()
  const [snapshot, setSnapshot] = useState<KnowledgeSnapshot | null>(null)
  const [anchorText, setAnchorText] = useState('')
  const [anchorType, setAnchorType] = useState<KnowledgeAnchorType>('pin')
  const [factSubject, setFactSubject] = useState('')
  const [factPredicate, setFactPredicate] = useState('')
  const [factObject, setFactObject] = useState('')
  const [busy, setBusy] = useState(false)
  const importRef = useRef<HTMLInputElement>(null)

  const scopeKind = scope?.kind
  const scopeId = scope?.id
  useEffect(() => {
    if (!open || scopeKind === undefined || scopeId === undefined) {
      return
    }
    let alive = true
    setBusy(true)
    void loadKnowledgeSnapshot({ kind: scopeKind, id: scopeId })
      .then((next) => {
        if (alive) {
          setSnapshot(next)
        }
      })
      .finally(() => {
        if (alive) {
          setBusy(false)
        }
      })
    return () => {
      alive = false
    }
  }, [open, scopeKind, scopeId])

  const persist = async (next: KnowledgeSnapshot) => {
    setSnapshot(next)
    await saveKnowledgeSnapshot(next)
  }

  const samples = scope ? samplesFor(scope.kind, t) : null

  /** 把示例写进当前作用域；只在用户点按钮时发生，不自动污染记忆库 */
  const loadExamples = async () => {
    if (!snapshot || !samples) {
      return
    }
    const now = Date.now()
    const [subject, predicate, object] = splitFact(samples.fact)
    await persist({
      ...snapshot,
      anchors: [
        ...snapshot.anchors,
        {
          id: `anchor-sample-${now.toString(36)}`,
          scope: snapshot.scope,
          type: 'pin',
          text: samples.anchor,
          pinned: true,
          resolved: false,
          createdAt: now,
          updatedAt: now,
        },
      ],
      facts: [
        ...snapshot.facts,
        {
          id: `fact-sample-${now.toString(36)}`,
          scope: snapshot.scope,
          subjectName: subject,
          predicate,
          objectName: object,
          confidence: 1,
          createdAt: now,
          updatedAt: now,
        },
      ],
      events: [
        ...snapshot.events,
        {
          id: `event-sample-${now.toString(36)}`,
          scope: snapshot.scope,
          at: '',
          participants: [],
          witnesses: [],
          summary: samples.event,
          importance: 1,
          createdAt: now,
        },
      ],
    })
    showToast({ key: 'knowledgeExampleLoaded' })
  }

  const removeAnchor = (id: string) =>
    snapshot && persist({ ...snapshot, anchors: snapshot.anchors.filter((item) => item.id !== id) })
  const togglePin = (anchor: KnowledgeAnchor) =>
    snapshot &&
    persist({
      ...snapshot,
      anchors: snapshot.anchors.map((item) =>
        item.id === anchor.id ? { ...item, pinned: !item.pinned } : item
      ),
    })
  const removeFact = (id: string) =>
    snapshot && persist({ ...snapshot, facts: snapshot.facts.filter((item) => item.id !== id) })
  const removeEvent = (id: string) =>
    snapshot && persist({ ...snapshot, events: snapshot.events.filter((item) => item.id !== id) })

  const exportJson = () => {
    if (!snapshot) {
      return
    }
    const blob = new Blob([JSON.stringify(knowledgeExportPayload(snapshot), null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `yejian-knowledge-${snapshot.scope.kind}-${snapshot.scope.id}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  const importJson = async (file: File) => {
    const parsed = parseKnowledgeExport(JSON.parse(await file.text()))
    if (!parsed || !snapshot) {
      showToast({ key: 'knowledgeImportFailed', type: 'error' })
      return
    }
    const incoming = {
      ...parsed,
      scope: snapshot.scope,
      facts: parsed.facts.map((fact) => ({ ...fact, scope: snapshot.scope })),
      events: parsed.events.map((event) => ({ ...event, scope: snapshot.scope })),
      anchors: parsed.anchors.map((anchor) => ({ ...anchor, scope: snapshot.scope })),
    }
    await persist(
      mergeKnowledge(snapshot, {
        facts: incoming.facts,
        events: incoming.events,
        anchors: incoming.anchors,
      })
    )
    showToast({ key: 'knowledgeImportOk' })
  }

  const addAnchor = async () => {
    if (!snapshot || !anchorText.trim()) {
      return
    }
    const now = Date.now()
    await persist({
      ...snapshot,
      anchors: [
        ...snapshot.anchors,
        {
          id: `anchor-manual-${now.toString(36)}`,
          scope: snapshot.scope,
          type: anchorType,
          text: anchorText.trim(),
          pinned: true,
          resolved: false,
          createdAt: now,
          updatedAt: now,
        },
      ],
    })
    setAnchorText('')
  }

  const addFact = async () => {
    if (!snapshot || !factSubject.trim() || !factPredicate.trim() || !factObject.trim()) {
      return
    }
    const now = Date.now()
    const fact: KnowledgeFact = {
      id: `fact-manual-${now.toString(36)}`,
      scope: snapshot.scope,
      subjectName: factSubject.trim(),
      predicate: factPredicate.trim(),
      objectName: factObject.trim(),
      confidence: 1,
      createdAt: now,
      updatedAt: now,
    }
    await persist({ ...snapshot, facts: [...snapshot.facts, fact] })
    setFactSubject('')
    setFactPredicate('')
    setFactObject('')
  }

  if (!open || !scope) {
    return null
  }

  return (
    <Modal
      title={t('knowledgePanelTitle')}
      closable
      onClose={onClose}
      footer={
        <Button size="m" onClick={onClose}>
          {t('composerDone')}
        </Button>
      }
    >
      {!snapshot || busy ? (
        <div className={styles.empty}>{t('sessionLoading')}</div>
      ) : (
        <>
          <div className={styles.hint}>{t('knowledgeManualHint')}</div>
          <div className={styles.hint} style={{ marginTop: 4 }}>
            {t('knowledgeExampleHint')}
          </div>
          <div className={styles.form} style={{ marginBottom: 12 }}>
            <Button size="s" variant="outlined" onClick={exportJson}>
              {t('knowledgeExport')}
            </Button>
            <Button size="s" variant="outlined" onClick={() => importRef.current?.click()}>
              {t('knowledgeImport')}
            </Button>
            <Button size="s" variant="outlined" onClick={() => void loadExamples()}>
              {t('knowledgeLoadExample')}
            </Button>
            <input
              ref={importRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) {
                  void importJson(file)
                }
                event.target.value = ''
              }}
            />
          </div>
          <div className={styles.section}>
            <div className={styles.sectionTitle}>
              <span>{t('knowledgeAnchors')}</span>
              <span className={styles.itemMeta}>{snapshot.anchors.length}</span>
            </div>
            {snapshot.anchors.length === 0 && samples ? (
              <div className={styles.exampleItem}>
                <span className={styles.exampleTag}>{t('progressExampleTag')}</span>
                <span className={styles.itemText}>📌 {samples.anchor}</span>
              </div>
            ) : null}
            {snapshot.anchors.map((anchor) => (
              <div key={anchor.id} className={styles.item}>
                <div className={styles.itemText}>
                  {anchor.pinned ? '📌 ' : ''}
                  {anchor.text}
                  <div className={styles.itemMeta}>{anchor.type}</div>
                </div>
                <Button size="s" variant="outlined" onClick={() => void togglePin(anchor)}>
                  {t('knowledgePin')}
                </Button>
                <Button size="s" variant="outlined" onClick={() => void removeAnchor(anchor.id)}>
                  {t('knowledgeDelete')}
                </Button>
              </div>
            ))}
            <div className={styles.form}>
              <select
                className={styles.input}
                value={anchorType}
                onChange={(event) => setAnchorType(event.target.value as KnowledgeAnchorType)}
              >
                {ANCHOR_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
              <input
                className={styles.input}
                value={anchorText}
                placeholder={t('knowledgeAnchorText')}
                onChange={(event) => setAnchorText(event.target.value)}
              />
              <Button size="s" onClick={() => void addAnchor()}>
                {t('knowledgeAddAnchor')}
              </Button>
            </div>
          </div>

          <div className={styles.section}>
            <div className={styles.sectionTitle}>
              <span>{t('knowledgeFacts')}</span>
              <span className={styles.itemMeta}>{snapshot.facts.length}</span>
            </div>
            {snapshot.facts.length === 0 && samples ? (
              <div className={styles.exampleItem}>
                <span className={styles.exampleTag}>{t('progressExampleTag')}</span>
                <span className={styles.itemText}>{splitFact(samples.fact).join('｜')}</span>
              </div>
            ) : null}
            {snapshot.facts.map((fact) => (
              <div key={fact.id} className={styles.item}>
                <div className={styles.itemText}>
                  {fact.subjectName}｜{fact.predicate}｜{fact.objectName}
                  {fact.validTo ? <div className={styles.itemMeta}>已失效</div> : null}
                </div>
                <Button size="s" variant="outlined" onClick={() => void removeFact(fact.id)}>
                  {t('knowledgeDelete')}
                </Button>
              </div>
            ))}
            <div className={styles.form}>
              <input
                className={styles.input}
                value={factSubject}
                placeholder={t('knowledgeSubject')}
                onChange={(event) => setFactSubject(event.target.value)}
              />
              <input
                className={styles.input}
                value={factPredicate}
                placeholder={t('knowledgePredicate')}
                onChange={(event) => setFactPredicate(event.target.value)}
              />
              <input
                className={styles.input}
                value={factObject}
                placeholder={t('knowledgeObject')}
                onChange={(event) => setFactObject(event.target.value)}
              />
              <Button size="s" onClick={() => void addFact()}>
                {t('knowledgeAddFact')}
              </Button>
            </div>
          </div>

          <div className={styles.section}>
            <div className={styles.sectionTitle}>
              <span>{t('knowledgeEvents')}</span>
              <span className={styles.itemMeta}>{snapshot.events.length}</span>
            </div>
            {snapshot.events.length === 0 && samples ? (
              <div className={styles.exampleItem}>
                <span className={styles.exampleTag}>{t('progressExampleTag')}</span>
                <span className={styles.itemText}>{samples.event}</span>
              </div>
            ) : null}
            {snapshot.events.map((event) => (
              <div key={event.id} className={styles.item}>
                <div className={styles.itemText}>
                  {event.at ? `${event.at}｜` : ''}
                  {event.summary}
                </div>
                <Button size="s" variant="outlined" onClick={() => void removeEvent(event.id)}>
                  {t('knowledgeDelete')}
                </Button>
              </div>
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}
