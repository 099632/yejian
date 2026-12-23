import clsx from 'clsx'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import {
  IconDarkOutline16,
  IconCardsOutline16,
  IconDataOutline16,
  IconInfoOutline16,
  IconDownloadOutline16,
  IconEditOutline16,
  IconEllipsisOutline16,
  IconPinOutline16,
  IconFollowsystemOutline16,
  IconLightOutline16,
  IconSettingsOutline16,
  IconThinkOutline16,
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
} from '../../services/chat/backup.js'
import { useIsMobile } from '../../app/viewport.js'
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
  setHistoryImageMode,
  setAutoMemory,
  setMemoryCheckpointChars,
  setMemoryRecentReference,
  resetAppearance,
  setLocale,
  setLocation,
  setModel,
  setRoleplay,
  setSafety,
  setThemePreference,
  setThinkingEffort,
  setUtilityModel,
  setTtsVoice,
  useSettings,
  type BubbleBorder,
  type ChatBackground,
  type ThemePreference,
} from '../../services/settings.js'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { SettingCell, type Status } from './SettingCell.js'
import { AutoBackupSetting } from './AutoBackupSetting.js'
import { StorageManager } from './StorageManager.js'
import { TrashSettings } from './TrashSettings.js'
import { markUserBackupDone } from '../../services/backupReminder.js'
import {
  clearApiCalls,
  formatApiCalls,
  formatTime,
  useApiCalls,
} from '../../services/apiCalls.js'
import { Button } from '../base/Button.js'
import { Toggle } from '../base/Toggle.js'
import { VersionPanel } from '../base/VersionPanel.js'
import { ImageCropper } from '../base/ImageCropper.js'
import { currentVersion } from '../../services/update.js'
import { clearDiagnostics, downloadDiagnostics } from '../../services/diagnostics.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { showToast } from '../base/toastState.js'
import { closeSettings, useSettingsDialog, type SettingsSection } from './settingsDialogState.js'
import { GuideSettings } from './GuideSettings.js'
import { BillingSettings } from './BillingSettings.js'
import { ClassicAvatarSettings, ClassicMessageTimeSetting } from './ClassicAvatarSettings.js'
import { ClassicBeautifySettings } from './ClassicBeautifySettings.js'
import { ClassicPaletteSettings } from './ClassicPaletteSettings.js'
import { ClassicFontSettings } from './ClassicFontSettings.js'
import { ClassicEffectsSettings } from './ClassicEffectsSettings.js'
import { ClassicFormatPresets } from './ClassicFormatPresets.js'
import { ClassicBeautifyPacks } from './ClassicBeautifyPacks.js'
import { ClassicFloatingBallSettings } from './ClassicFloatingBallSettings.js'
import { ClassicApiProfiles } from './ClassicApiProfiles.js'
import { resetClassicAppearance } from '../../services/classicAppearance.js'

import { parseCardFile, parseCardJson, type CharacterCard } from '../../services/cards.js'
import { CardEditor } from '../cards/CardEditor.js'
import { WorldbookSettings } from '../worldbook/WorldbookSettings.js'
import { exportSettings, importSettings } from '../../services/settingsTransfer.js'
import { downloadCardBookTemplateDocx, downloadCardDocxTemplate } from '../../services/templates.js'
import { formatBalance } from '../../services/api/balance.js'
import { useBalance } from '../../services/balanceStore.js'
import { useSharedImport } from '../../services/sharedImport.js'
import { useImportTask } from './importTask.js'
import { PersonaSettings } from '../personas/PersonaSettings.js'
import { setCards, useCards } from '../cards/cardsStore.js'
import { suggestCardForSession } from '../../services/chat/sessionMatch.js'
import { pushTrash } from '../../services/trash.js'
import styles from './Settings.module.css'

export const SettingsDialog = () => {
  const open = useSettingsDialog((state) => state.open)
  return open ? <SettingsContent /> : null
}

type SettingsTab = { value: SettingsSection; label: TranslationKey }
type SettingsGroup = {
  value: string
  label: TranslationKey
  icon: ReactNode
  tabs: readonly [SettingsTab, ...SettingsTab[]]
}

