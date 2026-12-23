import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useSettings } from '../../services/settings.js'
import { useChatStore } from '../../services/chat/store.js'
import { exportSession, type ExportFormat } from '../../services/chat/exportConversation.js'
import { saveZipBackup } from '../../services/chat/zipBackup.js'
import {
  chooseNativeBackupFolder,
  getNativeBackupFolder,
  nativeBackupFolderAvailable,
} from '../../services/nativeBackup.js'
import { showToast } from '../base/toastState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { useScrollLatest } from '../messages/scrollLatestState.js'
import styles from './FloatingBall.module.css'

const POS_KEY = 'yejian:floating-ball-pos'
const BALL_SIZE = 48
const SNAP_MARGIN = 8
const DRAG_THRESHOLD = 6
/** 贴边收起时露出的宽度 */
const TUCK_VISIBLE = 18
/** 贴边收起时的缩放比例 */
const TUCK_SCALE = 0.85
/** 几秒不操作就自动缩进去 */
const AUTO_TUCK_MS = 3000
const FORMATS: ExportFormat[] = ['md', 'html', 'json', 'txt']

type Pos = { x: number; y: number }

const loadPos = (): Pos | null => {
  try {
    const raw = localStorage.getItem(POS_KEY)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as Partial<Pos>
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      return { x: parsed.x, y: parsed.y }
    }
  } catch {
    // 忽略
  }
  return null
}

/** 默认位置：右侧贴边、完全可见 */
const defaultPos = (): Pos => ({
  x: window.innerWidth - BALL_SIZE - SNAP_MARGIN,
  y: Math.round(window.innerHeight * 0.22),
})

/**
 * 消息页可拖动悬浮球：点开弹出导出面板（选格式 / 选文件夹 / 导出），默认关闭，在「外观」里开启。
 */
