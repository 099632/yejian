import { useEffect, useState } from 'react'
import { useTranslate } from '../i18n/index.js'
import { useSettings } from '../services/settings.js'
import { useIsMobile, useMobileViewport, usePreventPageScroll } from './viewport.js'
import {
  bindChatPersistence,
  initChat,
  repairSessionList,
  retrySaveSessions,
  selectSession,
  useChatStore,
} from '../services/chat/store.js'
import { hasChatDataMarker } from '../services/chat/db.js'
import { initZipBackup } from '../services/chat/zipBackup.js'
import { preloadHistoryModules } from '../services/chat/backup.js'
import {
  readFingerprint,
  writeFingerprint,
  type DataFingerprint,
} from '../services/chat/dataFingerprint.js'
import { ensurePersistentStorage } from '../services/storageHealth.js'
import { backupReminderDue, snoozeBackupReminder } from '../services/backupReminder.js'
import { SearchPanel } from '../components/search/SearchPanel.js'
import { closeSearchPanel } from '../components/search/searchPanelState.js'
import { SessionView } from '../components/session/SessionView.js'
import { MobileHeader } from '../components/session/MobileHeader.js'
import { Welcome } from '../components/session/Welcome.js'
import { openSettings } from '../components/settings/settingsDialogState.js'
import { SettingsDialog } from '../components/settings/SettingsDialog.js'
import { WorldHome } from '../components/world/WorldHome.js'
import { useWelcomeView } from '../components/session/welcomeViewState.js'
import { WriteHome } from '../components/write/WriteHome.js'
import { Toast } from '../components/base/Toast.js'
import { ConfirmDialog } from '../components/base/ConfirmDialog.js'
import { showToast } from '../components/base/toastState.js'
import { onUploadNotice } from '../services/attachments.js'
import { Button } from '../components/base/Button.js'
import { stopReadAloud } from '../services/speech/readAloud.js'
import { CollapsedSider } from '../components/sider/CollapsedSider.js'
import { closeMobileSider } from '../components/sider/mobileSiderState.js'
import { UpdateBanner } from '../components/base/UpdateBanner.js'
import { Splash } from '../components/base/Splash.js'
import { ensureBuiltinCards } from '../components/cards/cardsStore.js'
import { ImportTaskWidget } from '../components/settings/ImportTaskWidget.js'
import { FloatingBall } from '../components/floatingBall/FloatingBall.js'
import { useSharedImport } from '../services/sharedImport.js'
import { androidShareBridge, readAndroidSharedFile } from '../services/androidShare.js'
import { MobileSider, Sider } from '../components/sider/Sider.js'
import styles from './App.module.css'

