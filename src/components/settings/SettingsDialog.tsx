import clsx from 'clsx'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  IconDarkOutline16,
  IconDownloadOutline16,
  IconEditOutline16,
  IconEllipsisOutline16,
  IconPinOutline16,
  IconFollowsystemOutline16,
  IconLightOutline16,
  IconTrashOutline16,
  IconUploadOutline14,
  IconCopyOutline16,
} from '../base/icons.js'
import {
  BackupError,
  clearHistory,
  exportHistory,
  exportSelectedHistory,
  importHistory,
  scanHistory,
  type HistoryImportResult,
  type HistoryImportMode,
} from '../../services/chat/backup.js'
import { useIsMobile } from '../../app/viewport.js'
import { currentChromeMajorVersion, OLD_KERNEL_CHROME_VERSION } from '../../services/platform.js'
import {
  bindImportedSessionCard,
  newGroupChat,
  repairSessionList,
  selectSession,
  useChatStore,
} from '../../services/chat/store.js'
import { regionCodes, getRegionName, provinces } from '../../services/location.js'
import {
  isChineseBrowser,
  setAppearance,
  setAutoMemory,
  setCardExport,
  setDevModes,
  setImportMode,
  setMemoryCheckpointChars,
  setMemoryRecentReference,
  resetAppearance,
  setLocale,
  setLocation,
  setRoleplay,
  setSafety,
  setSendClockTime,
  setShowSessionMode,
  setThemePreference,
  setThinkingEffort,
  setTwoStepSearch,
  setUtilityModel,
  setTtsVoice,
  setContextWindowOverride,
  setHistoryImageMode,
  setPromptFramework,
  setWorldbookMaxChars,
  useSettings,
  type AvatarSource,
  type ChatBackground,
  type ThemePreference,
} from '../../services/settings.js'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { SettingCell, type Status } from './SettingCell.js'
import { StorageManager } from './StorageManager.js'
import { ApiCardsSetting } from './ApiCardsSetting.js'
import { markUserBackupDone } from '../../services/backupReminder.js'
import { clearApiCalls, formatApiCalls, formatTime, useApiCalls } from '../../services/apiCalls.js'
import { Button } from '../base/Button.js'
import { pushTrash } from '../../services/trash.js'
import { Toggle } from '../base/Toggle.js'
import { VersionPanel } from '../base/VersionPanel.js'
import { ImageCropper } from '../base/ImageCropper.js'
import { currentVersion } from '../../services/update.js'
import { clearDiagnostics, downloadDiagnostics } from '../../services/diagnostics.js'
import { SelfCheckEntry } from './SelfCheckDialog.js'
import { buildMigrationText, decodeMigrationText } from '../../services/chat/migration.js'
import { copyTextExport } from '../../services/exportActions.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { showToast } from '../base/toastState.js'
import { ApiKeyConfirm, useApiKeyEditor } from './ApiKeyField.js'
import { closeSettings, useSettingsDialog, type SettingsSection } from './settingsDialogState.js'
import { GuideSettings } from './GuideSettings.js'
import { BillingSettings } from './BillingSettings.js'
import { PluginsSettings } from './PluginsSettings.js'
import { BeautifySettings } from './BeautifySettings.js'
import { DefaultModeSetting } from './ModesSettings.js'
import { WanderSettings, WritingSettings } from './ModePages.js'
import { RoleplayStyleSettings } from './RoleplayStyleSettings.js'
import { CardCompatibilityReport } from './CardCompatibilityReport.js'
import {
  scanCardCompatibility,
  scanCardFile,
  type CardCompatibility,
} from '../../services/plugins/compat.js'
import {
  extractCardRegexFromFile,
  normalizeCardRegexRules,
} from '../../services/plugins/cardRegex.js'

import {
  cardToJson,
  cardToJsonV3,
  parseCardFile,
  parseCardJson,
  type CharacterCard,
} from '../../services/cards.js'
import { CardEditor } from '../cards/CardEditor.js'
import { TrashSettings } from './TrashSettings.js'
import { ContentLibrary } from './ContentLibrary.js'
import { WorldbookSettings } from '../worldbook/WorldbookSettings.js'
import { exportSettings, importSettings } from '../../services/settingsTransfer.js'
import { exportKnowledgeBundle, importKnowledgeBundle } from '../../services/knowledge/transfer.js'
import {
  downloadCardBookTemplateDocx,
  downloadCardDocxTemplate,
  downloadCardJson,
} from '../../services/templates.js'
import { useBalance } from '../../services/balanceStore.js'
import { useSharedImport } from '../../services/sharedImport.js'
import {
  importJsonHistory,
  scanJsonHistory,
  type JsonScan,
} from '../../services/chat/history/importJson.js'
import { useImportTask } from './importTask.js'
import { logAction, recordDiagnostic } from '../../services/diagnostics.js'
import { PersonaSettings } from '../personas/PersonaSettings.js'
import { setCards, useCards } from '../cards/cardsStore.js'
import { usePersonas } from '../personas/personasStore.js'
import { suggestCardForSession } from '../../services/chat/sessionMatch.js'
import styles from './Settings.module.css'

/**
 * 设置弹窗：分「通用设置」（主题、语言、朗读音色、位置）与「数据管理」（API Key、导入、导出、删除）。
 * 桌面端为居中弹窗、左侧导航；移动端为底部弹层、导航横排在内容上方
 */
export const SettingsDialog = () => {
  const open = useSettingsDialog((state) => state.open)
  return open ? <SettingsContent /> : null
}

/** 侧栏顺序 = 使用路径：怎么聊 → 长什么样 → 演谁 → 连什么 → 存哪 → 帮助 */
type TopId = 'general' | 'data' | 'about' | 'chat' | 'wander' | 'writing' | 'library'

type NavSub = { value: SettingsSection; label: TranslationKey }

/** 两级导航：一级是"通用 / 数据 / 关于 / 对戏 / 漫游 / 执笔"，二级是各自的分组 */
const TOP_NAV: { id: TopId; label: TranslationKey; subs: NavSub[] }[] = [
  {
    id: 'general',
    label: 'settingsTopGeneral',
    subs: [
      { value: 'general', label: 'settingsSubModel' },
      { value: 'appearance', label: 'settingsSubAppearance' },
      { value: 'beautify', label: 'settingsSubBeautify' },
      { value: 'api', label: 'settingsSubApi' },
      { value: 'usage', label: 'settingsSubUsage' },
    ],
  },
  {
    id: 'data',
    label: 'settingsTopData',
    subs: [
      { value: 'importData', label: 'settingsSubImport' },
      { value: 'data', label: 'settingsSubStorage' },
      { value: 'trash', label: 'settingsSubTrash' },
    ],
  },
  {
    id: 'about',
    label: 'settingsTopAbout',
    subs: [
      { value: 'about', label: 'settingsSubAbout' },
      { value: 'guide', label: 'settingsSubGuide' },
    ],
  },
  {
    id: 'chat',
    label: 'settingsTopChat',
    subs: [
      { value: 'cards', label: 'settingsSubCards' },
      { value: 'persona', label: 'settingsSubPersona' },
      { value: 'world', label: 'settingsSubWorldbook' },
      { value: 'plugins', label: 'settingsSubPlugins' },
      { value: 'memory', label: 'settingsSubMemory' },
    ],
  },
  {
    id: 'wander',
    label: 'settingsTopWander',
    subs: [{ value: 'wander', label: 'settingsSubWander' }],
  },
  {
    id: 'writing',
    label: 'settingsTopWriting',
    subs: [{ value: 'writing', label: 'settingsSubWriting' }],
  },
  {
    id: 'library',
    label: 'settingsTopLibrary',
    subs: [{ value: 'library', label: 'settingsSubLibrary' }],
  },
]

