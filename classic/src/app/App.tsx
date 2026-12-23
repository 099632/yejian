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
import {
  initAutoBackup,
  readLatestAutoBackup,
  restoreAutoBackup,
  type LatestAutoBackup,
} from '../services/chat/autoBackup.js'
import {
  initHotBackup,
  readHotBackup,
  restoreHotBackup,
  type HotBackupInfo,
} from '../services/chat/hotBackup.js'
import {
  readFingerprint,
  writeFingerprint,
  type DataFingerprint,
} from '../services/chat/dataFingerprint.js'
import { nativeBackupAvailable } from '../services/nativeBackup.js'
import { ensurePersistentStorage } from '../services/storageHealth.js'
import { backupReminderDue, markUserBackupDone, snoozeBackupReminder } from '../services/backupReminder.js'
import { SearchPanel } from '../components/search/SearchPanel.js'
import { closeSearchPanel } from '../components/search/searchPanelState.js'
import { SessionView } from '../components/session/SessionView.js'
import { ensureBuiltinCards } from '../components/cards/cardsStore.js'
import { FloatingBall } from '../components/floatingBall/FloatingBall.js'
import { UpdateBanner } from '../components/base/UpdateBanner.js'
import { MobileHeader } from '../components/session/MobileHeader.js'
import { Welcome } from '../components/session/Welcome.js'
import { ensureApiKey, openSettings } from '../components/settings/settingsDialogState.js'
import { SettingsDialog } from '../components/settings/SettingsDialog.js'
import { Toast } from '../components/base/Toast.js'
import { showToast } from '../components/base/toastState.js'
import { onUploadNotice } from '../services/attachments.js'
import { Button } from '../components/base/Button.js'
import { stopReadAloud } from '../services/speech/readAloud.js'
import { CollapsedSider } from '../components/sider/CollapsedSider.js'
import { closeMobileSider } from '../components/sider/mobileSiderState.js'
import { ImportTaskWidget } from '../components/settings/ImportTaskWidget.js'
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
  const sessions = useChatStore((state) => state.sessions)
  const restoredSessions = useChatStore((state) => state.restoredSessions)
  const nativeRecoveredSessions = useChatStore((state) => state.nativeRecoveredSessions)
  const [dataMissingDismissed, setDataMissingDismissed] = useState(false)
  const [autoBackup, setAutoBackup] = useState<LatestAutoBackup | null>(null)
  const [autoBackupDismissed, setAutoBackupDismissed] = useState(false)
  const [hotBackup, setHotBackup] = useState<HotBackupInfo | null>(null)
  const [hotBackupDismissed, setHotBackupDismissed] = useState(false)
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

  // 启动时列表索引自愈成功：提示恢复了多少条
  // 首次启动导入两张内置示例卡（叙述者 / OC搭子）；删掉后不会反复塞回
  useEffect(() => {
    void ensureBuiltinCards()
  }, [])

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
      setHotBackupDismissed(false)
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
    const stopAuto = initAutoBackup()
    const stopHot = initHotBackup()
    const onBackupDone = () => setReminderDismissed(true)
    window.addEventListener('yejian:backup-done', onBackupDone)
    return () => {
      stopAuto()
      stopHot()
      window.removeEventListener('yejian:backup-done', onBackupDone)
    }
  }, [])

  // 记录「本机应该有多少条会话」，用于丢失时给出明确说明
  useEffect(() => {
    if (sessions.length > 0) {
      writeFingerprint(sessions)
    }
  }, [sessions])

  // 列表空了：按「原生备份 → 热备份 → 期望指纹」依次给出恢复入口/说明
  useEffect(() => {
    if (!ready || initError || sessions.length > 0) {
      return
    }
    const native = nativeBackupAvailable() ? readLatestAutoBackup() : null
    const hot = native ? null : readHotBackup()
    const fingerprint = native || hot ? null : readFingerprint()
    setAutoBackup(native)
    setHotBackup(hot)
    setLostFingerprint(fingerprint && fingerprint.count > 0 ? fingerprint : null)
  }, [ready, initError, sessions.length])

  const restoreFromAutoBackup = async () => {
    if (!autoBackup) {
      return
    }
    try {
      const result = await restoreAutoBackup(autoBackup.snapshot)
      markUserBackupDone()
      setReminderDismissed(true)
      showToast(
        {
          key: 'autoBackupRestoreDone',
          params: { sessions: result.sessions, settings: result.settings },
        },
        { durationMs: 8000 }
      )
      if (result.settings > 0) {
        window.setTimeout(() => window.location.reload(), 1500)
      } else {
        setAutoBackup(null)
      }
    } catch {
      showToast({ key: 'autoBackupFail', type: 'error' })
    }
  }

  const restoreFromHotBackup = async () => {
    if (!hotBackup) {
      return
    }
    try {
      const count = await restoreHotBackup(hotBackup.snapshot)
      markUserBackupDone()
      setReminderDismissed(true)
      showToast({ key: 'hotBackupRestoreDone', params: { count } }, { durationMs: 6000 })
      setHotBackup(null)
    } catch {
      showToast({ key: 'autoBackupFail', type: 'error' })
    }
  }

  const oldestSessionAt = sessions.reduce<number | undefined>(
    (oldest, session) => (oldest === undefined || session.createdAt < oldest ? session.createdAt : oldest),
    undefined
  )
  const backupReminderShowing =
    ready && sessions.length > 0 && !reminderDismissed && backupReminderDue(oldestSessionAt)
  const backupFoundShowing =
    ready && !initError && sessions.length === 0 && !autoBackupDismissed && autoBackup !== null
  const hotBackupShowing = !backupFoundShowing && !hotBackupDismissed && hotBackup !== null
  const lostFingerprintShowing =
    !backupFoundShowing && !hotBackupShowing && !lostDismissed && lostFingerprint !== null
  const markerBannerShowing =
    ready &&
    !initError &&
    !importingHistory &&
    sessions.length === 0 &&
    !dataMissingDismissed &&
    !backupFoundShowing &&
    !hotBackupShowing &&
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
    // 首次打开先在设置里输入 API Key
    ensureApiKey()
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
        openSettings('data')
      } catch (error) {
        handled = true
        showToast(
          error instanceof Error && error.message === 'android-share-large'
            ? 'APK 分享导入暂支持 100MB 以内，请用文件选择器导入大文件'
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
        openSettings('data')
      })
      .catch(() => showToast('分享文件读取失败'))
  }, [])

  return (
    <>
      <div ref={frameRef} className={styles.frame} data-yj-app-frame>
        {isMobile ? <MobileSider /> : siderCollapsed ? null : <Sider />}
        <main className={styles.main}>
          {backupFoundShowing && autoBackup ? (
            <div className={styles.dataMissing} role="alert">
              <div className={styles.dataMissingText}>
                <strong>{t('autoBackupFoundTitle')}</strong>
                <span>
                  {t('autoBackupFoundBody', {
                    count: autoBackup.sessionCount,
                    time: new Date(autoBackup.createdAt).toLocaleString(),
                  })}
                </span>
              </div>
              <div className={styles.dataMissingActions}>
                <Button size="s" onClick={() => void restoreFromAutoBackup()}>
                  {t('autoBackupRestore')}
                </Button>
                <Button
                  variant="outlined"
                  size="s"
                  onClick={() => setAutoBackupDismissed(true)}
                >
                  {t('autoBackupIgnore')}
                </Button>
              </div>
            </div>
          ) : hotBackupShowing && hotBackup ? (
            <div className={styles.dataMissing} role="alert">
              <div className={styles.dataMissingText}>
                <strong>{t('hotBackupFoundTitle')}</strong>
                <span>
                  {t('hotBackupFoundBody', {
                    count: hotBackup.sessionCount,
                    time: new Date(hotBackup.createdAt).toLocaleString(),
                  })}
                </span>
              </div>
              <div className={styles.dataMissingActions}>
                <Button size="s" onClick={() => void restoreFromHotBackup()}>
                  {t('autoBackupRestore')}
                </Button>
                <Button
                  variant="outlined"
                  size="s"
                  onClick={() => setHotBackupDismissed(true)}
                >
                  {t('hotBackupIgnore')}
                </Button>
              </div>
            </div>
          ) : lostFingerprintShowing && lostFingerprint ? (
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
                <Button size="s" onClick={() => openSettings('data')}>
                  {t('importBackup')}
                </Button>
                <Button
                  variant="outlined"
                  size="s"
                  onClick={() => setLostDismissed(true)}
                >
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
                <Button size="s" onClick={() => openSettings('data')}>
                  {t('importBackup')}
                </Button>
                <Button
                  variant="outlined"
                  size="s"
                  onClick={() => setDataMissingDismissed(true)}
                >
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
                <Button size="s" onClick={() => openSettings('data')}>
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
                <Button size="s" onClick={() => openSettings('data')}>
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
            ) : (
              <Welcome />
            )}
          </div>
        </main>
        <SearchPanel />
        {session ? <FloatingBall /> : null}
      </div>
      <SettingsDialog />
      <UpdateBanner />
      <ImportTaskWidget />
      <Toast />
    </>
  )
}
