import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { showToast } from '../base/toastState.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Toggle } from '../base/Toggle.js'
import { loadPack, loadSave } from '../../services/world/store.js'
import { useWorldStore } from '../../services/world/worldStore.js'
import { useSettings } from '../../services/settings.js'
import { runModeTurn } from '../../services/modeChat.js'
import type {
  WorldLogEntry,
  WorldPack,
  WorldSave,
  WorldSaveSettings,
  WorldStoryFocus,
} from '../../core/world/types.js'
import type { Session } from '../../services/chat/types.js'
import styles from './WorldStatusBar.module.css'

/**
 * 漫游对话框上方的状态条：第几天/时段/地点/在场/拍数。
 * 右侧「时间」打开时间面板：可以关掉自动推进、手动推进一个时段/一天、直接换地点。
 */
export const WorldStatusBar = ({
  session,
  onOpenProgress,
}: {
  session: Session
  onOpenProgress: () => void
}) => {
  const t = useTranslate()
  const activeSaveId = useWorldStore((state) => state.activeSaveId)
  const activeWorld = useWorldStore((state) => state.world)
  const activePack = useWorldStore((state) => state.pack)
  const worldSettings = useSettings((state) => state.world)
  const [save, setSave] = useState<WorldSave | null>(null)
  const [pack, setPack] = useState<WorldPack | null>(null)
  const [timeOpen, setTimeOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const saveId = session.worldSaveId
    if (!saveId) {
      setSave(null)
      setPack(null)
      return
    }
    let alive = true
    void (async () => {
      const loaded = await loadSave(saveId)
      if (!alive) {
        return
      }
      setSave(loaded ?? null)
      if (!loaded) {
        return
      }
      const loadedPack = await loadPack(loaded.packId)
      if (alive) {
        setPack(loadedPack ?? null)
      }
    })()
    return () => {
      alive = false
    }
  }, [session.worldSaveId])

  const live = activeSaveId === session.worldSaveId && activeWorld ? activeWorld : save?.state
  const packData = activeSaveId === session.worldSaveId && activePack ? activePack : pack
  if (!live) {
    return null
  }

  const slotLabels: Record<WorldLogEntry['slot'], string> = {
    morning: t('worldSlotMorning'),
    afternoon: t('worldSlotAfternoon'),
    evening: t('worldSlotEvening'),
    night: t('worldSlotNight'),
  }
  const place =
    packData?.locations.find((location) => location.id === live.locationId)?.name ?? live.locationId
  const present = live.present
    .map((id) => packData?.cast.find((member) => member.id === id)?.name ?? id)
    .filter(Boolean)
  const autoAdvance = (save?.settings?.autoAdvance ?? true) !== false
  const focus: WorldStoryFocus = save?.settings?.storyFocus ?? worldSettings.storyFocus
  const length = save?.settings?.length ?? worldSettings.length
  const activities = (packData?.activities ?? []).filter(
    (item) => item.location === live.locationId
  )
  const quickActions = live.quickActions ?? []
  const economyOn = packData?.rules.modules.economy === true
  const coins = typeof live.flags.coins === 'number' ? live.flags.coins : 0

  /** 手动操作前先把这局读进运行时，保证改的是同一份状态 */
  const withSave = async (run: () => Promise<void>) => {
    if (!session.worldSaveId || busy) {
      return
    }
    setBusy(true)
    try {
      await useWorldStore.getState().openSave(session.worldSaveId)
      await run()
    } finally {
      setBusy(false)
    }
  }

  /** 改这一局的叙事重心/篇幅：写回存档，并同步本地展示 */
  const updateSave = async (patch: WorldSaveSettings) => {
    if (!session.worldSaveId) {
      return
    }
    setSave((current) =>
      current ? { ...current, settings: { ...(current.settings ?? {}), ...patch } } : current
    )
    await useWorldStore.getState().setSaveSettings(session.worldSaveId, patch)
  }

  const toggleAuto = async (checked: boolean) => {
    if (!session.worldSaveId) {
      return
    }
    setSave((current) =>
      current
        ? { ...current, settings: { ...(current.settings ?? {}), autoAdvance: checked } }
        : current
    )
    await useWorldStore.getState().setSaveSettings(session.worldSaveId, { autoAdvance: checked })
  }

  return (
    <>
      <div className={styles.bar}>
        <div className={styles.info}>
          <span className={styles.time}>
            {t('progressDay', { day: live.day })} · {slotLabels[live.slot]}
            {place ? ` · ${place}` : ''}
          </span>
          <span className={styles.divider} />
          <span className={styles.turns}>{t('worldStatusTurns', { count: live.turn })}</span>
          {economyOn ? (
            <span className={styles.turns}>{t('worldCoins', { count: coins })}</span>
          ) : null}
        </div>
        <div className={styles.barActions}>
          <button type="button" className={styles.more} onClick={() => setTimeOpen(true)}>
            {t('worldTimeButton')}
          </button>
          <button type="button" className={styles.more} onClick={() => setTimeOpen(true)}>
            {t('worldFocusButton', {
              focus:
                focus === 'balanced'
                  ? t('worldFocusBalanced')
                  : focus === 'mainline'
                    ? t('worldFocusMainline')
                    : t('worldFocusLife'),
            })}
          </button>
          <button type="button" className={styles.more} onClick={onOpenProgress}>
            {t('worldStatusProgress')} →
          </button>
        </div>
        <div className={styles.second}>
          <span className={styles.present}>
            {t('worldPresent')}：{present.join('、') || t('worldNobody')}
          </span>
          {autoAdvance ? null : <span className={styles.manual}>{t('worldTimeManualTag')}</span>}
        </div>
        {quickActions.length > 0 ? (
          <div className={styles.activities}>
            <span className={styles.present}>{t('worldQuickActions')}：</span>
            {quickActions.map((action) => (
              <button
                key={action.id}
                type="button"
                className={styles.activity}
                disabled={busy}
                onClick={() => {
                  if (!runModeTurn(session, action.label)) {
                    showToast(t('modeTurnBusy'))
                  }
                }}
              >
                {action.label}
              </button>
            ))}
          </div>
        ) : null}
        {activities.length > 0 ? (
          <div className={styles.activities}>
            <span className={styles.present}>{t('worldActivities')}：</span>
            {activities.slice(0, 5).map((activity) => (
              <button
                key={activity.id}
                type="button"
                className={styles.activity}
                disabled={busy}
                title={activity.narrative?.brief}
                onClick={() =>
                  void withSave(() => useWorldStore.getState().startActivity(activity.id))
                }
              >
                {activity.title}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {timeOpen ? (
        <Modal
          title={t('worldTimeTitle')}
          closable
          onClose={() => setTimeOpen(false)}
          footer={
            <Button size="m" onClick={() => setTimeOpen(false)}>
              {t('composerDone')}
            </Button>
          }
        >
          <div className={styles.modalRow}>
            <div>
              <div className={styles.modalLabel}>{t('worldTimeAuto')}</div>
              <p className={styles.modalHint}>
                {autoAdvance ? t('worldTimeAutoOn') : t('worldTimeAutoOff')}
              </p>
            </div>
            <Toggle
              checked={autoAdvance}
              label={t('worldTimeAuto')}
              onChange={(checked) => void toggleAuto(checked)}
            />
          </div>

          <div className={styles.modalSection}>{t('worldFocus')}</div>
          <div className={styles.modalActions}>
            {(
              [
                ['life', 'worldFocusLife', 'worldFocusDescLife'],
                ['balanced', 'worldFocusBalanced', 'worldFocusDescBalanced'],
                ['mainline', 'worldFocusMainline', 'worldFocusDescMainline'],
              ] as const
            ).map(([value, label, desc]) => (
              <Button
                key={value}
                size="s"
                variant={focus === value ? 'primary' : 'outlined'}
                disabled={busy}
                title={t(desc)}
                onClick={() => void updateSave({ storyFocus: value })}
              >
                {t(label)}
              </Button>
            ))}
          </div>
          <p className={styles.modalHint}>{t('worldFocusHint')}</p>

          <div className={styles.modalSection}>{t('worldLength')}</div>
          <div className={styles.modalActions}>
            {(
              [
                ['short', 'worldLengthShort'],
                ['medium', 'worldLengthMedium'],
                ['long', 'worldLengthLong'],
              ] as const
            ).map(([value, label]) => (
              <Button
                key={value}
                size="s"
                variant={length === value ? 'primary' : 'outlined'}
                disabled={busy}
                onClick={() => void updateSave({ length: value })}
              >
                {t(label)}
              </Button>
            ))}
          </div>

          <div className={styles.modalSection}>{t('worldTimeAdvance')}</div>
          <div className={styles.modalActions}>
            <Button
              size="s"
              variant="outlined"
              disabled={busy}
              onClick={() => void withSave(() => useWorldStore.getState().advanceTime('slot'))}
            >
              {t('worldTimeAdvanceSlot')}
            </Button>
            <Button
              size="s"
              variant="outlined"
              disabled={busy}
              onClick={() => void withSave(() => useWorldStore.getState().advanceTime('day'))}
            >
              {t('worldTimeAdvanceDay')}
            </Button>
          </div>

          <div className={styles.modalSection}>{t('worldTimeMove')}</div>
          <div className={styles.locationList}>
            {packData?.locations.map((location) => {
              const here = live.locationId === location.id
              return (
                <button
                  key={location.id}
                  type="button"
                  className={here ? styles.locationHere : styles.location}
                  disabled={here || busy}
                  onClick={() => void withSave(() => useWorldStore.getState().moveTo(location.id))}
                >
                  <span>{location.name}</span>
                  {here ? <span className={styles.hereTag}>{t('worldStructureHere')}</span> : null}
                </button>
              )
            })}
          </div>
          <p className={styles.modalHint}>{t('worldTimeHint')}</p>
        </Modal>
      ) : null}
    </>
  )
}