const SettingsContent = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const isIos =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  // 打开时按调用方指定的分组选中，之后在弹窗内切换
  const [section, setSection] = useState(() => useSettingsDialog.getState().section)
  // 弹窗已经打开时再次调用 openSettings（例如分享 ZIP 后跳到数据管理）也要切过去
  const requestedSection = useSettingsDialog((state) => state.section)
  useEffect(() => {
    setSection(requestedSection)
  }, [requestedSection])
  // 切换分组不丢失正在输入的 API Key 与导入状态
  const apiKeyEditor = useApiKeyEditor()
  const historyImport = useHistoryImport()
  const historyDelete = useHistoryDelete()
  const replacingHistory = useChatStore((state) => state.importingHistory)
  const historyBusy = historyImport.busy || historyDelete.busy || replacingHistory
  const worldbookMaxChars = useSettings((state) => state.worldbookMaxChars)
  const contextWindowOverride = useSettings((state) => state.contextWindowOverride)
  const historyImageMode = useSettings((state) => state.historyImageMode)
  const twoStepSearch = useSettings((state) => state.twoStepSearch)
  const promptFramework = useSettings((state) => state.promptFramework)
  const appearance = useSettings((state) => state.appearance)
  /** 开发者模式：未解锁时设置里也不显示「漫游 / 执笔」 */
  const devModes = useSettings((state) => state.devModes)
  const tops = devModes ? TOP_NAV : TOP_NAV.filter((top) => top.id !== 'wander' && top.id !== 'writing')
  const inApk = typeof window.YeJianAndroid !== 'undefined'
  const knowledgeImportRef = useRef<HTMLInputElement>(null)

  /** 列表索引丢失/损坏时，用本机会话记录重建列表 */
  const repairLocalSessions = async () => {
    try {
      const count = await repairSessionList()
      showToast(
        count > 0 ? { key: 'recoveredSessions', params: { count } } : { key: 'repairSessionsNone' }
      )
    } catch {
      showToast({ key: 'repairSessionsFailed', type: 'error' })
    }
  }
  const currentTop =
    tops.find((top) => top.subs.some((sub) => sub.value === section)) ?? tops[0]
  const renderTopItem = (top: (typeof TOP_NAV)[number]) => (
    <button
      key={top.id}
      type="button"
      role="tab"
      aria-selected={currentTop.id === top.id}
      className={clsx(styles.navItem, currentTop.id === top.id && styles.navItemActive)}
      onClick={() => setSection(top.subs[0].value)}
    >
      {inApk && appearance.navMoon ? (
        <span className={styles.navMoon} aria-hidden="true">
          <IconDarkOutline16 />
        </span>
      ) : null}
      {t(top.label)}
    </button>
  )
  const renderSubItem = (sub: NavSub) => (
    <button
      key={sub.value}
      type="button"
      role="tab"
      aria-selected={section === sub.value}
      className={clsx(
        styles.navItem,
        styles.navSubItem,
        section === sub.value && styles.navItemActive
      )}
      onClick={() => setSection(sub.value)}
    >
      {t(sub.label)}
    </button>
  )

  return (
    <>
      <Modal
        title={t('settings')}
        closable
        className={styles.dialog}
        mainClassName={styles.dialogMain}
        onClose={() => {
          if (!historyDelete.busy) {
            closeSettings()
          }
        }}
      >
        <div role="tablist" className={styles.navigation}>
          {isMobile ? (
            <>
              <div className={styles.navRow}>{tops.map(renderTopItem)}</div>
              <div className={styles.navRow}>{currentTop.subs.map(renderSubItem)}</div>
            </>
          ) : (
            tops.map((top) => (
              <div key={top.id}>
                {renderTopItem(top)}
                {currentTop.id === top.id ? top.subs.map(renderSubItem) : null}
              </div>
            ))
          )}
        </div>
        <div role="tabpanel" className={styles.content}>
          {section === 'general' ? (
            <>
              <SectionLabel label={t('settingsGroupModel')} />
              <SettingCell
                label={t('settingsModel')}
                description={t('settingsModelComposerHint')}
                status={null}
                action={null}
              />
              <UtilityModelSetting />
              <ThinkingEffortSetting />
              <SafetySetting />
              <SettingCell
                label={t('settingsContextWindow')}
                description={t('settingsContextWindowHint')}
                status={null}
                action={
                  <Select
                    ariaLabel={t('settingsContextWindow')}
                    value={String(contextWindowOverride)}
                    options={[
                      { value: '0', label: t('settingsContextWindowAuto') },
                      { value: '1000000', label: '1M' },
                      { value: '128000', label: '128K' },
                      { value: '64000', label: '64K' },
                      { value: '32000', label: '32K' },
                    ]}
                    onChange={(value) => setContextWindowOverride(Number(value))}
                  />
                }
              />
              <SettingCell
                label={t('settingsHistoryImages')}
                description={t('settingsHistoryImagesHint')}
                status={null}
                action={
                  <Select
                    ariaLabel={t('settingsHistoryImages')}
                    value={historyImageMode}
                    options={[
                      { value: 'latest', label: t('historyImageLatest') },
                      { value: 'recent', label: t('historyImageRecent') },
                      { value: 'all', label: t('historyImageAll') },
                    ]}
                    onChange={(value) => setHistoryImageMode(value as 'latest' | 'recent' | 'all')}
                  />
                }
              />
              <SettingCell
                label={t('settingsTwoStepSearch')}
                description={t('settingsTwoStepSearchHint')}
                status={null}
                action={
                  <Toggle
                    label={t('settingsTwoStepSearch')}
                    checked={twoStepSearch}
                    onChange={setTwoStepSearch}
                  />
                }
              />
              <SettingCell
                label={t('settingsPromptFramework')}
                description={t('settingsPromptFrameworkHint')}
                status={null}
                action={
                  <Select
                    ariaLabel={t('settingsPromptFramework')}
                    value={promptFramework}
                    options={[
                      { value: 'new', label: t('settingsPromptFrameworkNew') },
                      { value: 'legacy', label: t('settingsPromptFrameworkLegacy') },
                    ]}
                    onChange={(value) => setPromptFramework(value as 'new' | 'legacy')}
                  />
                }
              />
              <DefaultModeSetting />
            </>
          ) : section === 'beautify' ? (
            <BeautifySettings />
          ) : section === 'appearance' ? (
            <>
              <AppearanceSettings />
              <SectionLabel label={t('settingsGroupVoice')} />
              <LocaleSetting />
              <TtsVoiceSetting />
              <SectionLabel label={t('settingsGroupLocation')} />
              <LocationSetting />
            </>
          ) : section === 'cards' ? (
            <CardsSettings />
          ) : section === 'persona' ? (
            <PersonaSettings />
          ) : section === 'world' ? (
            <>
              <SectionLabel label={t('settingsGroupWorldbook')} />
              <SettingCell
                label={t('worldbookBudget')}
                status={null}
                action={
                  <Select
                    ariaLabel={t('worldbookBudget')}
                    value={String(worldbookMaxChars)}
                    options={[
                      { value: '3000', label: t('worldbookBudget30') },
                      { value: '6000', label: t('worldbookBudget60') },
                      { value: '12000', label: t('worldbookBudget120') },
                    ]}
                    onChange={(value) => setWorldbookMaxChars(Number(value))}
                  />
                }
              />
              <WorldbookSettings />
            </>
          ) : section === 'plugins' ? (
            <PluginsSettings />
          ) : section === 'memory' ? (
            <>
              <RoleplayStyleSettings />
              <MemorySettings />
            </>
          ) : section === 'api' ? (
            <>
              <SectionLabel label={t('settingsGroupApi')} />
              <ApiCardsSetting />
              <p className={styles.apiGuideHint}>
                {t('apiCardsGuideHint')}{' '}
                <button
                  type="button"
                  className={styles.apiGuideLink}
                  onClick={() => setSection('guide')}
                >
                  {t('settingDialogAsideGuideOptionLabel')}
                </button>
              </p>
              {isMobile ? <ApiKeyConfirm editor={apiKeyEditor} /> : null}
            </>
          ) : section === 'usage' ? (
            <>
              <SectionLabel label={t('settingsGroupUsage')} />
              <BalanceSetting />
              <OfficialPricingCard />
              <BillingSettings />
              <CallLogSettings />
            </>
          ) : section === 'importData' ? (
            <>
              <SectionLabel label={t('settingsGroupLocalData')} />
              <ImportHistory historyImport={historyImport} disabled={historyBusy} />
              {isIos ? <p className={styles.iosStorageNote}>{t('iosPwaStorageNote')}</p> : null}
              <ExportHistory disabled={historyBusy} />
            </>
          ) : section === 'wander' ? (
            <WanderSettings />
          ) : section === 'writing' ? (
            <WritingSettings />
          ) : section === 'library' ? (
            <ContentLibrary />
          ) : section === 'guide' ? (
            <GuideSettings onNavigate={setSection} />
          ) : section === 'about' ? (
            <AboutSettings />
          ) : section === 'trash' ? (
            <TrashSettings />
          ) : (
            <>
              <SectionLabel label={t('settingsGroupStorage')} />
              <StorageManager />
              <SettingsTransfer />
              <SettingCell
                label={t('knowledgeBackup')}
                description={t('knowledgeBackupHint')}
                status={null}
                action={
                  <div
                    style={{
                      display: 'flex',
                      gap: 8,
                      flexWrap: 'wrap',
                      justifyContent: 'flex-end',
                    }}
                  >
                    <Button
                      variant="outlined"
                      size="m"
                      className={styles.cellButton}
                      disabled={historyBusy}
                      onClick={() => void exportKnowledgeBundle()}
                    >
                      {t('knowledgeExport')}
                    </Button>
                    <Button
                      variant="outlined"
                      size="m"
                      className={styles.cellButton}
                      disabled={historyBusy}
                      onClick={() => knowledgeImportRef.current?.click()}
                    >
                      {t('knowledgeImport')}
                    </Button>
                    <input
                      ref={knowledgeImportRef}
                      type="file"
                      accept=".json,application/json"
                      hidden
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        if (!file) {
                          return
                        }
                        void importKnowledgeBundle(file)
                          .then((count) => {
                            showToast({ key: 'knowledgeImportOk', params: { count } })
                          })
                          .catch(() => {
                            showToast({ key: 'knowledgeImportFailed', type: 'error' })
                          })
                          .finally(() => {
                            if (knowledgeImportRef.current) {
                              knowledgeImportRef.current.value = ''
                            }
                          })
                      }}
                    />
                  </div>
                }
              />
              <SettingCell
                label={t('repairSessions')}
                description={t('repairSessionsHint')}
                status={null}
                action={
                  <Button
                    variant="outlined"
                    size="m"
                    className={styles.cellButton}
                    disabled={historyBusy}
                    onClick={() => void repairLocalSessions()}
                  >
                    {t('repairSessions')}
                  </Button>
                }
              />
              <SectionLabel label={t('settingsGroupDanger')} />
              <SettingCell
                label={t('deleteAllSessions')}
                status={null}
                action={
                  <Button
                    variant="dangerOutlined"
                    size="m"
                    className={styles.cellButton}
                    disabled={historyBusy}
                    onClick={historyDelete.open}
                  >
                    {t('delete')}
                  </Button>
                }
              />
            </>
          )}
          <div className={styles.aboutLine}>
            {t('appName')} · 基于{' '}
            <a
              href="https://github.com/deepseek-ai/chat-demo"
              target="_blank"
              rel="noopener noreferrer"
            >
              官方 chat-demo
            </a>
            （MIT）
          </div>
        </div>
      </Modal>
      {historyImport.file ? <ImportConfirm historyImport={historyImport} /> : null}
      {historyImport.imported.length > 0 ? <ImportMigrate historyImport={historyImport} /> : null}
      {historyDelete.opened ? <DeleteAllConfirm historyDelete={historyDelete} /> : null}
    </>
  )
}

/** 删除确认保留在设置之上；失败可重试，成功只关闭确认弹窗。 */
const DeleteAllConfirm = ({
  historyDelete,
}: {
  historyDelete: ReturnType<typeof useHistoryDelete>
}) => {
  const t = useTranslate()
  return (
    <Modal
      title={t('deleteAllSessionsModalTitle')}
      className={styles.deleteConfirm}
      onClose={historyDelete.cancel}
      footer={
        <div className={styles.deleteActions} aria-busy={historyDelete.busy}>
          <Button
            variant="outlined"
            autoFocus
            disabled={historyDelete.busy}
            onClick={historyDelete.cancel}
          >
            {t('cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={historyDelete.busy}
            onClick={() => void historyDelete.confirm()}
          >
            {t(historyDelete.busy ? 'historyDeleting' : 'deleteAllSessions')}
          </Button>
        </div>
      }
    >
      {t('deleteAllSessionsModalDescription')}
    </Modal>
  )
}

const useHistoryDelete = () => {
  const [opened, setOpened] = useState(false)
  const [busy, setBusy] = useState(false)
  const deleting = useRef(false)

  const confirm = async () => {
    if (deleting.current) {
      return
    }
    deleting.current = true
    setBusy(true)
    try {
      await clearHistory()
      setOpened(false)
      showToast({ key: 'historyDeleted' })
    } catch {
      showToast({ key: 'historyDeleteFailed', type: 'error' })
    } finally {
      deleting.current = false
      setBusy(false)
    }
  }

  return {
    opened,
    busy,
    open: () => setOpened(true),
    cancel: () => {
      if (!deleting.current) {
        setOpened(false)
      }
    },
    confirm,
  }
}

const LocationSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const location = useSettings((state) => state.location)
  const province =
    location?.region === 'CN'
      ? provinces.find((item) => item.code === location.province)
      : undefined

  return (
    <SettingCell
      label={t('settingsLocation')}
      status={null}
      className={styles.locationCell}
      action={
        <div className={styles.locationSelectors}>
          {isChineseBrowser() ? (
            <>
              <Select
                ariaLabel={t('settingsLocationProvince')}
                className={styles.provinceSelect}
                value={province?.code ?? ''}
                placeholder={t('settingsLocationProvince')}
                options={provinces.map((item) => ({ value: item.code, label: item.name }))}
                onChange={(value) => {
                  if (value !== province?.code) {
                    setLocation({ region: 'CN', province: value })
                  }
                }}
              />
              <Select
                ariaLabel={t('settingsLocationCity')}
                className={styles.citySelect}
                value={province ? (location?.city ?? '') : ''}
                disabled={!province?.cities.length}
                placeholder={t('settingsLocationCity')}
                options={
                  province?.cities.map((item) => ({ value: item.code, label: item.name })) ?? []
                }
                onChange={(value) => {
                  if (province) {
                    setLocation({ region: 'CN', province: province.code, city: value })
                  }
                }}
              />
            </>
          ) : (
            <Select
              ariaLabel={t('settingsLocationRegion')}
              className={styles.regionSelect}
              value={location?.region ?? ''}
              placeholder={t('settingsLocationRegion')}
              options={regionCodes
                .map((code) => ({ value: code, label: getRegionName(code, locale) }))
                .sort((a, b) => a.label.localeCompare(b.label, locale))}
              onChange={(value) => setLocation({ region: value })}
            />
          )}
        </div>
      }
    />
  )
}

const LocaleSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  return (
    <SettingCell
      label={t('settingsLocalePreference')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsLocalePreference')}
          value={locale}
          options={[
            { value: 'zh-CN', label: t('settingsLocaleZhCN'), lang: 'zh-CN' },
            { value: 'en-US', label: t('settingsLocaleEnUS'), lang: 'en' },
          ]}
          onChange={setLocale}
        />
      }
    />
  )
}

/** 朗读音色：stella（海星，女声）/ tide（暗潮，男声） */
const TtsVoiceSetting = () => {
  const t = useTranslate()
  const ttsVoice = useSettings((state) => state.ttsVoice)
  return (
    <SettingCell
      label={t('settingsTtsVoice')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsTtsVoice')}
          value={ttsVoice}
          options={[
            { value: 'stella', label: t('settingsTtsVoiceStella') },
            { value: 'tide', label: t('settingsTtsVoiceTide') },
          ]}
          onChange={setTtsVoice}
        />
      }
    />
  )
}

