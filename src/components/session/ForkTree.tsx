import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { Modal } from '../base/Modal.js'
import { Button } from '../base/Button.js'
import { selectSession, useChatStore } from '../../services/chat/store.js'
import { getMode } from '../../core/modes/registry.js'
import type { Session, SessionSummary } from '../../services/chat/types.js'
import styles from './ForkTree.module.css'

/** 从任意会话沿 forkedFrom 往上找到这条线的根 */
const rootOf = (start: SessionSummary, byId: Map<string, SessionSummary>): SessionSummary => {
  let current = start
  const seen = new Set<string>()
  while (current.forkedFrom && byId.has(current.forkedFrom) && !seen.has(current.forkedFrom)) {
    seen.add(current.forkedFrom)
    current = byId.get(current.forkedFrom) as SessionSummary
  }
  return current
}

/**
 * IF 线树：主线往下走，IF 线像树杈一样从某一拍/某一章分出去，各自还能继续长。
 * 点任意节点切到那条线；原线不动。
 */
export const ForkTree = ({ session, onClose }: { session: Session; onClose: () => void }) => {
  const t = useTranslate()
  const sessions = useChatStore((state) => state.sessions)
  const byId = new Map(sessions.map((item) => [item.id, item]))
  const self = byId.get(session.id) ?? {
    ...session,
    forkedFromTitle: session.forkedFromTitle,
  }
  const root = rootOf(self, byId)
  const members = sessions.filter((item) => rootOf(item, byId).id === root.id && !item.deletedAt)
  const children = new Map<string, SessionSummary[]>()
  for (const member of members) {
    if (!member.forkedFrom) {
      continue
    }
    const list = children.get(member.forkedFrom) ?? []
    list.push(member)
    children.set(member.forkedFrom, list)
  }
  const sortKids = (list: SessionSummary[]) => list.sort((a, b) => a.createdAt - b.createdAt)

  const forkLabel = (node: SessionSummary): string => {
    const point = node.forkPoint
    if (!point) {
      return ''
    }
    const [kind, raw] = point.split(':')
    const value = Number(raw)
    if (!Number.isFinite(value)) {
      return ''
    }
    if (kind === 'turn') {
      return t('forkPointTurn', { turn: value })
    }
    if (kind === 'chapter') {
      return t('forkPointChapter', { chapter: value + 1 })
    }
    return ''
  }

  const renderNode = (node: SessionSummary, depth: number) => {
    const kids = sortKids(children.get(node.id) ?? [])
    const current = node.id === session.id
    const label = forkLabel(node)
    return (
      <div key={node.id}>
        <button
          type="button"
          className={current ? styles.nodeActive : styles.node}
          style={{ paddingLeft: 10 + depth * 18 }}
          onClick={() => {
            if (!current) {
              selectSession(node.id)
            }
            onClose()
          }}
        >
          {depth > 0 ? <span className={styles.branch}>└</span> : null}
          <span className={styles.nodeText}>
            <span className={styles.nodeTitle}>{node.title || t('untitledChat')}</span>
            <span className={styles.nodeMeta}>
              {depth === 0 ? t('forkLineMain') : label}
              {node.mode
                ? ` · ${t((getMode(node.mode)?.labelKey ?? 'modeChat') as TranslationKey)}`
                : ''}
              {kids.length > 0 ? ` · ${t('forkTreeBranches', { count: kids.length })}` : ''}
              {current ? ` · ${t('forkTreeCurrent')}` : ''}
            </span>
          </span>
        </button>
        {kids.map((kid) => renderNode(kid, depth + 1))}
      </div>
    )
  }

  return (
    <Modal
      title={t('forkTreeTitle')}
      closable
      onClose={onClose}
      footer={
        <>
          {session.id !== root.id ? (
            <Button
              size="m"
              variant="outlined"
              onClick={() => {
                selectSession(root.id)
                onClose()
              }}
            >
              {t('forkTreeBackToMain')}
            </Button>
          ) : null}
          <Button size="m" onClick={onClose}>
            {t('composerDone')}
          </Button>
        </>
      }
    >
      <p className={styles.hint}>{t('forkTreeSummary', { count: members.length })}</p>
      <div className={styles.tree}>{renderNode(root, 0)}</div>
      {members.length <= 1 ? <p className={styles.hint}>{t('forkTreeHint')}</p> : null}
    </Modal>
  )
}