const groups: SettingsGroup[] = [
  {
    value: 'general',
    label: 'settingsClassicGeneral',
    icon: <IconSettingsOutline16 />,
    tabs: [
      { value: 'general', label: 'settingsClassicModels' },
      { value: 'language', label: 'settingsClassicLanguage' },
      { value: 'api', label: 'settingsClassicProviders' },
      { value: 'usage', label: 'settingsClassicUsage' },
    ],
  },
  {
    value: 'organize',
    label: 'settingsClassicOrganize',
    icon: <IconThinkOutline16 />,
    tabs: [
      { value: 'memory', label: 'settingDialogAsideMemoryOptionLabel' },
    ],
  },
  {
    value: 'library',
    label: 'settingsClassicLibrary',
    icon: <IconCardsOutline16 />,
    tabs: [
      { value: 'cards', label: 'settingDialogAsideCardsOptionLabel' },
      { value: 'persona', label: 'settingDialogAsidePersonaOptionLabel' },
      { value: 'world', label: 'settingDialogAsideWorldbookOptionLabel' },
    ],
  },
  {
    value: 'beautify',
    label: 'settingsClassicBeautify',
    icon: <IconLightOutline16 />,
    tabs: [
      { value: 'appearance', label: 'beautifyTabAppearance' },
      { value: 'palette', label: 'beautifyTabPalette' },
      { value: 'fonts', label: 'beautifyTabFonts' },
      { value: 'beautify', label: 'beautifyTabBubbles' },
      { value: 'effects', label: 'beautifyTabEffects' },
      { value: 'format', label: 'beautifyTabFormat' },
      { value: 'packs', label: 'beautifyTabPacks' },
      { value: 'floating', label: 'beautifyTabFloating' },
    ],
  },
  {
    value: 'data',
    label: 'settingsClassicData',
    icon: <IconDataOutline16 />,
    tabs: [
      { value: 'importData', label: 'settingsClassicImportData' },
      { value: 'storage', label: 'settingsClassicStorage' },
      { value: 'trash', label: 'settingsClassicTrash' },
    ],
  },
  {
    value: 'about',
    label: 'settingDialogAsideAboutOptionLabel',
    icon: <IconInfoOutline16 />,
    tabs: [
      { value: 'about', label: 'settingsClassicAboutApp' },
      { value: 'guide', label: 'settingDialogAsideGuideOptionLabel' },
    ],
  },
]

const SettingsTabRow = ({
  label,
  className,
  active,
  children,
}: {
  label: string
  className: string
  active: string
  children: ReactNode
}) => {
  const trackRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ start: number; left: number; moved: boolean } | null>(null)
  const suppressClick = useRef(false)

  useEffect(() => {
    const track = trackRef.current
    const tab = track?.querySelector('[aria-selected="true"]')
    if (!track || !tab) {
      return
    }
    const bounds = track.getBoundingClientRect()
    const item = tab.getBoundingClientRect()
    if (item.left < bounds.left) {
      track.scrollLeft += item.left - bounds.left - 2
    }
    if (item.right > bounds.right) {
      track.scrollLeft += item.right - bounds.right + 2
    }
  }, [active])

  const handleKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
    const index = tabs.indexOf(event.target as HTMLButtonElement)
    if (index < 0) {
      return
    }
    let next: number
    switch (event.key) {
      case 'Home':
        next = 0
        break
      case 'End':
        next = tabs.length - 1
        break
      case 'ArrowLeft':
        next = (index + tabs.length - 1) % tabs.length
        break
      case 'ArrowRight':
        next = (index + 1) % tabs.length
        break
      default:
        return
    }
    event.preventDefault()
    tabs[next].focus({ preventScroll: true })
    tabs[next].click()
  }

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) {
      return
    }
    const track = event.currentTarget
    const delta = event.clientX - drag.current.start
    if (!drag.current.moved) {
      if (Math.abs(delta) < 6) {
        return
      }
      track.setPointerCapture(event.pointerId)
      drag.current.moved = true
      suppressClick.current = true
    }
    track.scrollLeft = drag.current.left - delta
  }

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={label}
      className={className}
      onKeyDown={handleKeys}
      onPointerDown={(event) => {
        suppressClick.current = false
        const track = event.currentTarget
        if (event.pointerType !== 'mouse' || event.button !== 0 || track.scrollWidth <= track.clientWidth) {
          return
        }
        drag.current = { start: event.clientX, left: track.scrollLeft, moved: false }
      }}
      onPointerMove={move}
      onPointerUp={() => { drag.current = null }}
      onPointerCancel={() => { drag.current = null }}
      onPointerLeave={() => {
        if (!drag.current?.moved) {
          drag.current = null
        }
      }}
      onLostPointerCapture={() => { drag.current = null }}
      onClickCapture={(event) => {
        if (event.detail > 0 && suppressClick.current) {
          event.stopPropagation()
          suppressClick.current = false
        }
      }}
    >
      {children}
    </div>
  )
}