/** 导入后的迁移向导：逐会话绑定角色，可选生成初始记忆。 */
const ImportMigrate = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  const cards = useCards((state) => state.cards)
  const defaultCardId = useSettings((state) => state.roleplay.activeCardId)
  const [bindings, setBindings] = useState<Record<string, string | null | undefined>>({})
  const [bulkValue, setBulkValue] = useState('default')
  const [progress, setProgress] = useState(false)
  const [newCardOpen, setNewCardOpen] = useState(false)
  const [matching, setMatching] = useState(false)
  const applyBulkCard = (value: string) => {
    setBulkValue(value)
    const binding = value === 'default' ? undefined : value === 'none' ? null : value
    setBindings(Object.fromEntries(historyImport.imported.map((row) => [row.id, binding])))
  }
  const autoMatch = async () => {
    setMatching(true)
    try {
      const next: Record<string, string | null | undefined> = {}
      for (const row of historyImport.imported) {
        next[row.id] = (await suggestCardForSession(row.id, cards)) ?? undefined
      }
      setBindings((current) => ({ ...current, ...next }))
    } finally {
      setMatching(false)
    }
  }
  return (
    <Modal
      title={t('migrationTitle')}
      className={styles.importMigrate}
      // 导入已经完成，不能因为误点遮罩/按 Esc 就悄悄跳过向导。
      onClose={() => {}}
      footer={
        <>
          <Button
            variant="outlined"
            size="m"
            disabled={historyImport.busy || progress}
            onClick={() => historyImport.applyMigration({})}
          >
            {t('migrationSkip')}
          </Button>
          <Button
            size="m"
            disabled={historyImport.busy || progress}
            onClick={async () => {
              setProgress(true)
              await historyImport.applyMigration(bindings)
              setProgress(false)
            }}
          >
            {progress ? t('migrationProgress') : t('migrationApply')}
          </Button>
        </>
      }
    >
      <p className={styles.importConfirmText}>{t('migrationHint')}</p>
      <p className={styles.migrateWarning}>{t('migrationCostWarning')}</p>
      <div className={styles.migrateBulk}>
        <Select
          ariaLabel={t('migrationBulkCard')}
          value={bulkValue}
          options={[
            { value: 'default', label: t('migrationFollowDefault') },
            { value: 'none', label: t('migrationNoCard') },
            ...cards.map((card) => ({ value: card.id, label: card.name })),
          ]}
          onChange={applyBulkCard}
        />
        <Button
          size="s"
          variant="outlined"
          disabled={matching || historyImport.busy}
          onClick={() => void autoMatch()}
        >
          {matching ? t('migrationMatching') : t('migrationAutoMatch')}
        </Button>
        <Button size="s" variant="outlined" onClick={() => setNewCardOpen(true)}>
          {t('migrationNewCard')}
        </Button>
      </div>
      <p className={styles.migrateSummary}>
        {t('migrationSummarySimple', { count: historyImport.imported.length })}
      </p>
      <div className={styles.migrateList}>
        {historyImport.imported.map((row) => {
          const binding = Object.hasOwn(bindings, row.id) ? bindings[row.id] : defaultCardId
          return (
            <div className={styles.migrateRow} key={row.id}>
              <div className={styles.migrateInfo}>
                <div className={styles.migrateTitle}>{row.title}</div>
                <div className={styles.migrateMeta}>{row.messageCount} 条</div>
              </div>
              <div className={styles.migrateSelect}>
                <Select
                  ariaLabel={t('migrationCharacter')}
                  value={
                    binding === undefined
                      ? 'default'
                      : binding === null
                        ? 'none'
                        : (binding as string)
                  }
                  options={[
                    { value: 'default', label: t('migrationFollowDefault') },
                    { value: 'none', label: t('migrationNoCard') },
                    ...cards.map((card) => ({ value: card.id, label: card.name })),
                  ]}
                  onChange={(value) =>
                    setBindings((current) => ({
                      ...current,
                      [row.id]: value === 'default' ? undefined : value === 'none' ? null : value,
                    }))
                  }
                />
              </div>
            </div>
          )
        })}
      </div>
      <p className={styles.migrateNote}>{t('migrationBindHint')}</p>
      {newCardOpen ? (
        <CardEditor
          card={null}
          onSave={(card) => {
            setCards([card, ...cards])
            setNewCardOpen(false)
            applyBulkCard(card.id)
          }}
          onClose={() => setNewCardOpen(false)}
        />
      ) : null}
    </Modal>
  )
}

/** 覆盖导入的二次确认，叠在设置弹窗上 */
const ImportConfirm = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const fileSize = historyImport.file?.size ?? 0
  const large = fileSize > 50 * 1024 * 1024
  // 大文件只提示、不自动改设置；老内核自动关闭一次「导入图片」（用户之后仍可手动打开）。
  const largeFile = fileSize > 20 * 1024 * 1024
  const chromeVersion = currentChromeMajorVersion()
  const oldKernel = chromeVersion !== null && chromeVersion < OLD_KERNEL_CHROME_VERSION
  const setIncludeImages = historyImport.setIncludeImages
  useEffect(() => {
    if (isMobile && large) {
      setIncludeImages(false)
    }
  }, [isMobile, large, setIncludeImages])
  useEffect(() => {
    if (oldKernel) {
      setIncludeImages(false)
    }
  }, [oldKernel, setIncludeImages])
  const selectedCount = historyImport.selected.size
  const allSelected =
    historyImport.choices.length > 0 &&
    historyImport.choices.every((row) => historyImport.selected.has(row.id))
  const [previewOpen, setPreviewOpen] = useState(false)
  useEffect(() => {
    if (historyImport.choices.length > 0) {
      setPreviewOpen(true)
    }
  }, [historyImport.file, historyImport.choices.length])
  const totalMessages = historyImport.choices.reduce((sum, row) => sum + row.messageCount, 0)
  const selectedMessages = historyImport.choices
    .filter((row) => historyImport.selected.has(row.id))
    .reduce((sum, row) => sum + row.messageCount, 0)
  const conflictCount = historyImport.choices.filter((row) => row.exists).length
  if (previewOpen && !historyImport.busy && historyImport.choices.length > 0) {
    return (
      <Modal
        title={t('historyImportPreviewTitle')}
        className={styles.importConfirm}
        onClose={historyImport.cancel}
        footer={
          <>
            <Button variant="outlined" size="m" onClick={historyImport.cancel}>
              {t('cancel')}
            </Button>
            <Button size="m" onClick={() => setPreviewOpen(false)}>
              {t('historyImportPreviewContinue')}
            </Button>
          </>
        }
      >
        <div className={styles.importOverview}>
          <div className={styles.importOverviewTitle}>
            {t('historyImportPreviewSummary', {
              sessions: historyImport.choices.length,
              messages: totalMessages,
            })}
          </div>
          <div className={styles.importOverviewMeta}>
            {t('historyImportPreviewSelected', {
              sessions: selectedCount,
              messages: selectedMessages,
            })}
          </div>
          <div className={styles.importOverviewMeta}>
            {t('historyImportPreviewSize', {
              size: (fileSize / (1024 * 1024)).toFixed(1),
            })}
          </div>
          {conflictCount > 0 ? (
            <div className={styles.importOverviewMeta}>
              {t('historyImportPreviewConflicts', { count: conflictCount })}
            </div>
          ) : null}
        </div>
        <p className={styles.importConfirmText}>{t('historyImportPreviewHint')}</p>
        <label className={styles.importImages}>
          <input
            type="checkbox"
            checked={historyImport.includeImages}
            onChange={(event) => historyImport.setIncludeImages(event.target.checked)}
          />
          <span>{t('historyImportIncludeImages')}</span>
        </label>
      </Modal>
    )
  }
  return (
    <>
      <Modal
        title={t('historyImportSelectTitle')}
        className={styles.importConfirm}
        mainClassName={styles.importMain}
        onClose={historyImport.cancel}
        footer={
          <>
            <Button variant="outlined" size="m" autoFocus onClick={historyImport.cancel}>
              {t('cancel')}
            </Button>
            <Button
              size="m"
              disabled={selectedCount === 0 || historyImport.busy}
              onClick={() => void historyImport.confirm()}
            >
              {t('historyImportSelected', { count: selectedCount })}
            </Button>
          </>
        }
      >
        {historyImport.busy && historyImport.choices.length === 0 ? (
          <div className={styles.importConfirmText}>
            {t('historyImportScanning')}
            <div className={styles.importProgressTrack}>
              <div className={styles.importProgressIndeterminate} />
            </div>
          </div>
        ) : (
          <>
            <div
              className={styles.importMode}
              role="radiogroup"
              aria-label={t('historyImportModeTitle')}
            >
              {(['new', 'merge'] as const).map((mode) => (
                <label
                  key={mode}
                  className={clsx(
                    styles.importModeOption,
                    historyImport.importMode === mode && styles.importModeActive
                  )}
                >
                  <input
                    type="radio"
                    name="history-import-mode"
                    checked={historyImport.importMode === mode}
                    disabled={historyImport.busy}
                    onChange={() => historyImport.setMode(mode)}
                  />
                  <span className={styles.importModeBody}>
                    <span className={styles.importModeTitle}>
                      {t(mode === 'new' ? 'historyImportModeNew' : 'historyImportModeMerge')}
                    </span>
                    <span className={styles.importModeHint}>
                      {t(
                        mode === 'new' ? 'historyImportModeNewHint' : 'historyImportModeMergeHint'
                      )}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            <div className={styles.importModeRemember}>{t('historyImportModeRemember')}</div>
            <div className={styles.importConfirmText}>{t('historyImportSelectHint')}</div>
            {historyImport.status?.error ? (
              <div className={styles.importLargeWarning}>
                {t(historyImport.status.key, historyImport.status.params)}
                {historyImport.includeImages ? ' ' + t('historyImportRetryHint') : null}
              </div>
            ) : null}
            {oldKernel && chromeVersion !== null ? (
              <div className={styles.importLargeWarning}>
                {t('historyImportOldKernel', { version: chromeVersion })}
              </div>
            ) : null}
            {largeFile ? (
              <div className={styles.importLargeWarning}>
                {t('historyImportLargeFile', {
                  size: (fileSize / (1024 * 1024)).toFixed(1),
                })}
              </div>
            ) : null}
            <label className={styles.importImages}>
              <input
                type="checkbox"
                checked={historyImport.includeImages}
                onChange={(event) => historyImport.setIncludeImages(event.target.checked)}
              />
              <span>{t('historyImportIncludeImages')}</span>
            </label>
            {isMobile && large ? (
              <div className={styles.importLargeWarning}>{t('historyImportMobileLarge')}</div>
            ) : null}
            {historyImport.file && historyImport.file.size > 300 * 1024 * 1024 ? (
              <div className={styles.importLargeWarning}>
                {t('historyImportLargeWarning', {
                  size: `${(historyImport.file.size / (1024 * 1024 * 1024)).toFixed(1)}GB`,
                })}
              </div>
            ) : null}
            <div className={styles.importSelectHead}>
              <span>{t('historyImportCount', { count: historyImport.choices.length })}</span>
              <div className={styles.importSelectActions}>
                <button
                  type="button"
                  disabled={historyImport.choices.length === 0}
                  onClick={allSelected ? historyImport.selectNone : historyImport.selectAll}
                >
                  {t(allSelected ? 'historyImportSelectNone' : 'historyImportSelectAll')}
                </button>
              </div>
            </div>
            <div className={styles.importChoices}>
              {historyImport.choices.map((row) => (
                <label key={row.id} className={styles.importChoice}>
                  <input
                    type="checkbox"
                    checked={historyImport.selected.has(row.id)}
                    onChange={() => historyImport.toggle(row.id)}
                  />
                  <span className={styles.importChoiceBody}>
                    <span className={styles.importChoiceTitle}>{row.title}</span>
                    <span className={styles.importChoiceMeta}>
                      {new Date(row.updatedAt).toLocaleDateString()} · {row.messageCount} 条
                      {row.exists
                        ? ` · ${t(
                            historyImport.importMode === 'merge'
                              ? 'historyImportExistsMerge'
                              : 'historyImportExistsNew'
                          )}`
                        : ''}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </>
        )}
      </Modal>
      {historyImport.conflicts.length > 0 ? (
        <Modal
          title={t('importConflictTitle')}
          closable
          onClose={historyImport.cancelConflicts}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={historyImport.cancelConflicts}>
                {t('cancel')}
              </Button>
              <Button size="m" onClick={historyImport.resolveConflicts}>
                {t('importConflictContinue')}
              </Button>
            </>
          }
        >
          <p className={styles.importConflictHint}>{t('importConflictHint')}</p>
          <div className={styles.importConflictList}>
            {historyImport.conflicts.map((row) => (
              <div key={row.id} className={styles.importConflictRow}>
                <div className={styles.importConflictTitle}>
                  {row.title || t('historyImportUntitled')}
                </div>
                <div className={styles.importConflictChoices} role="radiogroup">
                  <label className={styles.importConflictChoice}>
                    <input
                      type="radio"
                      name={`conflict-${row.id}`}
                      checked={row.decision === 'merge'}
                      onChange={() => historyImport.setConflictDecision(row.id, 'merge')}
                    />
                    <span>{t('historyImportModeMerge')}</span>
                  </label>
                  <label className={styles.importConflictChoice}>
                    <input
                      type="radio"
                      name={`conflict-${row.id}`}
                      checked={row.decision === 'new'}
                      onChange={() => historyImport.setConflictDecision(row.id, 'new')}
                    />
                    <span>{t('historyImportModeNew')}</span>
                  </label>
                </div>
              </div>
            ))}
          </div>
        </Modal>
      ) : null}
    </>
  )
}

const themeOptions: { value: ThemePreference; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'light',
    label: 'avatarMenuSettingsDialogThemeSelectLightOption',
    icon: <IconLightOutline16 />,
  },
  {
    value: 'dark',
    label: 'avatarMenuSettingsDialogThemeSelectDarkOption',
    icon: <IconDarkOutline16 />,
  },
  {
    value: 'system',
    label: 'avatarMenuSettingsDialogThemeSelectSystemOption',
    icon: <IconFollowsystemOutline16 />,
  },
]

/**
 * 主题项：标题下方浅色 / 深色 / 跟随系统三个选块。
 * 与下方语言选项连续排列。
 */
/** 模型选择：官方两档 + 自定义 ID；切换只影响之后的消息 */

/** 调用日志：只记元数据（地址/模型/状态码/耗时/错误原文），不含 API Key 与对话内容 */
const CallLogSettings = () => {
  const t = useTranslate()
  const entries = useApiCalls((state) => state.entries)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(formatApiCalls(entries))
      showToast(t('logsCopied'))
    } catch {
      showToast(t('logsCopyFailed'))
    }
  }
  return (
    <>
      <div className={styles.logsToolbar}>
        <p className={styles.logsHint}>{t('logsHint')}</p>
        <div className={styles.logsActions}>
          <Button size="s" variant="outlined" onClick={copy} disabled={!entries.length}>
            <IconCopyOutline16 />
            {t('logsCopy')}
          </Button>
          <Button
            size="s"
            variant="dangerOutlined"
            onClick={clearApiCalls}
            disabled={!entries.length}
          >
            {t('logsClear')}
          </Button>
        </div>
      </div>
      {entries.length === 0 ? (
        <p className={styles.logsEmpty}>{t('logsEmpty')}</p>
      ) : (
        <div className={styles.logsList}>
          {entries.map((entry) => (
            <div key={entry.id} className={styles.logRow}>
              <div className={styles.logHead}>
                <span className={clsx(styles.logStatus, entry.ok ? styles.logOk : styles.logFail)}>
                  {entry.status ?? (entry.ok ? 'OK' : 'ERR')}
                </span>
                <span className={styles.logPath}>
                  {entry.method} {entry.host}
                  {entry.path}
                </span>
                <span className={styles.logTime}>{formatTime(entry.at)}</span>
                <span className={styles.logMs}>{entry.ms}ms</span>
              </div>
              {entry.model ? <div className={styles.logModel}>model: {entry.model}</div> : null}
              {entry.error ? <div className={styles.logError}>{entry.error}</div> : null}
              {entry.requestId ? <div className={styles.logMeta}>{entry.requestId}</div> : null}
            </div>
          ))}
        </div>
      )}
    </>
  )
}

const SafetySetting = () => {
  const t = useTranslate()
  const safety = useSettings((state) => state.safety)
  return (
    <SettingCell
      label={t('settingsSafety')}
      description={t('settingsSafetyHint')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsSafety')}
          value={safety}
          options={[
            { value: 'none', label: t('settingsSafetyNone') },
            { value: 'low', label: t('settingsSafetyLow') },
            { value: 'high', label: t('settingsSafetyHigh') },
          ]}
          onChange={(value) => {
            setSafety(value as 'none' | 'low' | 'high')
            if (value === 'none') {
              showToast(
                t(
                  useSettings.getState().apiOrigin
                    ? 'settingsSafetyNoneThirdParty'
                    : 'settingsSafetyNoneHint'
                ),
                {
                  durationMs: 7000,
                }
              )
            }
          }}
        />
      }
    />
  )
}

const ThinkingEffortSetting = () => {
  const t = useTranslate()
  const effort = useSettings((state) => state.thinkingEffort)
  return (
    <SettingCell
      label={t('settingsThinkingEffort')}
      description={t('settingsThinkingEffortHint')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsThinkingEffort')}
          value={effort}
          options={[
            { value: 'low', label: t('settingsThinkingLow') },
            { value: 'high', label: t('settingsThinkingHigh') },
            { value: 'max', label: t('settingsThinkingMax') },
          ]}
          onChange={(value) => setThinkingEffort(value as 'low' | 'high' | 'max')}
        />
      }
    />
  )
}

const UtilityModelSetting = () => {
  const t = useTranslate()
  const utilityModel = useSettings((state) => state.utilityModel)
  const cards = useSettings((state) => state.apiCards)
  const current = utilityModel && utilityModel !== 'follow' ? utilityModel : 'follow'
  // 后台任务模型也只能从各站点卡片的「我的模型」里选，和聊天框保持同一来源。
  const available = [
    ...new Set(cards.filter((card) => card.enabled).flatMap((card) => card.models)),
  ]
  const options = available.length > 0 ? available : ['deepseek-flash']
  if (current !== 'follow' && !options.includes(current)) {
    options.unshift(current)
  }
  return (
    <SettingCell
      label={t('settingsUtilityModel')}
      description={t('settingsUtilityModelHint')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsUtilityModel')}
          value={current}
          options={[
            { value: 'follow', label: t('settingsUtilityModelFollow') },
            ...options.map((id) => ({
              value: id,
              label:
                id === 'deepseek-flash'
                  ? t('settingsModelFlash')
                  : id === 'deepseek-v4-pro'
                    ? t('settingsModelPro')
                    : id,
            })),
          ]}
          onChange={(value) => setUtilityModel(value)}
        />
      }
    />
  )
}

const ThemeSetting = () => {
  const t = useTranslate()
  const themePreference = useSettings((state) => state.themePreference)
  const label = t('avatarMenuSettingsDialogThemeItemLabel')
  return (
    <div className={styles.theme}>
      {label}
      <div role="radiogroup" aria-label={label} className={styles.themeOptions}>
        {themeOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={themePreference === option.value}
            className={clsx(
              styles.themeOption,
              themePreference === option.value && styles.themeOptionSelected
            )}
            onClick={() => setThemePreference(option.value)}
          >
            {option.icon}
            {t(option.label)}
          </button>
        ))}
      </div>
    </div>
  )
}

