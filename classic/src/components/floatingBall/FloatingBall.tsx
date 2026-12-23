import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  getClassicAppearance,
  subscribeClassicAppearance,
} from '../../services/classicAppearance.js'
import { useChatStore } from '../../services/chat/store.js'
import { exportSelectedHistory } from '../../services/chat/backup.js'
import { writeAutoBackup } from '../../services/chat/autoBackup.js'
import { downloadBlob } from '../../services/download.js'
import { showToast } from '../base/toastState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import styles from './FloatingBall.module.css'

const POS_KEY = 'yejian:classic-floating-ball-pos'
const BALL_SIZE = 48
const SNAP_MARGIN = 8
const DRAG_THRESHOLD = 6
const TUCK_VISIBLE = 18
const TUCK_SCALE = 0.85
const AUTO_TUCK_MS = 3000

type Pos = { x: number; y: number }

const loadPos = (): Pos | null => {
  try {
    const parsed = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null') as Partial<Pos>
    if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
      return { x: parsed.x, y: parsed.y }
    }
  } catch {
    // 忽略
  }
  return null
}

const defaultPos = (): Pos => ({
  x: window.innerWidth - BALL_SIZE - SNAP_MARGIN,
  y: Math.round(window.innerHeight * 0.22),
})

/** 消息页悬浮球：拖动、贴边收起、图片/单字/圆点、快捷导出与回到顶部/最新。 */
export const FloatingBall = () => {
  const t = useTranslate()
  const extra = useSyncExternalStore(subscribeClassicAppearance, getClassicAppearance)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<Pos>(() => loadPos() ?? defaultPos())
  const [expanded, setExpanded] = useState(true)
  const [nonce, setNonce] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [pressed, setPressed] = useState(false)
  const visualRef = useRef<HTMLSpanElement>(null)
  const lastTapRef = useRef(0)
  const justExpandedRef = useRef(false)
  const session = useChatStore((state) =>
    state.activeId ? state.sessionCache[state.activeId] : undefined
  )
  const dragRef = useRef<{
    sx: number
    sy: number
    ox: number
    oy: number
    cx: number
    cy: number
    moved: boolean
  } | null>(null)

  useEffect(() => {
    if (!extra.floatingBall || !extra.floatingBallTuck || open || dragging) {
      return
    }
    const timer = window.setTimeout(() => setExpanded(false), AUTO_TUCK_MS)
    return () => window.clearTimeout(timer)
  }, [extra.floatingBall, extra.floatingBallTuck, open, dragging, nonce])

  if (!extra.floatingBall || !session) {
    return null
  }

  const savePos = (next: Pos) => {
    setPos(next)
    try {
      localStorage.setItem(POS_KEY, JSON.stringify(next))
    } catch {
      // 忽略
    }
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    justExpandedRef.current = !expanded
    setPressed(true)
    setExpanded(true)
    const rect = event.currentTarget.getBoundingClientRect()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      sx: event.clientX,
      sy: event.clientY,
      ox: rect.left,
      oy: rect.top,
      cx: rect.left,
      cy: rect.top,
      moved: false,
    }
    setDragging(true)
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag) {
      return
    }
    const dx = event.clientX - drag.sx
    const dy = event.clientY - drag.sy
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < DRAG_THRESHOLD) {
      return
    }
    drag.moved = true
    drag.cx = Math.min(Math.max(SNAP_MARGIN, drag.ox + dx), window.innerWidth - BALL_SIZE - SNAP_MARGIN)
    drag.cy = Math.min(Math.max(SNAP_MARGIN, drag.oy + dy), window.innerHeight - BALL_SIZE - SNAP_MARGIN)
    visualRef.current?.style.setProperty('--ball-tilt', `${Math.max(-5, Math.min(5, dx / 10)).toFixed(2)}deg`)
    setPos({ x: drag.cx, y: drag.cy })
  }

  const openPanel = () => {
    const action = extra.floatingBallAction
    if (action === 'none') {
      return
    }
    if (action === 'double') {
      const now = Date.now()
      if (now - lastTapRef.current > 280) {
        lastTapRef.current = now
        return
      }
      lastTapRef.current = 0
    }
    setOpen(true)
  }

  const onPointerUp = () => {
    const drag = dragRef.current
    dragRef.current = null
    setDragging(false)
    setPressed(false)
    visualRef.current?.style.setProperty('--ball-tilt', '0deg')
    if (!drag) {
      return
    }
    if (!drag.moved) {
      if (justExpandedRef.current) {
        justExpandedRef.current = false
        setNonce((value) => value + 1)
        return
      }
      openPanel()
      return
    }
    savePos({ x: drag.cx, y: drag.cy })
    setExpanded(true)
    setNonce((value) => value + 1)
  }

  const exportChat = async () => {
    if (!session) {
      showToast(t('ballNoSession'))
      return
    }
    try {
      const { name, blob } = await exportSelectedHistory([session.id])
      downloadBlob(name, blob)
      showToast(t('ballExportDone'))
      setOpen(false)
    } catch {
      showToast(t('ballExportFailed'))
    }
  }

  const backupNow = async () => {
    const ok = await writeAutoBackup()
    showToast(ok ? t('ballBackupDone') : t('ballBackupUnavailable'))
    if (ok) {
      setOpen(false)
    }
  }

  const scrollToTop = () => {
    document.querySelectorAll<HTMLElement>('[data-message-scroll]').forEach((element) => {
      element.scrollTo({ top: 0, behavior: 'smooth' })
    })
    setOpen(false)
  }

  const side = pos.x + BALL_SIZE / 2 < window.innerWidth / 2 ? 'left' : 'right'
  const tuckedX = side === 'left' ? -(BALL_SIZE - TUCK_VISIBLE) : window.innerWidth - TUCK_VISIBLE
  const ballStyle: CSSProperties = {
    left: expanded ? pos.x : tuckedX,
    top: pos.y,
    transform: expanded ? 'scale(1)' : `scale(${TUCK_SCALE})`,
    opacity: expanded ? 1 : 0.85,
  }
  const icon = extra.floatingBallIcon
  const image = extra.floatingBallImage

  return (
    <>
      <button
        type="button"
        className={`${styles.ball} ${dragging ? styles.dragging : ''} ${pressed ? styles.pressed : ''}`}
        style={ballStyle}
        aria-label={t('floatingBallName')}
        data-floating-ball
        data-ball-motion={extra.floatingBallMotion}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <span ref={visualRef} className={styles.ballVisual} aria-hidden="true">
          {icon === 'custom' && image ? (
            <img className={styles.ballIcon} src={image} alt="" draggable={false} />
          ) : icon === 'char' ? (
            <span className={styles.ballChar}>夜</span>
          ) : icon === 'dot' ? (
            <span className={styles.ballDot} />
          ) : (
            <img className={styles.ballIcon} src="./icon.svg" alt="" draggable={false} />
          )}
        </span>
      </button>
      {open ? (
        <>
          <div
            className={styles.backdrop}
            onPointerDown={(event) => {
              event.preventDefault()
              setOpen(false)
            }}
          />
          <div className={styles.sheet} role="dialog" aria-label={t('ballQuickTitle')}>
            <div className={styles.sheetHead}>
              <span className={styles.sheetTitle}>{t('ballQuickTitle')}</span>
              <button type="button" className={styles.sheetClose} onClick={() => setOpen(false)} aria-label={t('close')}>
                ×
              </button>
            </div>
            <div className={styles.sheetBody}>
              <button type="button" className={styles.primary} onClick={() => void exportChat()}>
                {t('ballExportChat')}
              </button>
              <button type="button" className={styles.secondary} onClick={() => void backupNow()}>
                {t('ballBackupNow')}
              </button>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('yejian:scroll-latest'))
                  setOpen(false)
                }}
              >
                {t('ballLatest')}
              </button>
              <button type="button" className={styles.secondary} onClick={scrollToTop}>
                {t('ballTop')}
              </button>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => {
                  setOpen(false)
                  openSettings('floating')
                }}
              >
                {t('ballOpenSettings')}
              </button>
            </div>
          </div>
        </>
      ) : null}
    </>
  )
}