export const FloatingBall = () => {
  const t = useTranslate()
  const enabled = useSettings((state) => state.appearance.floatingBall)
  const tuckEnabled = useSettings((state) => state.appearance.floatingBallTuck)
  const ballIcon = useSettings((state) => state.appearance.floatingBallIcon)
  const ballAction = useSettings((state) => state.appearance.floatingBallAction)
  const ballMotion = useSettings((state) => state.appearance.floatingBallMotion)
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<'main' | 'export'>('main')
  const [formats, setFormats] = useState<ExportFormat[]>(['md'])
  const [folder, setFolder] = useState(() => getNativeBackupFolder())
  const [pos, setPos] = useState<Pos>(() => loadPos() ?? defaultPos())
  /** 展开（完全可见）/ 缩进去（只露一小条） */
  const [expanded, setExpanded] = useState(true)
  /** 交互计数：用来重置自动缩进去的计时 */
  const [nonce, setNonce] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [pressed, setPressed] = useState(false)
  const visualRef = useRef<HTMLSpanElement>(null)
  const lastTapRef = useRef(0)
  const justExpandedRef = useRef(false)
  const showToLatest = useScrollLatest((state) => state.visible)
  const scrollToLatest = useScrollLatest((state) => state.scrollToLatest)
  const dragRef = useRef<{
    sx: number
    sy: number
    ox: number
    oy: number
    cx: number
    cy: number
    moved: boolean
  } | null>(null)
  const session = useChatStore((state) =>
    state.activeId ? state.sessionCache[state.activeId] : undefined
  )

  // 一段时间不操作就自动缩进去；面板打开或正在拖动时不缩
  useEffect(() => {
    if (!enabled || !tuckEnabled || open || dragging) {
      return
    }
    const timer = window.setTimeout(() => setExpanded(false), AUTO_TUCK_MS)
    return () => window.clearTimeout(timer)
  }, [enabled, tuckEnabled, open, dragging, nonce])

  if (!enabled) {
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
    // 收起状态下第一下只展开，不打开面板；第二下才执行点击行为。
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
    const tilt = Math.max(-5, Math.min(5, dx / 10))
    visualRef.current?.style.setProperty('--ball-tilt', `${tilt.toFixed(2)}deg`)
    setPos({ x: drag.cx, y: drag.cy })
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
      // 轻点防抖：避免同一次触摸被重复处理
      if (Date.now() - lastTapRef.current < 320) {
        return
      }
      lastTapRef.current = Date.now()
      // 按用户设置决定点击行为：单击显示 / 双击显示 / 只拖拽不显示
      if (ballAction === 'none') {
        return
      }
      if (ballAction === 'double') {
        const now = Date.now()
        if (now - lastTapRef.current > 280) {
          lastTapRef.current = now
          return
        }
        lastTapRef.current = 0
      }
      setView('main')
      setOpen(true)
      return
    }
    // 拖动结束：停在原地（不做吸附），重新开始自动缩的计时
    savePos({ x: drag.cx, y: drag.cy })
    setExpanded(true)
    setNonce((value) => value + 1)
  }

  const handleChooseFolder = () => {
    chooseNativeBackupFolder()
    setTimeout(() => setFolder(getNativeBackupFolder()), 1200)
    setTimeout(() => setFolder(getNativeBackupFolder()), 2500)
  }

  const toggleFormat = (item: ExportFormat) => {
    setFormats((current) =>
      current.includes(item) ? current.filter((value) => value !== item) : [...current, item]
    )
  }

  const handleExport = () => {
    if (!session) {
      showToast({ key: 'ballNoSession' })
      return
    }
    if (formats.length === 0) {
      showToast({ key: 'ballPickFormat', type: 'error' })
      return
    }
    let done = 0
    for (const item of formats) {
      if (exportSession(session, item)) {
        done += 1
      }
    }
    if (done > 0) {
      showToast({ key: 'ballExportDone', params: { count: done } })
      setOpen(false)
    } else {
      showToast({ key: 'backupExportFailed', type: 'error' })
    }
  }

  const handleBackup = () => {
    setOpen(false)
    void saveZipBackup()
      .then(() => showToast({ key: 'zipBackupDone' }))
      .catch(() => showToast({ key: 'zipBackupFailed', type: 'error' }))
  }

  // 收起时贴到最近的一侧边缘，只露出一小条；展开时回到自由位置
  const side = pos.x + BALL_SIZE / 2 < window.innerWidth / 2 ? 'left' : 'right'
  const tuckedX = side === 'left' ? -(BALL_SIZE - TUCK_VISIBLE) : window.innerWidth - TUCK_VISIBLE
  const ballStyle: CSSProperties = {
    left: expanded ? pos.x : tuckedX,
    top: pos.y,
    transform: expanded ? 'scale(1)' : `scale(${TUCK_SCALE})`,
    opacity: expanded ? 1 : 0.85,
  }
  const folderText =
    folder || (nativeBackupFolderAvailable() ? t('backupFolderDefault') : t('ballBrowserFolder'))

  return (
    <>
      <button
        type="button"
        className={`${styles.ball} ${dragging ? styles.dragging : ''} ${pressed ? styles.pressed : ''}`}
        style={ballStyle}
        aria-label={t('floatingBall')}
        data-floating-ball
        data-ball-motion={ballMotion}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <span ref={visualRef} className={styles.ballVisual} aria-hidden="true">
          {ballIcon === 'char' ? (
            <span className={styles.ballChar}>夜</span>
          ) : ballIcon === 'dot' ? (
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
          <div className={styles.sheet} role="dialog" aria-label={t('ballSheetTitle')}>
            <div className={styles.sheetHead}>
              <span className={styles.sheetTitle}>{view === 'main' ? t('ballQuickTitle') : t('ballExportChat')}</span>
              <button
                type="button"
                className={styles.sheetClose}
                onClick={() => setOpen(false)}
                aria-label="关闭"
              >
                ×
              </button>
            </div>
            <div className={styles.sheetBody}>
              {view === 'main' ? (
                <>
                  <button
                    type="button"
                    className={styles.primary}
                    onClick={() => setView('export')}
                    disabled={!session}
                  >
                    {t('ballExportChat')}
                  </button>
                  <button type="button" className={styles.secondary} onClick={handleBackup}>
                    {t('ballBackupNow')}
                  </button>
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={!showToLatest}
                    onClick={() => {
                      scrollToLatest()
                      setOpen(false)
                    }}
                  >
                    {showToLatest ? t('ballLatest') : t('ballLatestAtBottom')}
                  </button>
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() => {
                      setOpen(false)
                      openSettings('general')
                    }}
                  >
                    {t('ballOpenSettings')}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className={styles.back}
                    onClick={() => setView('main')}
                  >
                    ← {t('ballBack')}
                  </button>
                  <div className={styles.field}>
                    <div className={styles.fieldLabel}>{t('ballFormat')}</div>
                    <div className={styles.segmented}>
                      {FORMATS.map((item) => (
                        <button
                          key={item}
                          type="button"
                          className={`${styles.seg} ${formats.includes(item) ? styles.segActive : ''}`}
                          onClick={() => toggleFormat(item)}
                        >
                          {item.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className={styles.field}>
                    <div className={styles.fieldLabel}>{t('ballSaveTo')}</div>
                    {nativeBackupFolderAvailable() ? (
                      <button type="button" className={styles.folderRow} onClick={handleChooseFolder}>
                        <span className={styles.folderText} title={folderText}>
                          {folderText}
                        </span>
                        <span className={styles.folderBtn}>{t('backupFolderChoose')}</span>
                      </button>
                    ) : (
                      <div className={styles.folderRow}>
                        <span className={styles.folderText} title={folderText}>
                          {folderText}
                        </span>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className={styles.primary}
                    onClick={handleExport}
                    disabled={!session}
                  >
                    {t('ballExportChat')}
                  </button>
                </>
              )}
            </div>
          </div>
        </>
      ) : null}
    </>
  )
}