const SettingsContent = () => {
  const t = useTranslate()
  const isIos =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const id = useId()
  const contentRef = useRef<HTMLDivElement>(null)
  const [section, setSection] = useState(() => useSettingsDialog.getState().section)
  const request = useSettingsDialog((state) => state.request)
  const group = groups.find((item) => item.tabs.some((tab) => tab.value === section)) ?? groups[0]
  const lastTabs = useRef<Partial<Record<string, SettingsSection>>>({})
  useEffect(() => {
    setSection(useSettingsDialog.getState().section)
  }, [request])
  useEffect(() => {
    lastTabs.current[group.value] = section
    if (contentRef.current) {
      contentRef.current.scrollTop = 0
    }
  }, [group.value, section])
  const historyImport = useHistoryImport()
  const historyDelete = useHistoryDelete()
  const replacingHistory = useChatStore((state) => state.importingHistory)
  const historyBusy = historyImport.busy || historyDelete.busy || replacingHistory

  /** 列表索引丢失/损坏时，用本机会话记录重建列表 */
  const repairLocalSessions = async () => {
    try {
      const count = await repairSessionList()
      showToast(
        count > 0
          ? { key: 'recoveredSessions', params: { count } }
          : { key: 'repairSessionsNone' }
      )
    } catch {
      showToast({ key: 'repairSessionsFailed', type: 'error' })
    }
  }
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
        <SettingsTabRow label={t('settingsClassicGroups')} className={styles.navigation} active={group.value}>
          {groups.map((item) => (
            <button
              id={`${id}-group-${item.value}`}
              key={item.value}
              type="button"
              role="tab"
              aria-selected={group.value === item.value}
              aria-controls={`${id}-group-panel-${item.value}`}
              tabIndex={group.value === item.value ? 0 : -1}
              className={styles.navItem}
              onClick={() => setSection(lastTabs.current[item.value] ?? item.tabs[0].value)}
            >
              {item.icon}
              {t(item.label)}
            </button>
          ))}
        </SettingsTabRow>
        <div
          id={`${id}-group-panel-${group.value}`}
          role="tabpanel"
          aria-labelledby={`${id}-group-${group.value}`}
          className={styles.groupPanel}
        >
          <SettingsTabRow label={t(group.label)} className={styles.subNavigation} active={section}>
            {group.tabs.map((tab) => (
              <button
                id={`${id}-tab-${tab.value}`}
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={tab.value === section}
                aria-controls={`${id}-pane-${tab.value}`}
                tabIndex={tab.value === section ? 0 : -1}
                className={styles.subNavItem}
                onClick={() => setSection(tab.value)}
              >
                {t(tab.label)}
              </button>
            ))}
          </SettingsTabRow>
          <div
            id={`${id}-pane-${section}`}
            ref={contentRef}
            role="tabpanel"
            aria-labelledby={`${id}-tab-${section}`}
            tabIndex={0}
            className={styles.content}
          >
            {section === 'general' ? (
              <>
                <SectionLabel label={t('settingsClassicModelSelection')} />
                <ProviderModelSettings />
                <SectionLabel label={t('settingsClassicGeneration')} />
                <ThinkingEffortSetting />
                <SafetySetting />
                <SectionLabel label={t('settingsGroupChatFiles')} />
                <HistoryImageSetting />
              </>
            ) : section === 'appearance' ? (
              <>
                <ThemeSetting />
                <AppearanceSettings />
                <SidebarPinCollapseSetting />
              </>
            ) : section === 'language' ? (
              <>
                <LocaleSetting />
                <SectionLabel label={t('settingsGroupVoice')} />
                <TtsVoiceSetting />
                <SectionLabel label={t('settingsGroupLocation')} />
                <LocationSetting />
              </>
            ) : section === 'palette' ? (
              <ClassicPaletteSettings />
            ) : section === 'fonts' ? (
              <ClassicFontSettings />
            ) : section === 'beautify' ? (
              <>
                <ClassicBeautifySettings />
                <AppearanceSettings detailed />
              </>
            ) : section === 'effects' ? (
              <ClassicEffectsSettings />
            ) : section === 'format' ? (
              <ClassicFormatPresets />
            ) : section === 'packs' ? (
              <ClassicBeautifyPacks />
            ) : section === 'floating' ? (
              <ClassicFloatingBallSettings />
            ) : section === 'memory' ? (
              <MemorySettings />
            ) : section === 'cards' ? (
              <CardsSettings />
            ) : section === 'persona' ? (
              <PersonaSettings />
            ) : section === 'world' ? (
              <WorldbookSettings />
            ) : section === 'api' ? (
              <>
                <SectionLabel label={t('settingsGroupApi')} />
                <ClassicApiProfiles onOpenGuide={() => setSection('guide')} />
              </>
            ) : section === 'usage' ? (
              <>
                <BalanceSetting />
                <SectionLabel label={t('settingsGroupUsage')} />
                <BillingSettings />
                <CallLogSettings />
              </>
            ) : section === 'guide' ? (
              <GuideSettings onNavigate={setSection} />
            ) : section === 'about' ? (
              <AboutSettings />
            ) : section === 'importData' ? (
              <>
                <SectionLabel label={t('settingsClassicConversationTransfer')} />
                <ImportHistory historyImport={historyImport} disabled={historyBusy} />
                <ExportHistory disabled={historyBusy} />
                <SectionLabel label={t('settingsClassicConfigurationTransfer')} />
                <SettingsTransfer />
              </>
            ) : section === 'trash' ? (
              <TrashSettings />
            ) : (
              <>
                <SectionLabel label={t('settingsGroupLocalData')} />
                <StorageManager />
                <AutoBackupSetting />
                {isIos ? <p className={styles.iosStorageNote}>{t('iosPwaStorageNote')}</p> : null}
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
          <Button variant="outlined" size="m" disabled={historyImport.busy || progress} onClick={() => historyImport.applyMigration({})}>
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
        <Button size="s" variant="outlined" disabled={matching || historyImport.busy} onClick={() => void autoMatch()}>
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
          const binding = Object.hasOwn(bindings, row.id)
            ? bindings[row.id]
            : defaultCardId
          return (
            <div className={styles.migrateRow} key={row.id}>
              <div className={styles.migrateInfo}>
                <div className={styles.migrateTitle}>{row.title}</div>
                <div className={styles.migrateMeta}>{row.messageCount} 条</div>
              </div>
              <div className={styles.migrateSelect}>
                <Select
                  ariaLabel={t('migrationCharacter')}
                  value={binding === undefined ? 'default' : binding === null ? 'none' : (binding as string)}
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
  const large = (historyImport.file?.size ?? 0) > 50 * 1024 * 1024
  const setIncludeImages = historyImport.setIncludeImages
  useEffect(() => {
    if (isMobile && large) {
      setIncludeImages(false)
    }
  }, [isMobile, large, setIncludeImages])
  const selectedCount = historyImport.selected.size
  const importable = historyImport.choices.filter((row) => !row.exists)
  const file = historyImport.file
  const fileSizeMB = (file?.size ?? 0) / (1024 * 1024)
  const fileSize = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(
    fileSizeMB >= 1 ? fileSizeMB : (file?.size ?? 0) / 1024
  )
  const allImportableSelected =
    importable.length > 0 && importable.every((row) => historyImport.selected.has(row.id))
  return (
    <Modal
      title={t('historyImportSelectTitle')}
      className={styles.importConfirm}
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
      {file ? (
        <div className={styles.importFile} aria-live="polite">
          <strong title={file.name}>{file.name}</strong>
          <span>{t('settingsClassicImportSize', { size: fileSize, unit: fileSizeMB >= 1 ? 'MB' : 'KB' })}</span>
          {historyImport.choices.length > 0 ? <span>{t('settingsClassicImportSummary', {
            total: historyImport.choices.length,
            selected: selectedCount,
            duplicates: historyImport.choices.length - importable.length,
          })}</span> : null}
        </div>
      ) : null}
      {historyImport.busy && historyImport.choices.length === 0 ? (
        <div className={styles.importConfirmText}>
          {t('historyImportScanning')}
          <div className={styles.importProgressTrack}>
            <div className={styles.importProgressIndeterminate} />
          </div>
        </div>
      ) : (
        <>
          <div className={styles.importConfirmText}>{t('historyImportSelectHint')}</div>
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
            <div className={styles.importSelectActions}>
              <button
                type="button"
                disabled={importable.length === 0}
                onClick={allImportableSelected ? historyImport.selectNone : historyImport.selectAll}
              >
                {t(allImportableSelected ? 'historyImportSelectNone' : 'historyImportSelectAll')}
              </button>
            </div>
          </div>
          {historyImport.choices.length > 0 &&
          historyImport.choices.every((row) => row.exists) ? (
            <div className={styles.importAllExists}>{t('historyImportAllExists')}</div>
          ) : null}
          <div className={styles.importChoices}>
            {historyImport.choices.map((row) => (
              <label key={row.id} className={clsx(styles.importChoice, row.exists && styles.importChoiceExists)}>
                <input
                  type="checkbox"
                  checked={!row.exists && historyImport.selected.has(row.id)}
                  disabled={row.exists}
                  onChange={() => historyImport.toggle(row.id)}
                />
                <span className={styles.importChoiceBody}>
                  <span className={styles.importChoiceTitle}>{row.title}</span>
                  <span className={styles.importChoiceMeta}>
                    {new Date(row.updatedAt).toLocaleDateString()} · {row.messageCount} 条
                    {row.exists ? ` · ${t('historyImportExistsSkipped')}` : ''}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </>
      )}
    </Modal>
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
                <span
                  className={clsx(styles.logStatus, entry.ok ? styles.logOk : styles.logFail)}
                >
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
      className={styles.modelSettingsCell}
      label={t('settingsSafety')}
      description={t('settingsSafetyHint')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsSafety')}
          value={safety}
          options={[
            { value: 'low', label: t('settingsSafetyLow') },
            { value: 'high', label: t('settingsSafetyHigh') },
          ]}
          onChange={(value) => setSafety(value as 'low' | 'high')}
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
      className={styles.modelSettingsCell}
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


const ProviderModelSettings = () => {
  const t = useTranslate()
  const model = useSettings((state) => state.model)
  const utility = useSettings((state) => state.utilityModel)
  const profiles = useSettings((state) => state.apiProfiles)
  const activeId = useSettings((state) => state.activeApiProfileId)
  const active = profiles.find((item) => item.id === activeId) ?? profiles[0]
  const selected = active?.models ?? []
  const options = selected.map((id) => ({ value: id, label: id }))
  if (model && !selected.includes(model)) {
    options.push({ value: model, label: model })
  }
  const allModels = [...new Set(profiles.flatMap((profile) => profile.models))]
  const utilityOptions = [
    { value: 'follow', label: t('settingsUtilityModelFollow') },
    ...allModels.map((id) => ({ value: id, label: id })),
  ]
  if (utility !== 'follow' && !allModels.includes(utility)) {
    utilityOptions.push({ value: utility, label: utility })
  }
  return (
    <>
      <SettingCell
        className={styles.modelSettingsCell}
        label={t('settingsModel')}
        description={t('settingsModelHint')}
        status={null}
        action={
          <Select
            ariaLabel={t('settingsModel')}
            value={model}
            placeholder={t('classicModelUnavailable')}
            options={options}
            disabled={options.length === 0}
            onChange={(value) => {
              setModel(value)
              showToast(t('modelSwitchHint'))
            }}
          />
        }
      />
      {selected.includes(model) ? (
        <div className={styles.modelEffective}>
          <span>{t('settingsClassicActiveModel')}</span>
          <code>{model}</code>
        </div>
      ) : null}
      <SettingCell
        className={styles.modelSettingsCell}
        label={t('settingsUtilityModel')}
        description={t('settingsUtilityModelHint')}
        status={null}
        action={
          <Select
            ariaLabel={t('settingsUtilityModel')}
            value={utility}
            options={utilityOptions}
            onChange={(value) => setUtilityModel(value)}
          />
        }
      />
    </>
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
        action={
          <Toggle label={t('memoryAuto')} checked={autoMemory} onChange={setAutoMemory} />
        }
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


/** 历史图片发送策略：只发本轮 / 最近几张 / 全部（图片全量重发是长会话卡顿与高消耗的主因） */
const HistoryImageSetting = () => {
  const t = useTranslate()
  const historyImageMode = useSettings((state) => state.historyImageMode)
  const options = [
    { value: 'latest', label: t('appearanceHistoryImagesLatest') },
    { value: 'recent', label: t('appearanceHistoryImagesRecent') },
    { value: 'all', label: t('appearanceHistoryImagesAll') },
  ] as const
  return (
    <SettingCell
      label={t('appearanceHistoryImages')}
      description={t('appearanceHistoryImagesHint')}
      status={null}
      action={
        <Select
          ariaLabel={t('appearanceHistoryImages')}
          value={historyImageMode}
          options={options.map((option) => ({ value: option.value, label: option.label }))}
          onChange={(value) => setHistoryImageMode(value as 'latest' | 'recent' | 'all')}
        />
      }
    />
  )
}

/** 个性化：置顶对话超过 3 条时是否折叠（放在「美化 → 外观」里，与其它显示开关并列）。 */
const SidebarPinCollapseSetting = () => {
  const t = useTranslate()
  const pinCollapse = useSettings((state) => state.appearance.pinCollapse)
  return (
    <>
      <SectionLabel label={t('appearanceGroupSidebar')} />
      <SettingCell
        label={t('appearancePinCollapse')}
        description={t('appearancePinCollapseHint')}
        status={null}
        action={
          <Toggle
            label={t('appearancePinCollapse')}
            checked={pinCollapse}
            onChange={(checked) => setAppearance({ pinCollapse: checked })}
          />
        }
      />
    </>
  )
}

const AppearanceSettings = ({ detailed = false }: { detailed?: boolean }) => {
  const t = useTranslate()
  const appearance = useSettings((state) => state.appearance)
  const bgInputRef = useRef<HTMLInputElement>(null)
  const [cropFile, setCropFile] = useState<File | null>(null)
  const backgrounds: { value: ChatBackground; label: string }[] = [
    { value: 'default', label: t('appearanceBgDefault') },
    { value: 'sand', label: t('appearanceBgSand') },
    { value: 'mist', label: t('appearanceBgMist') },
    { value: 'mint', label: t('appearanceBgMint') },
    { value: 'rose', label: t('appearanceBgRose') },
    { value: 'dusk', label: t('appearanceBgDusk') },
    { value: 'night', label: t('appearanceBgNight') },
    { value: 'custom', label: t('appearanceBgCustom') },
  ]
  if (!detailed) {
    return (
        <>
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
                    className={clsx(styles.swatch, appearance.accentColor === color && styles.swatchActive)}
                    style={{ background: color }}
                    onClick={() => setAppearance({ accentColor: color })}
                  />
                ))}
              </div>
            }
          />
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
            label={t('appearanceShowMessageLength')}
            description={t('appearanceShowMessageLengthHint')}
            status={null}
            action={
              <Toggle
                label={t('appearanceShowMessageLength')}
                checked={appearance.showMessageLength}
                onChange={(checked) => setAppearance({ showMessageLength: checked })}
              />
            }
          />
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
          <ClassicAvatarSettings />
          <ClassicMessageTimeSetting />
        </>
    )
  }
  return (
    <>
      <SectionLabel label={t('settingsClassicBackground')} />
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
      {appearance.chatBackground !== 'custom' && appearance.chatBackground !== 'default' ? (
        <p className={styles.description}>{t('appearanceBgPresetHint')}</p>
      ) : null}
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
                  onClick={() => setAppearance({ chatBackground: 'default', chatBackgroundImage: null })}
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
              onChange={(event) =>
                setAppearance({ chatBackgroundDim: Number(event.target.value) })
              }
            />
          }
        />
      ) : null}
      <SectionLabel label={t('settingsClassicMyBubble')} />
      <SettingCell
        label={t('appearanceBubbleRadius')}
        status={null}
        action={
          <input
            className={styles.range}
            type="range"
            min={0}
            max={28}
            step={2}
            value={appearance.bubbleRadius}
            aria-label={t('appearanceBubbleRadius')}
            onChange={(event) => setAppearance({ bubbleRadius: Number(event.target.value) })}
          />
        }
      />
      <SettingCell
        label={t('appearanceBubbleBorder')}
        status={null}
        action={
          <Select
            ariaLabel={t('appearanceBubbleBorder')}
            value={appearance.bubbleBorder}
            options={[
              { value: 'none', label: t('appearanceBorderNone') },
              { value: 'solid', label: t('appearanceBorderSolid') },
              { value: 'dashed', label: t('appearanceBorderDashed') },
            ]}
            onChange={(value) => setAppearance({ bubbleBorder: value as BubbleBorder })}
          />
        }
      />
      {appearance.bubbleBorder !== 'none' ? (
        <SettingCell
          label={t('appearanceBorderColor')}
          status={null}
          action={
            <input
              className={styles.colorInput}
              type="color"
              value={appearance.bubbleBorderColor}
              aria-label={t('appearanceBorderColor')}
              onChange={(event) => setAppearance({ bubbleBorderColor: event.target.value })}
            />
          }
        />
      ) : null}
      <SettingCell
        label={t('appearancePaddingX')}
        status={null}
        action={
          <div className={styles.scaleRow}>
            <input
              className={styles.range}
              type="range"
              min={8}
              max={28}
              step={2}
              value={appearance.messagePaddingX}
              aria-label={t('appearancePaddingX')}
              onChange={(event) => setAppearance({ messagePaddingX: Number(event.target.value) })}
            />
            <span className={styles.scaleValue}>{appearance.messagePaddingX}px</span>
          </div>
        }
      />
      <SettingCell
        label={t('appearanceReset')}
        description={t('appearanceResetHint')}
        status={null}
        action={
          <Button size="s" variant="outlined" onClick={() => {
            resetAppearance()
            resetClassicAppearance()
          }}>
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
  const cards = useCards((state) => state.cards)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<CharacterCard | null>(null)
  const [jsonText, setJsonText] = useState('')
  const [groupIds, setGroupIds] = useState<string[]>([])
  const [groupReactions, setGroupReactions] = useState(true)
  const importRef = useRef<HTMLInputElement>(null)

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
    pushTrash('card', card.name, card)
    setGroupIds((current) => current.filter((id) => id !== card.id))
    update(cards.filter((item) => item.id !== card.id))
    if (roleplay.activeCardId === card.id) {
      activate(null)
    }
  }

  const importCard = async (file: File) => {
    try {
      const card = await parseCardFile(file)
      update([card, ...cards])
      activate(card)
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
              accept=".png,image/png,.charx,.json,application/json,.docx,.txt,.md"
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
      </div>
      <SectionLabel label={t('settingsGroupChat')} />
      {cards.length >= 1 ? (
        <div className={styles.groupBar}>
          <span className={styles.groupHint}>
            {cards.length < 2 ? t('cardsGroupNeedTwo') : t('cardsGroupHint')}
          </span>
          {cards.length >= 2 ? (
            <label className={styles.groupReaction}>
              <input
                type="checkbox"
                checked={groupReactions}
                onChange={(event) => setGroupReactions(event.target.checked)}
              />
              <span>{t('cardsGroupReactions')}</span>
            </label>
          ) : null}
          <Button
            size="s"
            variant="primary"
            disabled={groupIds.length < 2}
            onClick={() => {
              newGroupChat(groupIds, groupReactions)
              closeSettings()
            }}
          >
            {t('cardsGroupStart', { count: groupIds.length })}
          </Button>
        </div>
      ) : null}
      {cards.length === 0 ? <div className={styles.cardsEmptyText}>{t('cardsEmpty')}</div> : null}
      {cards.length > 0 ? (
        <div className={styles.cardList}>
          {cards.map((card) => (
            <div key={card.id} className={styles.cardItem}>
              <input
                type="checkbox"
                className={styles.groupPick}
                checked={groupIds.includes(card.id)}
                onChange={() => toggleGroup(card)}
                aria-label={card.name}
              />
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
        <button
          type="button"
          className={styles.resetAppearance}
          onClick={() => activate(null)}
        >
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
        label={t('settingsNarration')}
        description={t('settingsNarrationHint')}
        status={null}
        action={
          <Select
            ariaLabel={t('settingsNarration')}
            value={roleplay.narration}
            options={[
              { value: 'concise', label: t('settingsNarrationConcise') },
              { value: 'balanced', label: t('settingsNarrationBalanced') },
              { value: 'cinematic', label: t('settingsNarrationCinematic') },
            ]}
            onChange={(value) => setRoleplay({ narration: value as 'concise' | 'balanced' | 'cinematic' })}
          />
        }
      />
      <SettingCell
        label={t('settingsInnerThoughts')}
        description={t('settingsInnerThoughtsHint')}
        status={null}
        action={
          <Select
            ariaLabel={t('settingsInnerThoughts')}
            value={roleplay.innerThoughts}
            options={[
              { value: 'low', label: t('settingsInnerLow') },
              { value: 'normal', label: t('settingsInnerNormal') },
              { value: 'high', label: t('settingsInnerHigh') },
            ]}
            onChange={(value) => setRoleplay({ innerThoughts: value as 'low' | 'normal' | 'high' })}
          />
        }
      />
      <SettingCell
        label={t('settingsReplyLength')}
        description={t('settingsReplyLengthHint')}
        status={null}
        action={
          <Select
            ariaLabel={t('settingsReplyLength')}
            value={roleplay.replyLength}
            options={[
              { value: 'short', label: t('settingsReplyShort') },
              { value: 'medium', label: t('settingsReplyMedium') },
              { value: 'long', label: t('settingsReplyLong') },
            ]}
            onChange={(value) => setRoleplay({ replyLength: value as 'short' | 'medium' | 'long' })}
          />
        }
      />
      <SectionLabel label={t('settingsGroupMemory')} />
      <div className={styles.cardField}>
        <div className={styles.fieldLabel}>{t('memoryNote')}</div>
        <textarea
          className={styles.personaText}
          value={roleplay.memoryNote}
          onChange={(event) => setRoleplay({ memoryNote: event.target.value })}
        />
        <div className={styles.fieldHint}>{t('memoryNoteHint')}</div>
      </div>
      {editorOpen ? (
        <CardEditor card={editing} onSave={saveCard} onClose={() => setEditorOpen(false)} />
      ) : null}
    </>
  )
}

const AboutSettings = () => {
  const t = useTranslate()
  const items = [
    ['aboutUnofficialTitle', 'aboutUnofficialText'],
    ['aboutDisclaimerTitle', 'aboutDisclaimerText'],
    ['aboutFreeTitle', 'aboutFreeText'],
    ['aboutCostTitle', 'aboutCostText'],
    ['aboutContentTitle', 'aboutContentText'],
    ['aboutPrivacyTitle', 'aboutPrivacyText'],
  ] as const
  return (
    <div className={styles.about}>
      <VersionPanel />
      {items.map(([title, body]) => (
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
      <div className={styles.aboutItem}>
        <div className={styles.aboutTitle}>{t('diagnosticsTitle')}</div>
        <p>{t('diagnosticsHint')}</p>
        <div className={styles.diagnosticsActions}>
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
      <div className={styles.version}>
        {t('settingsClassicName')} · {currentVersion()} · {t('aboutLicense')}
      </div>
      <div className={styles.aboutLine}>
        <a href="https://github.com/deepseek-ai/chat-demo" target="_blank" rel="noopener noreferrer">
          deepseek-ai/chat-demo
        </a>
      </div>
    </div>
  )
}

/** 账户余额：GET /user/balance，只读，不产生模型费用 */
const BalanceSetting = () => {
  const t = useTranslate()
  const apiKey = useSettings((state) => state.apiKey)
  const apiProvider = useSettings((state) => state.apiProvider)
  const apiRevision = useSettings((state) => state.apiConnectionRevision)
  const data = useBalance((state) => state.data)
  const loading = useBalance((state) => state.loading)
  const error = useBalance((state) => state.error)
  const load = useBalance((state) => state.load)
  useEffect(() => {
    if (apiProvider === 'deepseek' && apiKey && !data && !loading && !error) {
      load(apiKey)
    }
  }, [apiKey, apiProvider, apiRevision, data, loading, error, load])
  if (apiProvider !== 'deepseek') {
    return null
  }
  const info = data?.balance_infos.find((item) => item.currency === 'CNY') ?? data?.balance_infos[0]
  return (
    <SettingCell
      label={t('balanceTitle')}
      description={t('balanceHint')}
      status={null}
      action={
        <div className={styles.balanceAction}>
          <span className={clsx(styles.balanceValue, error && styles.error)}>
            {loading ? t('balanceLoading') : error ? t('balanceError') : formatBalance(info)}
          </span>
          <Button size="s" variant="outlined" disabled={!apiKey || loading} onClick={() => {
            if (apiKey) {
              load(apiKey)
            }
          }}>
            {t('balanceRefresh')}
          </Button>
        </div>
      }
    />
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
        className={styles.transferCell}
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

/** 选文件后先扫描会话清单，让用户勾选；确认后合并导入，不覆盖本机。 */
const importFailureStatus = (error: unknown): Status => {
  const message = error instanceof Error ? error.message.trim() : String(error)
  return message
    ? { key: 'historyImportFailedReason', params: { message }, error: true }
    : { key: 'historyImportFailed', error: true }
}

const useHistoryImport = () => {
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
  const importing = useRef(false)

  const select = async (next: File) => {
    setFile(next)
    setBusy(true)
    setStatus(null)
    setChoices([])
    setSelected(new Set())
    useImportTask.getState().beginScan()
    try {
      const rows = await scanHistory(next)
      const existing = new Set(useChatStore.getState().sessions.map((session) => session.id))
      const mapped = rows.map((row) => ({ ...row, exists: existing.has(row.id) }))
      setChoices(mapped)
      setSelected(new Set(mapped.filter((row) => !row.exists).map((row) => row.id)))
    } catch (error) {
      setStatus(importFailureStatus(error))
      setFile(null)
      useImportTask.getState().fail(error instanceof Error ? error.message : String(error))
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
    setSelected(new Set(choices.filter((row) => !row.exists).map((row) => row.id)))
  }

  const selectNone = () => {
    setSelected(new Set())
  }

  const confirm = async () => {
    if (!file || importing.current || selected.size === 0) {
      return
    }
    importing.current = true
    const ids = [...selected]
    const rows = choices.filter((row) => ids.includes(row.id))
    setFile(null)
    setBusy(true)
    setStatus(null)
    setProgress({ done: 0, total: ids.length, files: 0 })
    useImportTask.getState().beginImport(ids.length)
    try {
      const count = await importHistory(file, ids, includeImages, (next) => {
        setProgress(next)
        useImportTask.getState().report(next)
      })
      setStatus({ key: count === 1 ? 'historyImportedOne' : 'historyImported', params: { count } })
      setChoices([])
      setSelected(new Set())
      setImported(rows)
      useImportTask.getState().finish(count)
      if (count > 0 && rows[0]) {
        // 小对话直接打开；超大对话不自动打开，避免关闭设置时一次性渲染数千条消息导致卡死/白屏。
        const heavy = rows[0].messageCount > 300
        if (!heavy) {
          selectSession(rows[0].id)
        }
        showToast(
          heavy
            ? { key: 'historyImportedHeavy', params: { count } }
            : { key: count === 1 ? 'historyImportedOne' : 'historyImported', params: { count } },
          {
            action: {
              label: { key: 'historyImportedOpen' },
              onClick: () => {
                void applyMigration({}).then(() => {
                  closeSettings()
                  selectSession(rows[0].id)
                })
              },
            },
          }
        )
      }
    } catch (error) {
      setStatus(importFailureStatus(error))
      useImportTask.getState().fail(error instanceof Error ? error.message : String(error))
    } finally {
      importing.current = false
      setBusy(false)
      setProgress(null)
    }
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
    setStatus({ key: failed === 0 ? 'migrationDone' : 'migrationPartial', params: { count: failed } })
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
    select,
    toggle,
    selectAll,
    selectNone,
    cancel: () => {
      setFile(null)
      setChoices([])
      setSelected(new Set())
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
  const [guideOpen, setGuideOpen] = useState(false)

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

  const allSelected = sessions.length > 0 && sessions.every((session) => selected.has(session.id))

  return (
    <>
      <SettingCell
        className={styles.transferCell}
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