export const App = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const locale = useSettings((state) => state.locale)
  // 移动端侧边栏以独立抽屉管理开合状态
  const siderCollapsed = useSettings((state) => state.siderCollapsed) && !isMobile
  const ready = useChatStore((state) => state.ready)
  const initError = useChatStore((state) => state.initError)
  const saveError = useChatStore((state) => Object.values(state.sessionSaveErrors).some(Boolean))
  const importingHistory = useChatStore((state) => state.importingHistory)
  const session = useChatStore((state) =>
    state.activeId !== null && Object.hasOwn(state.sessionCache, state.activeId)
      ? state.sessionCache[state.activeId]
      : undefined
  )
  const sessionLoadError = useChatStore((state) =>
    state.activeId === null ? false : state.sessionLoadErrors[state.activeId] === true
  )
  const frameRef = useMobileViewport(isMobile)
  const streaming = useChatStore((state) =>
    state.activeId === null ? false : Object.hasOwn(state.streaming, state.activeId)
  )
  const activeId = useChatStore((state) => state.activeId)
  const welcomeView = useWelcomeView((state) => state.view)
  const sessions = useChatStore((state) => state.sessions)
  const restoredSessions = useChatStore((state) => state.restoredSessions)
  const nativeRecoveredSessions = useChatStore((state) => state.nativeRecoveredSessions)
  const [dataMissingDismissed, setDataMissingDismissed] = useState(false)
  const [lostFingerprint, setLostFingerprint] = useState<DataFingerprint | null>(null)
  const [lostDismissed, setLostDismissed] = useState(false)
  const [reminderDismissed, setReminderDismissed] = useState(false)
  const [iosHintDismissed, setIosHintDismissed] = useState(() => {
    try {
      return localStorage.getItem('yejian:ios-web-hint') === '1'
    } catch {
      return false
    }
  })

  usePreventPageScroll(isMobile)

  // 聊天页宽度滑块的 CSS 变量（小屏仍由 max-width 兜底）
  const messageMaxWidth = useSettings((state) => state.appearance.messageMaxWidth)
  useEffect(() => {
    document.documentElement.style.setProperty(
      '--message-list-max-width',
      `${Math.max(520, Math.min(1200, messageMaxWidth || 840))}px`
    )
  }, [messageMaxWidth])

  // 配色皮肤：只切 CSS tokens
  const skin = useSettings((state) => state.appearance.skin)
  useEffect(() => {
    if (skin === 'original') {
      document.body.removeAttribute('data-yj-skin')
    } else {
      document.body.setAttribute('data-yj-skin', skin)
    }
  }, [skin])

  // 设置页辨识度：原版 / 细边框 / 强调色 / 彩色花纹
  const uiEmphasis = useSettings((state) => state.appearance.uiEmphasis)
  useEffect(() => {
    const root = document.documentElement.style
    const border =
      uiEmphasis === 'strong'
        ? 'rgba(77, 107, 254, 0.6)'
        : uiEmphasis === 'soft'
          ? 'rgba(128, 128, 128, 0.3)'
          : 'transparent'
    root.setProperty('--yj-emphasis-border', border)
    root.setProperty(
      '--yj-emphasis-width',
      uiEmphasis === 'original' ? '0px' : uiEmphasis === 'strong' ? '3px' : '2px'
    )
    root.setProperty('--yj-emphasis-padding', uiEmphasis === 'original' ? '0px' : '10px')
    root.setProperty(
      '--yj-emphasis-pattern',
      uiEmphasis === 'pattern'
        ? 'linear-gradient(180deg, #4d6bfe 0%, #c2417b 50%, #d97a1e 100%)'
        : 'transparent'
    )
  }, [uiEmphasis])

  // 首次启动导入两张内置示例卡（叙述者 / OC搭子）；删掉后不会反复塞回
  useEffect(() => {
    void ensureBuiltinCards()
  }, [])

  // 启动时列表索引自愈成功：提示恢复了多少条
  useEffect(() => {
    if (restoredSessions <= 0) {
      return
    }
    showToast(
      { key: 'recoveredSessions', params: { count: restoredSessions } },
      { durationMs: 6000 }
    )
    useChatStore.setState({ restoredSessions: 0 })
  }, [restoredSessions])

  useEffect(() => {
    if (sessions.length > 0) {
      setDataMissingDismissed(false)
      setLostDismissed(false)
    }
  }, [sessions.length])

  // 原生镜像自动恢复：不用用户点任何按钮
  useEffect(() => {
    if (nativeRecoveredSessions <= 0) {
      return
    }
    showToast(
      { key: 'nativeStoreRecovered', params: { count: nativeRecoveredSessions } },
      { durationMs: 8000 }
    )
    useChatStore.setState({ nativeRecoveredSessions: 0 })
  }, [nativeRecoveredSessions])

  // 申请持久化存储 + 启动 APK 本机自动备份（网页版自动跳过）
  useEffect(() => {
    void ensurePersistentStorage()
    const stopZip = initZipBackup()
    preloadHistoryModules()
    const onBackupDone = () => setReminderDismissed(true)
    window.addEventListener('yejian:backup-done', onBackupDone)
    return () => {
      stopZip()
      window.removeEventListener('yejian:backup-done', onBackupDone)
    }
  }, [])

  // 记录「本机应该有多少条会话」，用于丢失时给出明确说明
  useEffect(() => {
    if (sessions.length > 0) {
      writeFingerprint(sessions)
    }
  }, [sessions])

  // 列表空了：用期望指纹说明「以前有多少、现在没了」，引导导入 ZIP
  useEffect(() => {
    if (!ready || initError || sessions.length > 0) {
      return
    }
    const fingerprint = readFingerprint()
    setLostFingerprint(fingerprint && fingerprint.count > 0 ? fingerprint : null)
  }, [ready, initError, sessions.length])

  const oldestSessionAt = sessions.reduce<number | undefined>(
    (oldest, session) =>
      oldest === undefined || session.createdAt < oldest ? session.createdAt : oldest,
    undefined
  )
  const backupReminderShowing =
    ready && sessions.length > 0 && !reminderDismissed && backupReminderDue(oldestSessionAt)
  const lostFingerprintShowing = !lostDismissed && lostFingerprint !== null
  const markerBannerShowing =
    ready &&
    !initError &&
    !importingHistory &&
    sessions.length === 0 &&
    !dataMissingDismissed &&
    !lostFingerprintShowing &&
    hasChatDataMarker()

  const iosWebHint = (() => {
    if (typeof navigator === 'undefined') {
      return false
    }
    if (!/iphone|ipad|ipod/i.test(navigator.userAgent)) {
      return false
    }
    try {
      return !window.matchMedia('(display-mode: standalone)').matches
    } catch {
      return true
    }
  })()
  const iosHintShowing = iosWebHint && !iosHintDismissed

  const repairLocalSessions = async () => {
    try {
      const count = await repairSessionList()
      if (count > 0) {
        showToast({ key: 'recoveredSessions', params: { count } })
      } else {
        showToast({ key: 'repairSessionsNone' })
        setDataMissingDismissed(true)
      }
    } catch {
      showToast({ key: 'repairSessionsFailed', type: 'error' })
    }
  }

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  // 文件数、存储空间达到上限时，附件上只显示「上传失败」，原因用 toast 说明
  useEffect(() => onUploadNotice(showToast), [])
  // 角色卡 / 世界书写入 localStorage 失败（多为容量满）时明确提示，不静默丢数据
  useEffect(() => {
    const onStorageFull = () => showToast(t('storageFullWarning'), { durationMs: 8000 })
    window.addEventListener('yejian:storage-full', onStorageFull)
    return () => window.removeEventListener('yejian:storage-full', onStorageFull)
  }, [t])
  useEffect(bindChatPersistence, [])

  // 搜索结果面板只属于当前会话
  useEffect(closeSearchPanel, [activeId])
  // 切换会话时停止朗读
  useEffect(stopReadAloud, [activeId])
  // 移动端选中会话、切换布局后收起抽屉
  useEffect(closeMobileSider, [activeId, isMobile])

  useEffect(() => {
    void initChat()
  }, [])

  // APK 原生分享：Android 把 ZIP 复制到缓存，这里分块读成 File
  useEffect(() => {
    let handled = false
    const consume = () => {
      // 桥对象可能晚于首次渲染注入，不能因为一次取不到就放弃监听
      const bridge = androidShareBridge()
      if (!bridge) {
        return
      }
      // 原生清理后重新武装，允许同一次会话里连续分享第二个 ZIP
      if (!bridge.hasSharedZip()) {
        handled = false
        return
      }
      if (handled) {
        return
      }
      try {
        const file = readAndroidSharedFile()
        if (!file) {
          return
        }
        handled = true
        useSharedImport.getState().setFile(file)
        openSettings('importData')
      } catch (error) {
        handled = true
        showToast(
          error instanceof Error && error.message === 'android-share-large'
            ? 'APK 分享导入暂支持 256MB 以内；更大的 ZIP 请用文件选择器导入'
            : '分享的 ZIP 读取失败'
        )
      }
    }
    consume()
    const onShared = () => consume()
    window.addEventListener('yejian-shared-file', onShared)
    const timer = setInterval(consume, 700)
    return () => {
      window.removeEventListener('yejian-shared-file', onShared)
      clearInterval(timer)
    }
  }, [])

  // PWA 分享目标：Service Worker 把 ZIP 暂存在 Cache，这里交给导入弹窗
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (!params.has('shared')) {
      return
    }
    const state = params.get('shared')
    history.replaceState(null, '', location.pathname)
    if (state !== '1') {
      showToast('分享的文件无法接收')
      return
    }
    void caches
      .open('yejian-share')
      .then((cache) => cache.match('/__shared_zip'))
      .then(async (response) => {
        if (!response) {
          showToast('没有收到分享的 ZIP')
          return
        }
        const blob = await response.blob()
        const file = new File([blob], 'shared-import.zip', { type: 'application/zip' })
        useSharedImport.getState().setFile(file)
        openSettings('importData')
      })
      .catch(() => showToast('分享文件读取失败'))
  }, [])

  return (
    <>
      <div ref={frameRef} className={styles.frame}>
        {isMobile ? <MobileSider /> : siderCollapsed ? null : <Sider />}
        <main className={styles.main}>
          {lostFingerprintShowing && lostFingerprint ? (
            <div className={styles.dataMissing} role="alert">
              <div className={styles.dataMissingText}>
                <strong>{t('sessionsLostTitle')}</strong>
                <span>
                  {t('sessionsLostBody', {
                    count: lostFingerprint.count,
                    time: new Date(lostFingerprint.latestUpdatedAt).toLocaleString(),
                  })}
                </span>
              </div>
              <div className={styles.dataMissingActions}>
                <Button size="s" onClick={() => openSettings('importData')}>
                  {t('importBackup')}
                </Button>
                <Button variant="outlined" size="s" onClick={() => setLostDismissed(true)}>
                  {t('dismissNotice')}
                </Button>
              </div>
            </div>
          ) : markerBannerShowing ? (
            <div className={styles.dataMissing} role="alert">
              <div className={styles.dataMissingText}>
                <strong>{t('sessionsMissingTitle')}</strong>
                <span>{t('sessionsMissingBody')}</span>
              </div>
              <div className={styles.dataMissingActions}>
                <Button variant="outlined" size="s" onClick={() => void repairLocalSessions()}>
                  {t('repairSessions')}
                </Button>
                <Button size="s" onClick={() => openSettings('importData')}>
                  {t('importBackup')}
                </Button>
                <Button variant="outlined" size="s" onClick={() => setDataMissingDismissed(true)}>
                  {t('dismissNotice')}
                </Button>
              </div>
            </div>
          ) : null}
          {iosHintShowing ? (
            <div className={styles.dataMissing} role="status">
              <div className={styles.dataMissingText}>
                <strong>{t('iosWebHintTitle')}</strong>
                <span>{t('iosWebHintBody')}</span>
              </div>
              <div className={styles.dataMissingActions}>
                <Button size="s" onClick={() => openSettings('importData')}>
                  {t('goBackup')}
                </Button>
                <Button
                  variant="outlined"
                  size="s"
                  onClick={() => {
                    setIosHintDismissed(true)
                    try {
                      localStorage.setItem('yejian:ios-web-hint', '1')
                    } catch {
                      // 忽略
                    }
                  }}
                >
                  {t('dismissNotice')}
                </Button>
              </div>
            </div>
          ) : null}
          {backupReminderShowing ? (
            <div className={styles.dataMissing} role="status">
              <div className={styles.dataMissingText}>
                <strong>{t('backupReminderTitle')}</strong>
                <span>{t('backupReminderBody')}</span>
              </div>
              <div className={styles.dataMissingActions}>
                <Button size="s" onClick={() => openSettings('importData')}>
                  {t('goBackup')}
                </Button>
                <Button
                  variant="outlined"
                  size="s"
                  onClick={() => {
                    snoozeBackupReminder()
                    setReminderDismissed(true)
                  }}
                >
                  {t('backupLater')}
                </Button>
              </div>
            </div>
          ) : null}
          {saveError ? (
            <div className={styles.saveError} role="alert">
              <span>{t('sessionSaveFailed')}</span>
              <Button
                variant="outlined"
                size="s"
                disabled={importingHistory}
                onClick={retrySaveSessions}
              >
                {t('retry')}
              </Button>
            </div>
          ) : null}
          <div className={styles.content}>
            {siderCollapsed ? <CollapsedSider /> : null}
            {!ready || (activeId !== null && !session) ? (
              <div className={styles.loadingView}>
                {isMobile ? <MobileHeader /> : null}
                <div className={styles.loadingState} role="status" aria-live="polite">
                  <span>
                    {(!ready ? initError : sessionLoadError)
                      ? t(!ready ? 'sessionListLoadFailed' : 'sessionLoadFailed')
                      : t('sessionLoading')}
                  </span>
                  {(!ready ? initError : sessionLoadError) ? (
                    <Button
                      variant="outlined"
                      size="m"
                      onClick={() => {
                        if (!ready) {
                          void initChat()
                        } else if (activeId !== null) {
                          selectSession(activeId)
                        }
                      }}
                    >
                      {t('retry')}
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : session ? (
              <SessionView
                session={session}
                streaming={streaming}
                siderCollapsed={siderCollapsed}
              />
            ) : welcomeView === 'world' ? (
              <WorldHome />
            ) : welcomeView === 'write' ? (
              <WriteHome />
            ) : (
              <Welcome />
            )}
          </div>
        </main>
        <SearchPanel />
      </div>
      <SettingsDialog />
      <UpdateBanner />
      <Splash />
      <ImportTaskWidget />
      {session ? <FloatingBall /> : null}
      <Toast />
      <ConfirmDialog />
    </>
  )
}