const ACCENTS = ['#4d6bfe', '#0f9d76', '#d97a1e', '#c2417b', '#6b5ce7', '#3b82f6']

/** 单张头像 data URL 上限；320px JPEG 正常 20–60KB，超过多半是原图没压 */
const MAX_AVATAR_DATA_URL = 256 * 1024
const dataUrlBytes = (value: string) => {
  const comma = value.indexOf(',')
  return comma < 0 ? value.length : Math.ceil(((value.length - comma - 1) * 3) / 4)
}

/** 头像来源：同步角色卡/人设卡，或自定义上传 */
const AvatarSetting = ({
  label,
  source,
  custom,
  syncImage,
  syncHint,
  syncOptionLabel,
  fallback,
  onSource,
  onCustom,
  onReset,
}: {
  label: string
  source: AvatarSource
  custom: string | null
  syncImage: string | null
  syncHint: string
  syncOptionLabel: string
  fallback: string
  onSource: (source: AvatarSource) => void
  onCustom: (value: string | null) => void
  onReset: () => void
}) => {
  const t = useTranslate()
  const inputRef = useRef<HTMLInputElement>(null)
  const [cropFile, setCropFile] = useState<File | null>(null)
  const preview = (source === 'custom' ? custom : null) ?? syncImage
  return (
    <SettingCell
      label={label}
      description={source === 'custom' ? t('appearanceAvatarCustomHint') : syncHint}
      status={null}
      className={styles.avatarCell}
      action={
        <div className={styles.avatarSetting}>
          <div className={styles.avatarRow}>
            {preview ? (
              <img className={styles.avatarPreview} src={preview} alt="" />
            ) : (
              <div className={styles.avatarPreview}>{fallback}</div>
            )}
            <Select
              ariaLabel={label}
              value={source}
              options={[
                { value: 'sync', label: syncOptionLabel },
                { value: 'custom', label: t('appearanceAvatarSourceCustom') },
              ]}
              onChange={(value) => onSource(value as AvatarSource)}
            />
            {source === 'custom' ? (
              <>
                <Button size="s" onClick={() => inputRef.current?.click()}>
                  {t('appearanceUpload')}
                </Button>
                {custom ? (
                  <Button size="s" variant="outlined" onClick={onReset}>
                    {t('appearanceResetAvatar')}
                  </Button>
                ) : null}
                <input
                  ref={inputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (file) {
                      setCropFile(file)
                    }
                  }}
                />
              </>
            ) : null}
          </div>
          {cropFile ? (
            <ImageCropper
              file={cropFile}
              title={t('cropAvatarTitle')}
              aspect={1}
              outputWidth={320}
              onCancel={() => setCropFile(null)}
              onCrop={(data) => {
                if (dataUrlBytes(data) > MAX_AVATAR_DATA_URL) {
                  showToast(t('appearanceAvatarTooLarge'))
                  setCropFile(null)
                  return
                }
                onCustom(data)
                setCropFile(null)
              }}
            />
          ) : null}
        </div>
      }
    />
  )
}

/** 对方气泡背景留空时跟随主题二级底色（浅色模式近似值），仅用于颜色选择器的初始显示 */

const MemorySettings = () => {
  const t = useTranslate()
  const autoMemory = useSettings((state) => state.autoMemory)
  const recentReference = useSettings((state) => state.memoryRecentReference)
  const checkpointChars = useSettings((state) => state.memoryCheckpointChars)
  return (
    <>
      <SectionLabel label={t('memoryTitle')} />
      <SettingCell
        label={t('memoryAuto')}
        description={t('memoryAutoDescription')}
        status={null}
        action={<Toggle label={t('memoryAuto')} checked={autoMemory} onChange={setAutoMemory} />}
      />
      <SettingCell
        label={t('memoryRecentReference')}
        description={t('memoryRecentReferenceHint')}
        status={null}
        action={
          <Toggle
            label={t('memoryRecentReference')}
            checked={recentReference}
            onChange={setMemoryRecentReference}
          />
        }
      />
      <SettingCell
        label={t('memorySummaryLimit')}
        description={t('memorySummaryLimitHint')}
        status={null}
        action={
          <Select
            ariaLabel={t('memorySummaryLimit')}
            value={String(checkpointChars)}
            options={[
              { value: '4000', label: t('memorySummaryLimitSmall') },
              { value: '8000', label: t('memorySummaryLimitDefault') },
              { value: '12000', label: t('memorySummaryLimitLarge') },
              { value: '16000', label: t('memorySummaryLimitMax') },
            ]}
            onChange={(value) => setMemoryCheckpointChars(Number(value))}
          />
        }
      />
      <SettingCell
        label={t('memoryInstructionWhere')}
        description={t('memoryInstructionWhereHint')}
        status={null}
        action={null}
      />
    </>
  )
}

const AppearanceSettings = () => {
  const t = useTranslate()
  const appearance = useSettings((state) => state.appearance)
  const sendClockTime = useSettings((state) => state.sendClockTime)
  const personas = usePersonas((state) => state.personas)
  const cards = useCards((state) => state.cards)
  const activePersonaId = useSettings((state) => state.roleplay.activePersonaId)
  const activeCardId = useSettings((state) => state.roleplay.activeCardId)
  const activePersona = personas.find((item) => item.id === activePersonaId)
  const activeCard = cards.find((item) => item.id === activeCardId)
  const inApk = typeof window.YeJianAndroid !== 'undefined'
  const showSessionMode = useSettings((state) => state.showSessionMode)
  const bgInputRef = useRef<HTMLInputElement>(null)
  const [cropFile, setCropFile] = useState<File | null>(null)
  const backgrounds: { value: ChatBackground; label: string }[] = [
    { value: 'default', label: t('appearanceBgDefault') },
    { value: 'custom', label: t('appearanceBgCustom') },
  ]
  return (
    <>
      {/* 1. 主题 / 强调色 / 聊天背景 */}
      <SectionLabel label={t('appearanceGroupTheme')} />
      <ThemeSetting />
      <SettingCell
        label={t('appearanceAccent')}
        status={null}
        action={
          <div className={styles.swatches}>
            {ACCENTS.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={color}
                className={clsx(
                  styles.swatch,
                  appearance.accentColor === color && styles.swatchActive
                )}
                style={{ background: color }}
                onClick={() => setAppearance({ accentColor: color })}
              />
            ))}
          </div>
        }
      />
      <SettingCell
        label={t('appearanceBackground')}
        status={null}
        action={
          <Select
            ariaLabel={t('appearanceBackground')}
            value={appearance.chatBackground}
            options={backgrounds}
            onChange={(value) => setAppearance({ chatBackground: value })}
          />
        }
      />
      {appearance.chatBackground === 'custom' ? (
        <SettingCell
          label={t('appearanceBgCustom')}
          status={null}
          action={
            <div className={styles.avatarRow}>
              {appearance.chatBackgroundImage ? (
                <img className={styles.bgPreview} src={appearance.chatBackgroundImage} alt="" />
              ) : null}
              <Button size="s" onClick={() => bgInputRef.current?.click()}>
                {t('appearancePickPhoto')}
              </Button>
              {appearance.chatBackgroundImage ? (
                <Button
                  size="s"
                  variant="outlined"
                  onClick={() =>
                    setAppearance({ chatBackground: 'default', chatBackgroundImage: null })
                  }
                >
                  {t('appearanceRemove')}
                </Button>
              ) : null}
              <input
                ref={bgInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) {
                    setCropFile(file)
                  }
                }}
              />
              {cropFile ? (
                <ImageCropper
                  file={cropFile}
                  title={t('cropBackgroundTitle')}
                  aspect={3 / 4}
                  outputWidth={1200}
                  onCancel={() => setCropFile(null)}
                  onCrop={(data) => {
                    setAppearance({ chatBackgroundImage: data })
                    setCropFile(null)
                  }}
                />
              ) : null}
            </div>
          }
        />
      ) : null}
      {appearance.chatBackground !== 'default' ? (
        <SettingCell
          label={t('appearanceBgDim')}
          status={null}
          action={
            <input
              className={styles.range}
              type="range"
              min={0}
              max={60}
              step={5}
              value={appearance.chatBackgroundDim}
              aria-label={t('appearanceBgDim')}
              onChange={(event) => setAppearance({ chatBackgroundDim: Number(event.target.value) })}
            />
          }
        />
      ) : null}
      <SettingCell
        label={t('appearanceShowMessageUsage')}
        description={t('appearanceShowMessageUsageHint')}
        status={null}
        action={
          <Toggle
            label={t('appearanceShowMessageUsage')}
            checked={appearance.showMessageUsage}
            onChange={(checked) => setAppearance({ showMessageUsage: checked })}
          />
        }
      />

      <SettingCell
        label={t('appearanceShowMessageChars')}
        description={t('appearanceShowMessageCharsHint')}
        status={null}
        action={
          <Toggle
            label={t('appearanceShowMessageChars')}
            checked={appearance.showMessageChars}
            onChange={(checked) => setAppearance({ showMessageChars: checked })}
          />
        }
      />

      {/* 3. 头像来源：同步角色卡/人设卡，或自定义 */}
      <SectionLabel label={t('appearanceGroupAvatar')} />
      <AvatarSetting
        label={t('appearanceUserAvatar')}
        source={appearance.userAvatarSource}
        custom={appearance.userAvatar}
        syncImage={activePersona?.avatar ?? null}
        syncHint={t('appearanceAvatarSyncPersonaHint')}
        syncOptionLabel={t('appearanceAvatarSourceSyncPersona')}
        fallback="我"
        onSource={(source) => setAppearance({ userAvatarSource: source })}
        onCustom={(value) => setAppearance({ userAvatar: value })}
        onReset={() => setAppearance({ userAvatarSource: 'sync', userAvatar: null })}
      />
      <AvatarSetting
        label={t('appearanceAssistantAvatar')}
        source={appearance.assistantAvatarSource}
        custom={appearance.assistantAvatar}
        syncImage={activeCard?.avatar ?? null}
        syncHint={t('appearanceAvatarSyncCardHint')}
        syncOptionLabel={t('appearanceAvatarSourceSyncCard')}
        fallback={activeCard?.name.slice(0, 1) || '夜'}
        onSource={(source) => setAppearance({ assistantAvatarSource: source })}
        onCustom={(value) => setAppearance({ assistantAvatar: value })}
        onReset={() => setAppearance({ assistantAvatarSource: 'sync', assistantAvatar: null })}
      />

      {/* 4. 时间：界面显示 + 给模型的时刻，两个独立开关 */}
      <SectionLabel label={t('appearanceGroupTime')} />
      <SettingCell
        label={t('appearanceShowMessageTime')}
        description={t('appearanceShowMessageTimeHint')}
        status={null}
        action={
          <Toggle
            label={t('appearanceShowMessageTime')}
            checked={appearance.showMessageTime}
            onChange={(checked) => setAppearance({ showMessageTime: checked })}
          />
        }
      />
      <SettingCell
        label={t('appearanceSendClockTime')}
        description={t('appearanceSendClockTimeHint')}
        status={null}
        action={
          <Toggle
            label={t('appearanceSendClockTime')}
            checked={sendClockTime}
            onChange={setSendClockTime}
          />
        }
      />

      {/* 5. 我的气泡与头像 */}
      <SectionLabel label={t('appearanceGroupMyBubble')} />
      <SettingCell
        label={t('appearanceShowAvatars')}
        status={null}
        action={
          <Toggle
            label={t('appearanceShowAvatars')}
            checked={appearance.showAvatars}
            onChange={(checked) => setAppearance({ showAvatars: checked })}
          />
        }
      />
      {/* 4. 悬浮球（与气泡无关，单独一组） */}
      <SectionLabel label={t('appearanceGroupFloatingBall')} />
      <SettingCell
        label={t('appearanceFloatingBall')}
        description={t('appearanceFloatingBallHint')}
        status={null}
        action={
          <Toggle
            label={t('appearanceFloatingBall')}
            checked={appearance.floatingBall}
            onChange={(checked) => setAppearance({ floatingBall: checked })}
          />
        }
      />
      {appearance.floatingBall ? (
        <>
          <SettingCell
            label={t('appearanceBallTuck')}
            description={t('appearanceBallTuckHint')}
            status={null}
            action={
              <Toggle
                label={t('appearanceBallTuck')}
                checked={appearance.floatingBallTuck}
                onChange={(checked) => setAppearance({ floatingBallTuck: checked })}
              />
            }
          />
          <SettingCell
            label={t('appearanceBallIcon')}
            description={t('appearanceBallIconHint')}
            status={null}
            action={
              <Select
                ariaLabel={t('appearanceBallIcon')}
                value={appearance.floatingBallIcon}
                options={[
                  { value: 'logo', label: t('appearanceBallIconLogo') },
                  { value: 'char', label: t('appearanceBallIconChar') },
                  { value: 'dot', label: t('appearanceBallIconDot') },
                ]}
                onChange={(value) =>
                  setAppearance({ floatingBallIcon: value as 'logo' | 'char' | 'dot' })
                }
              />
            }
          />
          <SettingCell
            label={t('appearanceBallMotion')}
            description={t('appearanceBallMotionHint')}
            status={null}
            action={
              <Select
                ariaLabel={t('appearanceBallMotion')}
                value={appearance.floatingBallMotion}
                options={[
                  { value: 'full', label: t('appearanceBallMotionFull') },
                  { value: 'subtle', label: t('appearanceBallMotionSubtle') },
                  { value: 'off', label: t('appearanceBallMotionOff') },
                ]}
                onChange={(value) =>
                  setAppearance({ floatingBallMotion: value as 'full' | 'subtle' | 'off' })
                }
              />
            }
          />
          <SettingCell
            label={t('appearanceBallAction')}
            description={t('appearanceBallActionHint')}
            status={null}
            action={
              <Select
                ariaLabel={t('appearanceBallAction')}
                value={appearance.floatingBallAction}
                options={[
                  { value: 'single', label: t('appearanceBallActionSingle') },
                  { value: 'double', label: t('appearanceBallActionDouble') },
                  { value: 'none', label: t('appearanceBallActionNone') },
                ]}
                onChange={(value) =>
                  setAppearance({
                    floatingBallAction: value as 'single' | 'double' | 'none',
                  })
                }
              />
            }
          />
        </>
      ) : null}

      <SettingCell
        label={t('appearanceSessionMode')}
        description={t('appearanceSessionModeHint')}
        status={null}
        action={
          <Toggle
            label={t('appearanceSessionMode')}
            checked={showSessionMode}
            onChange={setShowSessionMode}
          />
        }
      />
      {inApk ? (
        <SettingCell
          label={t('appearanceNavMoon')}
          description={t('appearanceNavMoonHint')}
          status={null}
          action={
            <Toggle
              label={t('appearanceNavMoon')}
              checked={appearance.navMoon}
              onChange={(checked) => setAppearance({ navMoon: checked })}
            />
          }
        />
      ) : null}
      <SettingCell
        label={t('appearanceReset')}
        description={t('appearanceResetHint')}
        status={null}
        action={
          <Button size="s" variant="outlined" onClick={resetAppearance}>
            {t('appearanceResetAction')}
          </Button>
        }
      />
    </>
  )
}

const CardsSettings = () => {
  const t = useTranslate()
  const roleplay = useSettings((state) => state.roleplay)
  const cardExport = useSettings((state) => state.cardExport)
  const cards = useCards((state) => state.cards)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<CharacterCard | null>(null)
  const [jsonText, setJsonText] = useState('')
  const [groupIds, setGroupIds] = useState<string[]>([])
  const [groupReactions, setGroupReactions] = useState(true)
  const [groupOpen, setGroupOpen] = useState(false)
  const importRef = useRef<HTMLInputElement>(null)
  const [compat, setCompat] = useState<{
    cardId: string
    name: string
    report: CardCompatibility
  } | null>(null)
  const activeCard = cards.find((item) => item.id === roleplay.activeCardId)

  const update = (next: CharacterCard[]) => {
    setCards(next)
  }

  const activate = (card: CharacterCard | null) => {
    setRoleplay({ activeCardId: card?.id ?? null })
  }

  const openEditor = (card: CharacterCard | null) => {
    setEditing(card)
    setEditorOpen(true)
  }

  const saveCard = (card: CharacterCard) => {
    const exists = cards.some((item) => item.id === card.id)
    const next = exists
      ? cards.map((item) => (item.id === card.id ? card : item))
      : [card, ...cards]
    update(next)
    if (!exists && !roleplay.activeCardId) {
      activate(card)
    }
    setEditorOpen(false)
    showToast(t('cardsSaved', { name: card.name }))
  }

  const toggleGroup = (card: CharacterCard) => {
    setGroupIds((current) => {
      if (current.includes(card.id)) {
        return current.filter((id) => id !== card.id)
      }
      if (current.length >= 3) {
        showToast(t('cardsGroupMax'))
        return current
      }
      return [...current, card.id]
    })
  }

  const toggleCardPin = (card: CharacterCard) => {
    update(cards.map((item) => (item.id === card.id ? { ...item, pinned: !item.pinned } : item)))
  }

  const removeCard = (card: CharacterCard) => {
    pushTrash('card', card.name || '未命名角色', card)
    setGroupIds((current) => current.filter((id) => id !== card.id))
    update(cards.filter((item) => item.id !== card.id))
    if (roleplay.activeCardId === card.id) {
      activate(null)
    }
  }

  const importCard = async (file: File) => {
    try {
      const rawReport = await scanCardFile(file)
      const rawRegex = await extractCardRegexFromFile(file)
      const card = await parseCardFile(file)
      const regexScripts = rawRegex.length
        ? rawRegex
        : normalizeCardRegexRules(card.extensions ?? card.extraData)
      if (regexScripts.length > 0) {
        card.regexScripts = regexScripts
      }
      update([card, ...cards])
      activate(card)
      setCompat({
        cardId: card.id,
        name: card.name,
        report: rawReport ?? scanCardCompatibility(card),
      })
      showToast(t('cardsImported', { name: card.name }))
    } catch (error) {
      showToast(
        t('cardsImportFailed', {
          message: error instanceof Error ? error.message : String(error),
        })
      )
    }
  }

  return (
    <>
      <SectionLabel label={t('settingsGroupCards')} />
      <SettingCell
        label={t('cardsImport')}
        description={t('cardsDocHint')}
        status={null}
        action={
          <>
            <Button size="s" onClick={() => importRef.current?.click()}>
              {t('cardsImport')}
            </Button>
            <input
              ref={importRef}
              type="file"
              accept=".png,image/png,.jpg,.jpeg,image/jpeg,.charx,.byaf,.zip,.yaml,.yml,.json,application/json,.docx,.txt,.md,.gpg"
              hidden
              onChange={async (event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) {
                  await importCard(file)
                }
              }}
            />
          </>
        }
      />
      <div className={styles.cardToolbar}>
        <Button variant="outlined" size="s" onClick={() => openEditor(null)}>
          {t('cardsNew')}
        </Button>
        {activeCard ? (
          <Button
            variant="outlined"
            size="s"
            onClick={() =>
              setCompat({
                cardId: activeCard.id,
                name: activeCard.name,
                report: scanCardCompatibility(activeCard),
              })
            }
          >
            {t('cardsCompatCheck')}
          </Button>
        ) : null}
        <Button
          variant="outlined"
          size="s"
          disabled={cards.length < 2}
          onClick={() => {
            setGroupIds([])
            setGroupOpen(true)
          }}
        >
          {t('cardsGroupCreate')}
        </Button>
      </div>
      {cards.length === 0 ? <div className={styles.cardsEmptyText}>{t('cardsEmpty')}</div> : null}
      {cards.length > 0 ? (
        <div className={styles.cardList}>
          {cards.map((card) => (
            <div key={card.id} className={styles.cardItem}>
              {card.avatar ? (
                <img className={styles.cardAvatar} src={card.avatar} alt="" />
              ) : (
                <div className={styles.cardAvatar}>{card.name.slice(0, 1)}</div>
              )}
              <div className={styles.cardInfo}>
                <div className={styles.cardName}>
                  {card.name}
                  {roleplay.activeCardId === card.id ? (
                    <span className={styles.cardDefault}>{t('cardsDefaultBadge')}</span>
                  ) : null}
                </div>
                <div className={styles.cardDesc}>
                  {card.description || card.personality || card.systemPrompt}
                </div>
              </div>
              <Button
                size="s"
                variant={roleplay.activeCardId === card.id ? 'primary' : 'outlined'}
                onClick={() => activate(card)}
              >
                {roleplay.activeCardId === card.id ? t('cardsActive') : t('cardsUse')}
              </Button>
              <IconButton
                size="xs"
                tooltip={t('cardsEdit')}
                aria-label={t('cardsEdit')}
                icon={<IconEditOutline16 />}
                onClick={() => openEditor(card)}
              />
              <Menu
                options={[
                  {
                    key: 'pin',
                    label: card.pinned ? t('cardsUnpin') : t('cardsPin'),
                    icon: <IconPinOutline16 />,
                    onSelect: () => toggleCardPin(card),
                  },
                  ...(cardExport
                    ? [
                        {
                          key: 'export-v2',
                          label: t('cardsExportV2'),
                          icon: <IconDownloadOutline16 />,
                          onSelect: () =>
                            downloadCardJson(card.name, JSON.stringify(cardToJson(card), null, 2)),
                        },
                        {
                          key: 'export-v3',
                          label: t('cardsExportV3'),
                          icon: <IconDownloadOutline16 />,
                          onSelect: () =>
                            downloadCardJson(
                              card.name,
                              JSON.stringify(cardToJsonV3(card), null, 2)
                            ),
                        },
                      ]
                    : []),
                  {
                    key: 'delete',
                    label: t('cardsRemove'),
                    icon: <IconTrashOutline16 />,
                    danger: true,
                    onSelect: () => removeCard(card),
                  },
                ]}
              >
                {({ toggle }) => (
                  <IconButton
                    size="xs"
                    tooltip={t('more')}
                    icon={<IconEllipsisOutline16 />}
                    onClick={toggle}
                  />
                )}
              </Menu>
            </div>
          ))}
        </div>
      ) : null}
      {roleplay.activeCardId ? (
        <button type="button" className={styles.resetAppearance} onClick={() => activate(null)}>
          {t('cardsNone')}
        </button>
      ) : null}
      <details className={styles.apiKeyGuide}>
        <summary className={styles.apiKeyGuideSummary}>
          {t('cardsPasteJson')}
          <span className={styles.apiKeyGuideChevron}>▾</span>
        </summary>
        <div className={styles.apiKeyGuideBody}>
          <textarea
            className={styles.personaText}
            placeholder={t('cardsJsonPlaceholder')}
            value={jsonText}
            onChange={(event) => setJsonText(event.target.value)}
          />
          <Button
            size="s"
            onClick={() => {
              try {
                const card = parseCardJson(jsonText)
                update([card, ...cards])
                activate(card)
                setJsonText('')
                showToast(t('cardsImported', { name: card.name }))
              } catch (error) {
                showToast(
                  t('cardsImportFailed', {
                    message: error instanceof Error ? error.message : String(error),
                  })
                )
              }
            }}
          >
            {t('cardsSave')}
          </Button>
        </div>
      </details>
      <SettingCell
        label={t('cardsTemplateTitle')}
        description={t('cardsTemplateHint')}
        status={null}
        className={styles.stackedCell}
        action={
          <div className={styles.transferActions}>
            <Button size="s" variant="outlined" onClick={downloadCardDocxTemplate}>
              {t('cardsTemplateCard')}
            </Button>
            <Button size="s" variant="outlined" onClick={downloadCardBookTemplateDocx}>
              {t('cardsTemplateBookWord')}
            </Button>
          </div>
        }
      />
      <SectionLabel label={t('settingsGroupStyle')} />
      <SettingCell
        label={t('settingsMode')}
        description={t('settingsModeHint')}
        status={null}
        action={
          <Select
            ariaLabel={t('settingsMode')}
            value={roleplay.mode}
            options={[
              { value: 'roleplay', label: t('settingsModeRoleplay') },
              { value: 'storyteller', label: t('settingsModeStoryteller') },
            ]}
            onChange={(value) => setRoleplay({ mode: value as 'roleplay' | 'storyteller' })}
          />
        }
      />
      <SettingCell
        label={t('cardsExportToggle')}
        description={t('cardsExportToggleHint')}
        status={null}
        action={
          <Toggle
            label={t('cardsExportToggle')}
            checked={cardExport}
            onChange={(checked) => setCardExport(checked)}
          />
        }
      />
      {editorOpen ? (
        <CardEditor card={editing} onSave={saveCard} onClose={() => setEditorOpen(false)} />
      ) : null}
      {compat ? (
        <CardCompatibilityReport
          cardName={compat.name}
          report={compat.report}
          onClose={() => setCompat(null)}
          onEnable={() => {
            const ids = compat.report.plugins
            update(
              cards.map((card) =>
                card.id === compat.cardId
                  ? {
                      ...card,
                      pluginBindings: {
                        ...card.pluginBindings,
                        ...Object.fromEntries(ids.map((id) => [id, true])),
                      },
                    }
                  : card
              )
            )
            setCompat(null)
            showToast(t('cardsCompatEnabled'))
          }}
        />
      ) : null}
      {groupOpen ? (
        <Modal
          title={t('cardsGroupCreate')}
          closable
          onClose={() => setGroupOpen(false)}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={() => setGroupOpen(false)}>
                {t('cancel')}
              </Button>
              <Button
                variant="primary"
                size="m"
                disabled={groupIds.length < 2}
                onClick={() => {
                  newGroupChat(groupIds, groupReactions)
                  setGroupIds([])
                  setGroupOpen(false)
                  closeSettings()
                }}
              >
                {t('cardsGroupConfirm', { count: groupIds.length })}
              </Button>
            </>
          }
        >
          <p className={styles.groupHint}>{t('cardsGroupModalHint')}</p>
          <label className={styles.groupReaction}>
            <input
              type="checkbox"
              checked={groupReactions}
              onChange={(event) => setGroupReactions(event.target.checked)}
            />
            <span>{t('cardsGroupReactions')}</span>
          </label>
          <div className={styles.cardList}>
            {cards.map((card) => (
              <label key={card.id} className={styles.cardItem}>
                <input
                  type="checkbox"
                  checked={groupIds.includes(card.id)}
                  onChange={() => toggleGroup(card)}
                />
                {card.avatar ? (
                  <img className={styles.cardAvatar} src={card.avatar} alt="" />
                ) : (
                  <div className={styles.cardAvatar}>{card.name.slice(0, 1)}</div>
                )}
                <div className={styles.cardInfo}>
                  <div className={styles.cardName}>{card.name}</div>
                </div>
              </label>
            ))}
          </div>
        </Modal>
      ) : null}
    </>
  )
}

const AboutSettings = () => {
  const t = useTranslate()
  const onVersionTap = useDevModesTap()
  const devModes = useSettings((state) => state.devModes)
  const aboutItems = [
    ['aboutUnofficialTitle', 'aboutUnofficialText'],
    ['aboutDisclaimerTitle', 'aboutDisclaimerText'],
    ['aboutContentTitle', 'aboutContentText'],
    ['aboutPrivacyTitle', 'aboutPrivacyText'],
  ] as const
  return (
    <div className={styles.about}>
      <VersionPanel />
      <div className={styles.aboutItem}>
        <div className={styles.aboutTitle}>{t('aboutFreeCostTitle')}</div>
        <p>{t('aboutFreeCostText')}</p>
      </div>
      {aboutItems.map(([title, body]) => (
        <div key={title} className={styles.aboutItem}>
          <div className={styles.aboutTitle}>{t(title)}</div>
          <p>{t(body)}</p>
        </div>
      ))}
      <div className={styles.aboutItem}>
        <div className={styles.aboutTitle}>{t('guideTipsTitle')}</div>
        <ul className={styles.aboutTips}>
          <li>{t('guideTip1')}</li>
          <li>{t('guideTip2')}</li>
          <li>{t('guideTip3')}</li>
        </ul>
      </div>
      <div className={styles.aboutItem}>
        <div className={styles.aboutTitle}>{t('aboutServerTitle')}</div>
        <p>{t('aboutServerText')}</p>
      </div>
      <div className={styles.aboutItem}>
        <div className={styles.aboutTitle}>{t('diagnosticsTitle')}</div>
        <p>{t('diagnosticsHint')}</p>
        <div className={styles.diagnosticsActions}>
          <SelfCheckEntry />
          <Button size="s" variant="outlined" onClick={() => void downloadDiagnostics()}>
            {t('diagnosticsExport')}
          </Button>
          <Button
            size="s"
            variant="outlined"
            onClick={() => {
              clearDiagnostics()
              showToast({ key: 'diagnosticsCleared' })
            }}
          >
            {t('diagnosticsClear')}
          </Button>
        </div>
      </div>
      <div className={styles.aboutItem}>
        <div className={styles.aboutTitle}>{t('feedbackTitle')}</div>
        <p>{t('feedbackHint')}</p>
        <a
          className={styles.feedbackLink}
          href="https://github.com/099632/yejian/issues"
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('feedbackOpen')}
        </a>
      </div>

      {devModes ? (
        <SettingCell
          label={t('devModesTitle')}
          description={t('devModesHint')}
          status={null}
          action={
            <Toggle
              label={t('devModesTitle')}
              checked
              onChange={(checked) => {
                if (checked) {
                  return
                }
                setDevModes(false)
                showToast({ key: 'devModesOff' })
              }}
            />
          }
        />
      ) : null}
      <div
        className={styles.version}
        role="button"
        tabIndex={0}
        onClick={onVersionTap}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            onVersionTap()
          }
        }}
      >
        夜笺 {currentVersion()} · {t('aboutLicense')}
      </div>
    </div>
  )
}

/** 账户余额：GET /user/balance，只读，不产生模型费用 */
/** 连点版本号 5 下解锁 / 关闭「漫游 / 执笔」两个新模式（开发者选项式） */
const useDevModesTap = () => {
  const devModes = useSettings((state) => state.devModes)
  const taps = useRef({ count: 0, at: 0 })
  return () => {
    // 已开启时连点不做任何事：关闭走本页底部那个可见开关，避免「用隐藏手势再藏起来」的自欺欺人
    if (devModes) {
      return
    }
    const now = Date.now()
    const count = now - taps.current.at > 1500 ? 1 : taps.current.count + 1
    taps.current = { count, at: now }
    if (count < 5) {
      return
    }
    taps.current = { count: 0, at: now }
    setDevModes(true)
    showToast({ key: 'devModesOn' })
  }
}

const BalanceSetting = () => {
  const t = useTranslate()
  const cards = useSettings((state) => state.apiCards)
  const activeId = useSettings((state) => state.activeCardId)
  const active = cards.find((card) => card.id === activeId) ?? cards[0]
  const apiKey = active?.apiKey.trim() ?? ''
  const data = useBalance((state) => state.data)
  const loading = useBalance((state) => state.loading)
  const error = useBalance((state) => state.error)
  const load = useBalance((state) => state.load)
  useEffect(() => {
    if (active && apiKey) {
      load(active)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id, active?.origin, active?.path, apiKey, load])
  // 查不到余额的站点不显示余额块；正在查询时只显示一次占位
  if (!active || !apiKey || error || (!data && !loading)) {
    return null
  }
  return (
    <SettingCell
      label={t('balanceTitle')}
      description={t('balanceHint')}
      status={null}
      action={
        <div className={styles.balanceAction}>
          <span className={styles.balanceValue}>{data ? data.text : t('balanceLoading')}</span>
          <Button size="s" variant="outlined" disabled={loading} onClick={() => load(active)}>
            {t('balanceRefresh')}
          </Button>
        </div>
      }
    />
  )
}

/** 官方计费参考：始终标注为 DeepSeek 官方 API 价格表，避免和第三方站点价格混淆 */
const OfficialPricingCard = () => {
  const t = useTranslate()
  return (
    <details className={styles.officialPricing}>
      <summary className={styles.officialPricingSummary}>{t('officialPricingTitle')}</summary>
      <div className={styles.apiKeyPeak}>
        <span>
          <b>{t('apiKeyGuidePeak')}</b>
          {t('apiKeyGuidePeakTime')}
        </span>
        <span>
          <b>{t('apiKeyGuideOffPeak')}</b>
          {t('apiKeyGuideOffPeakTime')}
        </span>
      </div>
      <div className={styles.apiKeyPriceHead}>
        <span>{t('apiKeyGuideModel')}</span>
        <span>{t('apiKeyGuideInput')}</span>
        <span>{t('apiKeyGuideOutput')}</span>
        <span>{t('apiKeyGuideCache')}</span>
      </div>
      <div className={styles.apiKeyPriceRow}>
        <b>Flash</b>
        <span>¥2</span>
        <span>¥8</span>
        <span>¥0.04</span>
      </div>
      <div className={styles.apiKeyPriceRow}>
        <b>V4 Pro</b>
        <span>¥9</span>
        <span>¥27</span>
        <span>¥0.3</span>
      </div>
      <p className={styles.officialPricingNote}>{t('apiKeyGuidePriceNote')}</p>
    </details>
  )
}

/** 设置分组标题：只做归类，不做解释 */
const SectionLabel = ({ label }: { label: string }) => (
  <div className={styles.sectionLabel}>{label}</div>
)

/** 设置迁移：导出/导入设置、角色卡、我的人设、世界书；不迁移 API Key 和聊天 */
const SettingsTransfer = () => {
  const t = useTranslate()
  const inputRef = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <>
      <SettingCell
        label={t('settingsTransfer')}
        description={t('settingsTransferHint')}
        status={null}
        action={
          <div className={styles.transferActions}>
            <Button size="m" variant="outlined" onClick={() => exportSettings()}>
              {t('settingsExport')}
            </Button>
            <Button size="m" variant="outlined" onClick={() => inputRef.current?.click()}>
              {t('settingsImport')}
            </Button>
            <input
              ref={inputRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) {
                  setPending(file)
                }
              }}
            />
          </div>
        }
      />
      {pending ? (
        <Modal
          title={t('settingsImportConfirmTitle')}
          closable
          onClose={() => setPending(null)}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={() => setPending(null)}>
                {t('cancel')}
              </Button>
              <Button
                size="m"
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  try {
                    await importSettings(pending)
                    showToast(t('settingsImportDone'))
                    setPending(null)
                  } catch {
                    showToast(t('settingsImportFailed'))
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                {t('settingsImport')}
              </Button>
            </>
          }
        >
          <div className={styles.importConfirmText}>{t('settingsImportConfirmText')}</div>
        </Modal>
      ) : null}
    </>
  )
}

/** `reason` 为失败原因的文案 key，展示时按当前语言翻译后填入 `message` 参数。 */
/** 导出失败附带原因：预期的错误用对应文案作原因，其他错误用错误信息。 */
const errorStatus = (key: TranslationKey, error: unknown): Status => ({
  key,
  ...(error instanceof BackupError
    ? { reason: error.key }
    : { params: { message: error instanceof Error ? error.message : String(error) } }),
  error: true,
})

type ImportChoice = {
  id: string
  title: string
  updatedAt: number
  messageCount: number
  exists: boolean
}

/** 选文件后先扫描会话清单，让用户勾选；确认后按选择的方式导入，不覆盖本机。 */
const isChunkLoadError = (error: unknown) =>
  error instanceof Error &&
  /Loading chunk|ChunkLoadError|dynamically imported module|Importing a module script failed/i.test(
    error.message
  )

const importFailureStatus = (error: unknown): Status => {
  const message = error instanceof Error ? error.message.trim() : String(error)
  return message
    ? { key: 'historyImportFailedReason', params: { message }, error: true }
    : { key: 'historyImportFailed', error: true }
}

/** 导入结果文案：写清导入到了哪个对话 / 合并进了哪个对话。 */
const importResultMessage = (
  result: HistoryImportResult,
  t: ReturnType<typeof useTranslate>
): { key: TranslationKey; params?: Record<string, string | number> } => {
  const newCount = result.created.length
  const mergedCount = result.merged.length
  const added = result.merged.reduce((total, row) => total + row.added, 0)
  // 会话太大或存储不足时没有合并前快照，明确提示，避免以为合并可撤销。
  const hint = result.merged.some((row) => row.snapshotId === null)
    ? t('historyImportedNoSnapshot')
    : ''
  if (mergedCount > 0 && newCount === 0) {
    return mergedCount === 1
      ? {
          key: 'historyImportedMerge',
          params: { title: result.merged[0].title, added, hint },
        }
      : { key: 'historyImportedMergeMany', params: { count: mergedCount, added, hint } }
  }
  if (mergedCount > 0) {
    return {
      key: 'historyImportedMixed',
      params: { newCount, mergeCount: mergedCount, added, hint },
    }
  }
  return newCount === 1
    ? { key: 'historyImportedNewOne', params: { title: result.created[0].title } }
    : { key: 'historyImportedNew', params: { count: newCount } }
}

const useHistoryImport = () => {
  const t = useTranslate()
  const importMode = useSettings((state) => state.importMode)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)
  const [choices, setChoices] = useState<ImportChoice[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [imported, setImported] = useState<ImportChoice[]>([])
  const [includeImages, setIncludeImages] = useState(true)
  const [progress, setProgress] = useState<{
    done: number
    total?: number
    files: number
    bytesDone?: number
    bytesTotal?: number
  } | null>(null)
  const [conflicts, setConflicts] = useState<(ImportChoice & { decision: HistoryImportMode })[]>([])
  const conflictDecisions = useRef<Record<string, HistoryImportMode> | null>(null)
  const importing = useRef(false)

  const select = async (next: File) => {
    setFile(next)
    setBusy(true)
    setStatus(null)
    setChoices([])
    setSelected(new Set())
    useImportTask.getState().beginScan()
    try {
      const rows = await scanHistory(next, {
        onPlan: ({ entries, bytesTotal }) =>
          useImportTask
            .getState()
            .report({ done: 0, total: entries, files: 0, bytesTotal, bytesDone: 0 }),
        onBytes: (bytesDone) => useImportTask.getState().report({ done: 0, files: 0, bytesDone }),
      })
      const existing = new Set(useChatStore.getState().sessions.map((session) => session.id))
      const mapped = rows.map((row) => ({ ...row, exists: existing.has(row.id) }))
      setChoices(mapped)
      // 默认全选：新对话导入不会覆盖本机，即使用户重复导入同一个 ZIP 也能明确看到新对话。
      setSelected(new Set(mapped.map((row) => row.id)))
    } catch (error) {
      setStatus(
        isChunkLoadError(error) ? { key: 'importChunkExpired' } : importFailureStatus(error)
      )
      setFile(null)
      useImportTask.getState().fail(error instanceof Error ? error.message : String(error))
      recordDiagnostic(
        'error',
        `import-scan failed: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined
      )
    } finally {
      setBusy(false)
      if (!useImportTask.getState().phase.startsWith('error')) {
        useImportTask.getState().hide()
      }
    }
  }

  const sharedFile = useSharedImport((state) => state.file)
  useEffect(() => {
    if (!sharedFile) {
      return
    }
    const shared = useSharedImport.getState().take()
    if (shared) {
      void select(shared)
    }
    // 设置弹窗可能先挂载、分享文件后到（例如用户把设置留在打开状态去分享），
    // 因此不能只在挂载时取一次，要持续监听 sharedImport 的变化。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedFile])

  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  const selectAll = () => {
    setSelected(new Set(choices.map((row) => row.id)))
  }

  const selectNone = () => {
    setSelected(new Set())
  }

  const confirm = async () => {
    if (!file || importing.current || selected.size === 0) {
      return
    }
    // 先暂停：本地已存在同 id 的对话时，让用户逐条决定合并还是新开
    const selectedRows = choices.filter((row) => selected.has(row.id))
    const existingRows = selectedRows.filter((row) => row.exists)
    if (existingRows.length > 0 && !conflictDecisions.current) {
      setConflicts(
        existingRows.map((row) => ({
          ...row,
          decision: useSettings.getState().importMode,
        }))
      )
      return
    }
    importing.current = true
    const ids = [...selected]
    const modeBySession = conflictDecisions.current ?? undefined
    logAction(
      'import-confirm',
      `mode=${importMode} selected=${ids.length} images=${includeImages ? 'yes' : 'no'}`
    )
    setFile(null)
    setBusy(true)
    setStatus(null)
    setProgress({ done: 0, total: ids.length, files: 0 })
    useImportTask.getState().beginImport(ids.length)
    try {
      const result = await importHistory(file, {
        selectedIds: ids,
        includeImages,
        mode: importMode,
        modeBySession,
        onProgress: (next) => {
          setProgress(next)
          useImportTask.getState().report(next)
        },
      })
      const count = result.created.length + result.merged.length
      const message = importResultMessage(result, t)
      setStatus({ key: message.key, params: message.params })
      setChoices([])
      setSelected(new Set())
      // 迁移向导只需要给新增的独立对话绑定角色；合并进本机的旧对话保留原有绑定。
      setImported(
        result.created.map((row) => ({
          id: row.id,
          title: row.title,
          updatedAt: Date.now(),
          messageCount: row.messageCount,
          exists: false,
        }))
      )
      useImportTask.getState().finish(count)
      const target = result.merged[0] ?? result.created[0]
      if (
        target &&
        result.merged.length === 0 &&
        result.created.length === 1 &&
        result.created[0].messageCount <= 300
      ) {
        // 单条新对话且不大：沿用导入后直接打开；超大对话不自动打开，避免一次性渲染数千条消息卡死。
        selectSession(result.created[0].id)
      }
      if (target) {
        showToast(message, {
          action: {
            label: { key: 'historyImportedOpen' },
            onClick: () => {
              closeSettings()
              selectSession(target.id)
            },
          },
        })
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setStatus(
        isChunkLoadError(error) ? { key: 'importChunkExpired' } : importFailureStatus(error)
      )
      useImportTask.getState().fail(message)
      recordDiagnostic(
        'error',
        `import-confirm failed: ${message}`,
        error instanceof Error ? error.stack : undefined
      )
      // 确认弹窗在开始导入时已经关掉；失败时重新打开，让用户直接看到原因并可重试
      // （例如取消勾选图片后再试一次），避免看起来「点了没反应」。
      setFile(file)
      setSelected(new Set(ids))
      showToast(
        { key: 'historyImportFailedReason', params: { message }, type: 'error' },
        { durationMs: 8000 }
      )
    } finally {
      importing.current = false
      conflictDecisions.current = null
      setConflicts([])
      setBusy(false)
      setProgress(null)
    }
  }

  const resolveConflicts = () => {
    if (conflicts.length === 0) {
      return
    }
    conflictDecisions.current = Object.fromEntries(conflicts.map((row) => [row.id, row.decision]))
    setConflicts([])
    void confirm()
  }

  const cancelConflicts = () => {
    setConflicts([])
    conflictDecisions.current = null
  }

  const setConflictDecision = (id: string, decision: HistoryImportMode) => {
    setConflicts((current) => current.map((row) => (row.id === id ? { ...row, decision } : row)))
  }

  const applyMigration = async (bindings: Record<string, string | null | undefined>) => {
    setBusy(true)
    let failed = 0
    for (const row of imported) {
      try {
        await bindImportedSessionCard(row.id, bindings[row.id])
      } catch {
        failed += 1
      }
    }
    setImported([])
    setStatus({
      key: failed === 0 ? 'migrationDone' : 'migrationPartial',
      params: { count: failed },
    })
    setBusy(false)
  }

  return {
    file,
    busy,
    status,
    choices,
    selected,
    imported,
    progress,
    applyMigration,
    includeImages,
    setIncludeImages,
    importMode,
    setMode: setImportMode,
    conflicts,
    resolveConflicts,
    cancelConflicts,
    setConflictDecision,
    select,
    toggle,
    selectAll,
    selectNone,
    cancel: () => {
      setFile(null)
      setChoices([])
      setSelected(new Set())
      setConflicts([])
      conflictDecisions.current = null
    },
    confirm,
  }
}

/** 导入 = 选择会话追加合并；本机已有的同 id 会跳过。 */
const ImportHistory = ({
  historyImport,
  disabled,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
  disabled: boolean
}) => {
  const t = useTranslate()
  const inputRef = useRef<HTMLInputElement>(null)
  const jsonInputRef = useRef<HTMLInputElement>(null)
  const [guideOpen, setGuideOpen] = useState(false)
  const [jsonScan, setJsonScan] = useState<JsonScan | null>(null)
  const [jsonBusy, setJsonBusy] = useState(false)

  const selectJson = async (file: File) => {
    setJsonBusy(true)
    try {
      const scan = await scanJsonHistory(file)
      if (scan.conversations.length === 0) {
        showToast({ key: 'jsonImportNoSessions', type: 'error' })
        return
      }
      setJsonScan(scan)
    } catch {
      showToast({ key: 'jsonImportFailed', type: 'error' })
    } finally {
      setJsonBusy(false)
    }
  }

  const confirmJson = async () => {
    if (!jsonScan) {
      return
    }
    setJsonBusy(true)
    try {
      const count = await importJsonHistory(jsonScan)
      setJsonScan(null)
      showToast({ key: 'jsonImportDone', params: { count } })
    } catch {
      showToast({ key: 'jsonImportFailed', type: 'error' })
    } finally {
      setJsonBusy(false)
    }
  }

  return (
    <>
      <SettingCell
        label={t('historyImport')}
        description={t('historyImportDescription')}
        status={historyImport.status}
        action={
          <>
            <Button
              variant="outlined"
              size="m"
              className={clsx(styles.cellButton, styles.uploadButton)}
              disabled={disabled}
              onClick={() => inputRef.current?.click()}
            >
              <IconUploadOutline14 />
              {t('upload')}
            </Button>
            <input
              ref={inputRef}
              type="file"
              accept=".zip,application/zip,application/x-zip-compressed"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) {
                  historyImport.select(file)
                }
              }}
            />
          </>
        }
      />
      <p className={styles.importOfficialHint}>
        {t('historyImportOfficialHint')}{' '}
        <a href="https://chat.deepseek.com" target="_blank" rel="noopener noreferrer">
          https://chat.deepseek.com
        </a>{' '}
        {t('historyImportOfficialSteps')}
      </p>
      <SettingCell
        label={t('jsonImportTitle')}
        description={t('jsonImportHint')}
        status={null}
        action={
          <>
            <Button
              variant="outlined"
              size="m"
              className={clsx(styles.cellButton, styles.uploadButton)}
              disabled={disabled || jsonBusy}
              onClick={() => jsonInputRef.current?.click()}
            >
              <IconUploadOutline14 />
              {jsonBusy ? t('jsonImportScanning') : t('jsonImportButton')}
            </Button>
            <input
              ref={jsonInputRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) {
                  void selectJson(file)
                }
              }}
            />
          </>
        }
      />
      {jsonScan ? (
        <Modal
          title={t('jsonImportConfirmTitle')}
          closable
          onClose={() => {
            if (!jsonBusy) {
              setJsonScan(null)
            }
          }}
          footer={
            <>
              <Button
                variant="outlined"
                size="m"
                disabled={jsonBusy}
                onClick={() => setJsonScan(null)}
              >
                {t('cancel')}
              </Button>
              <Button size="m" disabled={jsonBusy} onClick={() => void confirmJson()}>
                {jsonBusy ? t('jsonImportImporting') : t('jsonImportConfirm')}
              </Button>
            </>
          }
        >
          <p className={styles.storageTip}>
            {t('jsonImportSummary', {
              sessions: jsonScan.conversations.length,
              messages: jsonScan.messageCount,
            })}
          </p>
          <p className={styles.storageTip}>{t('jsonImportLost')}</p>
          {jsonScan.attachmentsSkipped > 0 ? (
            <p className={styles.storageTip}>
              {t('jsonImportAttachments', { count: jsonScan.attachmentsSkipped })}
            </p>
          ) : null}
        </Modal>
      ) : null}
      {historyImport.progress ? (
        <>
          <p className={styles.importProgress}>
            {t('historyImportProgress', {
              done: historyImport.progress.done,
              total: historyImport.progress.total ?? '?',
              files: historyImport.progress.files,
            })}
          </p>
          <div className={styles.importProgressTrack}>
            <div
              className={styles.importProgressFill}
              style={{
                width: historyImport.progress.total
                  ? `${Math.min(100, Math.round((historyImport.progress.done / historyImport.progress.total) * 100))}%`
                  : '35%',
              }}
            />
          </div>
        </>
      ) : null}
      <div className={styles.apiKeyGuide}>
        <button
          type="button"
          className={styles.apiKeyGuideSummary}
          aria-expanded={guideOpen}
          onClick={() => setGuideOpen((value) => !value)}
        >
          {t('historyImportInlineTitle')}
          <span className={styles.apiKeyGuideChevron}>{guideOpen ? '▴' : '▾'}</span>
        </button>
        {guideOpen ? (
          <div className={styles.apiKeyGuideBody}>
            <ol className={styles.apiKeyGuideSteps}>
              <li>
                <a href="https://chat.deepseek.com" target="_blank" rel="noopener noreferrer">
                  chat.deepseek.com
                </a>
                {' · '}
                {t('historyImportInlineStep1')}
              </li>
              <li>{t('historyImportInlineStep2')}</li>
              <li>{t('historyImportInlineStep3')}</li>
            </ol>
          </div>
        ) : null}
      </div>
    </>
  )
}

/** 将全部会话及图片导出为 ZIP 文件并下载 */
const ExportHistory = ({ disabled }: { disabled: boolean }) => {
  const t = useTranslate()
  const sessions = useChatStore((state) => state.sessions)
  const empty = sessions.length === 0
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const download = (name: string, blob: Blob) => {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  const onExport = async () => {
    setBusy(true)
    setStatus(null)
    try {
      const { name, blob } = await exportHistory()
      download(name, blob)
      markUserBackupDone()
    } catch (error) {
      setStatus(errorStatus('historyExportFailed', error))
    } finally {
      setBusy(false)
    }
  }

  const onExportSelected = async () => {
    if (selected.size === 0) {
      return
    }
    setBusy(true)
    setStatus(null)
    try {
      const { name, blob } = await exportSelectedHistory([...selected])
      download(name, blob)
      setPickerOpen(false)
      setSelected(new Set())
    } catch (error) {
      setStatus(errorStatus('historyExportFailed', error))
    } finally {
      setBusy(false)
    }
  }

  const [crossMigrationStatus, setMigrationStatus] = useState<Status>(null)
  const [crossMigrationBusy, setMigrationBusy] = useState(false)
  const [migratePasteOpen, setMigratePasteOpen] = useState(false)
  const [migratePasteText, setMigratePasteText] = useState('')

  const activeSessionId = useChatStore((state) => state.activeId)
  const copyMigration = async (source: 'current' | 'all') => {
    setMigrationBusy(true)
    setMigrationStatus(null)
    try {
      const { text, bytes } = await buildMigrationText(source, activeSessionId)
      if (!copyTextExport(text)) {
        setMigrationStatus({ key: 'crossMigrateCopyFailed' })
        return
      }
      setMigrationStatus({
        key: 'crossMigrateCopied',
        params: { size: Math.max(1, Math.round(bytes / 1024)) },
      })
    } catch {
      setMigrationStatus({ key: 'crossMigrateBuildFailed' })
    } finally {
      setMigrationBusy(false)
    }
  }

  const applyMigration = async () => {
    const decoded = decodeMigrationText(migratePasteText)
    if (!decoded.ok) {
      setMigrationStatus({ key: decoded.reason === 'empty' ? 'crossMigrateEmpty' : 'crossMigrateInvalid' })
      return
    }
    setMigrationBusy(true)
    setMigrationStatus(null)
    try {
      const result = await importHistory(decoded.file, { mode: 'new' })
      const count = result.created.length + result.merged.length
      setMigratePasteOpen(false)
      setMigratePasteText('')
      setMigrationStatus({ key: 'crossMigrateImported', params: { count } })
      const target = result.created[0] ?? result.merged[0]
      if (target) {
        showToast(
          { key: 'crossMigrateImported', params: { count } },
          {
            action: {
              label: { key: 'historyImportedOpen' },
              onClick: () => {
                closeSettings()
                selectSession(target.id)
              },
            },
          }
        )
      }
    } catch {
      setMigrationStatus({ key: 'crossMigrateImportFailed' })
    } finally {
      setMigrationBusy(false)
    }
  }

  const allSelected = sessions.length > 0 && sessions.every((session) => selected.has(session.id))

  return (
    <>
      <SettingCell
        label={t('exportAllLabel')}
        description={t('historyExportDescription')}
        status={status}
        action={
          <div className={styles.exportActions}>
            <Button
              variant="outlined"
              size="m"
              className={styles.cellButton}
              disabled={disabled || busy || empty}
              onClick={() => void onExport()}
            >
              <IconDownloadOutline16 />
              {t('exportAllDownload')}
            </Button>
            <Button
              variant="outlined"
              size="m"
              className={styles.cellButton}
              disabled={disabled || busy || empty}
              onClick={() => {
                setSelected(new Set())
                setPickerOpen(true)
              }}
            >
              {t('exportSelect')}
            </Button>
          </div>
        }
      />
      <SettingCell
        label={t('crossMigrateLabel')}
        description={t('crossMigrateHint')}
        status={crossMigrationStatus}
        action={
          <div className={styles.exportActions}>
            <Button
              variant="outlined"
              size="m"
              className={styles.cellButton}
              disabled={disabled || crossMigrationBusy || !activeSessionId}
              onClick={() => void copyMigration('current')}
            >
              {t('crossMigrateCopyCurrent')}
            </Button>
            <Button
              variant="outlined"
              size="m"
              className={styles.cellButton}
              disabled={disabled || crossMigrationBusy || empty}
              onClick={() => void copyMigration('all')}
            >
              {t('crossMigrateCopyAll')}
            </Button>
            <Button
              variant="outlined"
              size="m"
              className={styles.cellButton}
              disabled={disabled || crossMigrationBusy}
              onClick={() => setMigratePasteOpen(true)}
            >
              {t('crossMigratePaste')}
            </Button>
          </div>
        }
      />
      {migratePasteOpen ? (
        <Modal
          title={t('crossMigratePasteTitle')}
          onClose={() => setMigratePasteOpen(false)}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={() => setMigratePasteOpen(false)}>
                {t('cancel')}
              </Button>
              <Button
                size="m"
                disabled={crossMigrationBusy || !migratePasteText.trim()}
                onClick={() => void applyMigration()}
              >
                {t('crossMigrateImport')}
              </Button>
            </>
          }
        >
          <p className={styles.importConfirmText}>{t('crossMigratePasteHint')}</p>
          <textarea
            className={styles.importTextarea}
            value={migratePasteText}
            placeholder={t('crossMigratePlaceholder')}
            rows={6}
            onChange={(event) => setMigratePasteText(event.target.value)}
          />
        </Modal>
      ) : null}
      {pickerOpen ? (
        <Modal
          title={t('exportSelectTitle')}
          onClose={() => setPickerOpen(false)}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={() => setPickerOpen(false)}>
                {t('cancel')}
              </Button>
              <Button
                size="m"
                disabled={busy || selected.size === 0}
                onClick={() => void onExportSelected()}
              >
                {t('exportSelectCount', { count: selected.size })}
              </Button>
            </>
          }
        >
          <p className={styles.importConfirmText}>{t('exportSelectHint')}</p>
          <div className={styles.exportPickerHead}>
            <span>{t('exportSelectTotal', { count: sessions.length })}</span>
            <button
              type="button"
              onClick={() =>
                setSelected(
                  allSelected ? new Set() : new Set(sessions.map((session) => session.id))
                )
              }
            >
              {t(allSelected ? 'historyImportSelectNone' : 'historyImportSelectAll')}
            </button>
          </div>
          <div className={styles.exportPickerList}>
            {sessions.map((session) => (
              <label key={session.id} className={styles.exportPickerRow}>
                <input
                  type="checkbox"
                  checked={selected.has(session.id)}
                  onChange={() =>
                    setSelected((current) => {
                      const next = new Set(current)
                      if (next.has(session.id)) {
                        next.delete(session.id)
                      } else {
                        next.add(session.id)
                      }
                      return next
                    })
                  }
                />
                <span className={styles.exportPickerBody}>
                  <span className={styles.exportPickerTitle}>
                    {session.title || t('untitledChat')}
                  </span>
                  <span className={styles.exportPickerMeta}>
                    {new Date(session.updatedAt).toLocaleDateString()}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </Modal>
      ) : null}
    </>
  )
}
